import Fastify from 'fastify'
import rateLimitPlugin from '@fastify/rate-limit'
import { errorBody, registerErrorHandlers } from './errors.js'
import inquiryRoutes from './routes/inquiries.js'
import authRoutes from './routes/auth.js'
import profileRoutes from './routes/profile.js'
import scopedRoutes from './routes/scoped.js'
import leadRoutes from './routes/leads.js'
import usageRoutes from './routes/usage.js'
import businessDashboardRoutes from './routes/business.js'
import adminRoutes from './routes/admin.js'
import adminPanelRoutes from './routes/adminPanel.js'
import planRequestRoutes from './routes/planRequests.js'
import widgetRoutes from './routes/widget.js'
import voiceRoutes from './routes/voice.js'
import whatsappRoutes from './routes/whatsapp.js'
import demoRoutes from './routes/demo.js'
import { createScriptedDemoProvider } from './demo/providers.js'
import assistantRoutes from './routes/assistant.js'
import { createScriptedAssistant } from './assistant/providers.js'
import agentAdminRoutes from './routes/agentAdmin.js'
import { LocalEmbeddings } from './agent/models.js'
import { createKnowledge } from './agent/knowledge.js'
import { createAgentOutbox } from './agent/outbox.js'
import { createSiteAgent } from './agent/agent.js'
import { createWhatsAppAgent } from './whatsapp/agent.js'
import { createWaKnowledge } from './whatsapp/knowledge.js'
import { createLinkCodes } from './whatsapp/linkCodes.js'
import appWhatsAppRoutes from './routes/appWhatsApp.js'
import agentChatRoutes from './routes/agentChat.js'
import voiceAgentRoutes from './routes/voiceAgent.js'
import adminAgentsRoutes from './routes/adminAgents.js'
import { attachVoiceStream } from '@pulse/voice'
import { STREAM_PATH, createReceptionist } from './voice/call.js'
import { createFaqChatProvider } from './chat.js'
import { createNotifier, createDevSender } from './notifications.js'
import { registerAuth } from './auth/plugin.js'
import { createDevAuthProvider } from './auth/providers.js'
import { createPasswordLinks } from './auth/passwords.js'

/**
 * App factory. Tests pass an in-memory database and call app.inject() without opening a port.
 * options:
 *   db                 from @pulse/db createDb (required for routes that store data)
 *   inquiryBusinessId  business that receives landing-page inquiries (Pulse Tech AI Sales)
 *   inquiryRateLimit   { max, timeWindow } per IP for POST /api/inquiries
 *   trustProxy         set when running behind the host's proxy so rate limits see the real IP
 *   authProvider       checks passwords and MFA codes (auth/providers.js); defaults to the dev provider
 *   authRateLimit      { max, timeWindow } per IP for each sign-in step
 *   secureCookies      Secure flag on cookies; on everywhere except plain-http local dev
 *   allowedOrigins     extra origins allowed to send writes (same host is always allowed)
 *   now                clock, for session-expiry tests
 *   notificationSender sends staff alerts (notifications.js); defaults to the dev sender
 *   autoDeliver        send alerts right after each change; tests turn it off and call
 *                      app.notifier.deliverPending() themselves
 *   chatProvider       answers chat widget messages from approved FAQs (chat.js)
 *   chatRateLimit      { max, timeWindow } per IP for POST /api/chat
 *   widgetDir          built widget files (apps/widget/dist)
 *   voiceSecret        VOICE_WEBHOOK_SECRET: signs voice provider events; voice events get 503 without it
 *   voiceAiProvider    answers callers from approved FAQs (same interface as chatProvider)
 *   voiceRateLimit     { max, timeWindow } per IP for POST /api/voice/events
 *   whatsappSecret     WHATSAPP_WEBHOOK_SECRET: signs WhatsApp gateway events; they get 503 without it
 *   whatsappAgent      answers WhatsApp customers; default: the LangGraph agent (whatsapp/agent.js)
 *   whatsappModels     { chat, embeddings } for that agent; local search and no AI calls by default
 *   whatsappTranscriber  writes down voice notes (whatsapp/transcribe.js); none by default ("please type")
 *   whatsappRateLimit  { max, timeWindow } per IP for POST /api/whatsapp/events
 *   voiceAgent         AI receptionist config (voice/call.js); null: the phone agent is off
 *   demoProvider       picks approved FAQs for the public demos (demo/providers.js); scripted by default
 *   demoRateLimit      { max, timeWindow } per IP for POST /api/demo/chat
 *   demoDailyBudgetUsd model spend per day for the demos; past it, scripted answers
 *   assistantProvider  writes the live Deskavo assistant's replies (assistant/providers.js); scripted by default
 *   assistantRateLimit { max, timeWindow } per IP for POST /api/assistant/chat
 *   assistantDailyMax  model replies per day for the assistant; past it, scripted answers
 *   agentModels        { chat, embeddings } for the website agent (agent/models.js); local, no AI calls, by default
 *   agentRateLimit     { max, timeWindow } per IP for POST /api/agent/messages
 *   leadMailer         emails each new booking's details to LEAD_ALERT_EMAIL (leadEmails.js); none by default
 */
export function buildApp({
  db,
  logger = false,
  inquiryBusinessId,
  inquiryRateLimit = { max: 5, timeWindow: '10 minutes' },
  trustProxy = false,
  authProvider = createDevAuthProvider(),
  authRateLimit = { max: 10, timeWindow: '15 minutes' },
  secureCookies = false,
  allowedOrigins = [],
  now,
  notificationSender = createDevSender(),
  autoDeliver = true,
  chatProvider = createFaqChatProvider(),
  chatRateLimit = { max: 30, timeWindow: '1 minute' },
  widgetDir,
  voiceSecret,
  voiceAiProvider = chatProvider,
  voiceRateLimit = { max: 600, timeWindow: '1 minute' },
  whatsappSecret,
  whatsappAgent,
  whatsappModels = { chat: null, embeddings: new LocalEmbeddings() },
  whatsappTranscriber = null,
  whatsappRateLimit = { max: 600, timeWindow: '1 minute' },
  demoProvider = createScriptedDemoProvider(),
  demoRateLimit = { max: 20, timeWindow: '1 minute' },
  demoDailyBudgetUsd = 1,
  assistantProvider = createScriptedAssistant(),
  assistantRateLimit = { max: 20, timeWindow: '1 minute' },
  assistantDailyMax = 500,
  agentModels = { chat: null, embeddings: new LocalEmbeddings() },
  agentRateLimit = { max: 30, timeWindow: '1 minute' },
  leadMailer = null,
  voiceAgent = null,
  accountMailer = null,
  passwordLinks = null,
} = {}) {
  const app = Fastify({
    trustProxy,
    // No personal data in logs (spec 14): log method and path only, never bodies or IPs.
    logger: logger && {
      serializers: { req: (req) => ({ method: req.method, url: req.url.split('?')[0] }) },
    },
  })
  app.decorate('db', db)
  registerErrorHandlers(app)

  app.register(rateLimitPlugin, {
    global: false,
    errorResponseBuilder: (request, context) => ({ statusCode: context.statusCode, ...errorBody(429) }),
  })

  registerAuth(app, { db, secureCookies, allowedOrigins, now })
  // One-time links to set a password (auth/passwords.js) and the emails that carry them
  // (auth/accountEmails.js): invitations when an account is added, and resets.
  app.decorate('passwordLinks', passwordLinks ?? createPasswordLinks({ db, now }))
  app.decorate('accountMailer', accountMailer)
  const notifier = createNotifier({ db, sender: notificationSender, onError: (err) => app.log.error({ err }, 'notification delivery failed') })
  app.decorate('notifier', autoDeliver ? notifier : { ...notifier, kick: () => {} })
  // The website agent's knowledge (docs/agent.md). It belongs to the business that gets the site's inquiries.
  app.decorate('agentKnowledge', createKnowledge({ db, embeddings: agentModels.embeddings }))
  // Its demo requests become leads (agent/outbox.js); the server runs deliverPending on a timer.
  // Each new booking's details by email (leadEmails.js), when an address is set.
  app.decorate('leadMailer', leadMailer && (autoDeliver ? leadMailer : { ...leadMailer, kick: () => {} }))
  const agentOutbox = createAgentOutbox({ db, notifier: app.notifier, leadMailer: app.leadMailer, now, log: (line) => app.log.warn(line) })
  app.decorate('agentOutbox', autoDeliver ? agentOutbox : { ...agentOutbox, kick: () => {} })
  // The agent itself, for the chat on Deskavo's public pages.
  const siteAgent = inquiryBusinessId
    ? createSiteAgent({ db, knowledge: app.agentKnowledge, models: agentModels, businessId: inquiryBusinessId, outbox: app.agentOutbox, transcriber: whatsappTranscriber, now, log: (line) => app.log.warn(line) })
    : null
  app.decorate('siteAgent', siteAgent)

  // Deskavo's AI receptionist (docs/ai-receptionist-plan.md): phone calls stream to /api/voice/stream.
  const receptionist = voiceAgent && inquiryBusinessId
    ? createReceptionist({ db, knowledge: app.agentKnowledge, businessId: inquiryBusinessId, notifier: app.notifier, leadMailer: app.leadMailer, config: voiceAgent, now, log: (line) => app.log.warn(line) })
    : null
  if (receptionist) {
    const detach = attachVoiceStream(app.server, { path: STREAM_PATH, openAgent: receptionist.openAgent, hooks: receptionist.hooks, maxCallMs: voiceAgent.maxCallMs, log: (line) => app.log.warn(line) })
    app.addHook('onClose', async () => detach())
  }

  // WhatsApp link QR codes from the gateway, for the owner's WhatsApp screen (memory only).
  app.decorate('waLinkCodes', createLinkCodes({ now }))

  app.get('/api/health', { config: { access: 'visitor' } }, async () => ({ status: 'ok' }))

  app.register(async (scope) => {
    await scope.register(inquiryRoutes, { businessId: inquiryBusinessId, rateLimit: inquiryRateLimit, notifier: app.notifier, leadMailer: app.leadMailer })
    await scope.register(authRoutes, { provider: authProvider, rateLimit: authRateLimit })
    await scope.register(scopedRoutes)
    await scope.register(profileRoutes)
    await scope.register(leadRoutes, { notifier: app.notifier })
    await scope.register(usageRoutes, { now })
    await scope.register(businessDashboardRoutes, { now, log: (line) => app.log.info(line) })
    await scope.register(adminRoutes, { now })
    await scope.register(adminPanelRoutes, { provider: authProvider, now, log: (line) => app.log.info(line) })
    await scope.register(planRequestRoutes, { rateLimit: inquiryRateLimit, now, log: (line) => app.log.info(line) })
    await scope.register(widgetRoutes, { provider: chatProvider, rateLimit: chatRateLimit, now, ...(widgetDir ? { widgetDir } : {}) })
    await scope.register(voiceRoutes, { secret: voiceSecret, aiProvider: voiceAiProvider, notifier: app.notifier, rateLimit: voiceRateLimit, now })
    await scope.register(voiceAgentRoutes, { receptionist, businessId: inquiryBusinessId })
    await scope.register(adminAgentsRoutes, { now })
    const waAgent =
      whatsappAgent ??
      createWhatsAppAgent({
        knowledge: createWaKnowledge({ embeddings: whatsappModels.embeddings }),
        chat: whatsappModels.chat,
        log: (level, msg, details) => app.log[level]?.(details ?? {}, msg),
      })
    await scope.register(whatsappRoutes, { secret: whatsappSecret, agent: waAgent, transcriber: whatsappTranscriber, notifier: app.notifier, rateLimit: whatsappRateLimit, siteAgent, siteBusinessId: inquiryBusinessId, now })
    await scope.register(appWhatsAppRoutes, { now })
    await scope.register(demoRoutes, { provider: demoProvider, rateLimit: demoRateLimit, dailyBudgetUsd: demoDailyBudgetUsd, ...(now ? { now } : {}) })
    await scope.register(agentAdminRoutes, { knowledge: app.agentKnowledge, businessId: inquiryBusinessId, outbox: app.agentOutbox, ...(now ? { now } : {}) })
    if (siteAgent) await scope.register(agentChatRoutes, { agent: siteAgent, rateLimit: agentRateLimit })
    await scope.register(assistantRoutes, { provider: assistantProvider, rateLimit: assistantRateLimit, dailyMaxReplies: assistantDailyMax, ...(now ? { now } : {}) })
  })

  return app
}
