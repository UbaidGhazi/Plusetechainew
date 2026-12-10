import Fastify from 'fastify'
import rateLimitPlugin from '@fastify/rate-limit'
import { errorBody, registerErrorHandlers } from './errors.js'
import inquiryRoutes from './routes/inquiries.js'
import authRoutes from './routes/auth.js'
import scopedRoutes from './routes/scoped.js'
import leadRoutes from './routes/leads.js'
import usageRoutes from './routes/usage.js'
import businessDashboardRoutes from './routes/business.js'
import adminRoutes from './routes/admin.js'
import adminPanelRoutes from './routes/adminPanel.js'
import planRequestRoutes from './routes/planRequests.js'
import widgetRoutes from './routes/widget.js'
import voiceRoutes from './routes/voice.js'
import demoRoutes from './routes/demo.js'
import { createScriptedDemoProvider } from './demo/providers.js'
import assistantRoutes from './routes/assistant.js'
import { createScriptedAssistant } from './assistant/providers.js'
import { createFaqChatProvider } from './chat.js'
import { createNotifier, createDevSender } from './notifications.js'
import { registerAuth } from './auth/plugin.js'
import { createDevAuthProvider } from './auth/providers.js'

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
 *   demoProvider       picks approved FAQs for the public demos (demo/providers.js); scripted by default
 *   demoRateLimit      { max, timeWindow } per IP for POST /api/demo/chat
 *   demoDailyBudgetUsd model spend per day for the demos; past it, scripted answers
 *   assistantProvider  writes the live Deskavo assistant's replies (assistant/providers.js); scripted by default
 *   assistantRateLimit { max, timeWindow } per IP for POST /api/assistant/chat
 *   assistantDailyMax  model replies per day for the assistant; past it, scripted answers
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
  demoProvider = createScriptedDemoProvider(),
  demoRateLimit = { max: 20, timeWindow: '1 minute' },
  demoDailyBudgetUsd = 1,
  assistantProvider = createScriptedAssistant(),
  assistantRateLimit = { max: 20, timeWindow: '1 minute' },
  assistantDailyMax = 500,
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
  const notifier = createNotifier({ db, sender: notificationSender, onError: (err) => app.log.error({ err }, 'notification delivery failed') })
  app.decorate('notifier', autoDeliver ? notifier : { ...notifier, kick: () => {} })

  app.get('/api/health', { config: { access: 'visitor' } }, async () => ({ status: 'ok' }))

  app.register(async (scope) => {
    await scope.register(inquiryRoutes, { businessId: inquiryBusinessId, rateLimit: inquiryRateLimit, notifier: app.notifier })
    await scope.register(authRoutes, { provider: authProvider, rateLimit: authRateLimit })
    await scope.register(scopedRoutes)
    await scope.register(leadRoutes, { notifier: app.notifier })
    await scope.register(usageRoutes, { now })
    await scope.register(businessDashboardRoutes, { now, log: (line) => app.log.info(line) })
    await scope.register(adminRoutes, { now })
    await scope.register(adminPanelRoutes, { provider: authProvider, now, log: (line) => app.log.info(line) })
    await scope.register(planRequestRoutes, { rateLimit: inquiryRateLimit, now, log: (line) => app.log.info(line) })
    await scope.register(widgetRoutes, { provider: chatProvider, rateLimit: chatRateLimit, now, ...(widgetDir ? { widgetDir } : {}) })
    await scope.register(voiceRoutes, { secret: voiceSecret, aiProvider: voiceAiProvider, notifier: app.notifier, rateLimit: voiceRateLimit, now })
    await scope.register(demoRoutes, { provider: demoProvider, rateLimit: demoRateLimit, dailyBudgetUsd: demoDailyBudgetUsd, ...(now ? { now } : {}) })
    await scope.register(assistantRoutes, { provider: assistantProvider, rateLimit: assistantRateLimit, dailyMaxReplies: assistantDailyMax, ...(now ? { now } : {}) })
  })

  return app
}
