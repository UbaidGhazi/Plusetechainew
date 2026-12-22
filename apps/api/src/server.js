import { fileURLToPath } from 'node:url'
import { IDS, DESKAVO_IDS } from '@pulse/db'
import { buildApp } from './app.js'
import { openDatabase } from './db.js'
import { authProviderFromEnv } from './auth/providers.js'
import { createBrokenChatProvider } from './chat.js'
import { demoProviderFromEnv } from './demo/providers.js'
import { assistantProviderFromEnv } from './assistant/providers.js'
import { agentModelsFromEnv, createGeminiChatModel } from './agent/models.js'
import { transcriberFromEnv } from './whatsapp/transcribe.js'
import { telnyxPublicKey } from './voice/telnyx.js'
import { ensureLocalSiteKnowledge } from './agent/knowledge.js'
import { createLeadMailer, leadMailSenderFromEnv } from './leadEmails.js'
import { LINK_HOURS, createPasswordLinks } from './auth/passwords.js'
import { createAccountMailer } from './auth/accountEmails.js'

const env = process.env
const port = Number(env.API_PORT) || 3001
const host = env.API_HOST || '127.0.0.1'

if (env.DATABASE_URL && !env.INQUIRY_BUSINESS_ID) {
  console.error('INQUIRY_BUSINESS_ID is required when DATABASE_URL is set.')
  process.exit(1)
}

// End-to-end tests only: CHAT_PROVIDER=broken makes every chat answer fail, to test the fallback
// (acceptance test 5). Refused in production.
let chatProvider
if (env.CHAT_PROVIDER === 'broken') {
  if (env.NODE_ENV === 'production' || env.DATABASE_URL) {
    console.error('CHAT_PROVIDER=broken is for tests only and is refused in production or with DATABASE_URL.')
    process.exit(1)
  }
  chatProvider = createBrokenChatProvider()
} else if (env.CHAT_PROVIDER) {
  console.error(`Unknown CHAT_PROVIDER "${env.CHAT_PROVIDER}".`)
  process.exit(1)
}

// Public demos: Claude (ANTHROPIC_API_KEY, server-side only) or the scripted answers.
const demoProvider = demoProviderFromEnv(env)
// The live Deskavo assistant on Deskavo's own pages: Gemini (GEMINI_API_KEY, server-side only) or scripted.
const assistantProvider = assistantProviderFromEnv(env)
// The website agent (docs/agent.md): local search and no AI calls unless SITE_AGENT_AI=gemini.
let agentModels
// The WhatsApp agent: the same switch, its own setting (WHATSAPP_AGENT_AI=gemini), off by default.
let whatsappModels
try {
  agentModels = agentModelsFromEnv(env)
  whatsappModels = agentModelsFromEnv({ ...env, SITE_AGENT_AI: env.WHATSAPP_AGENT_AI || 'local' }, { chatTimeoutMs: 15_000 })
} catch (err) {
  console.error(err.message)
  process.exit(1)
}

const db = await openDatabase(env)
// Real deployments name the business that receives landing-page inquiries and website agent
// requests. Local dev uses Deskavo's own business (or the sample "Pulse Tech AI Sales").
const inquiryBusinessId = env.INQUIRY_BUSINESS_ID || (await localOwnBusiness(db))
if (!inquiryBusinessId) {
  console.error('No business for inquiries: set INQUIRY_BUSINESS_ID or run npm run db:reset.')
  process.exit(1)
}
// Each new booking's details by email to LEAD_ALERT_EMAIL: Gmail (SMTP_USER + SMTP_PASS, an app
// password), or in local development without them, .eml files in .data/mail-preview to open.
const leadMailSender = env.LEAD_ALERT_EMAIL ? leadMailSenderFromEnv(env, { previewDir: fileURLToPath(new URL('../../../.data/mail-preview/', import.meta.url)) }) : null
const leadMailer = createLeadMailer({ db, sender: leadMailSender, to: env.LEAD_ALERT_EMAIL, dashboardUrl: env.DASHBOARD_URL || 'http://localhost:5173', log: (line) => console.warn(line) })
// Invitation and password-reset emails, each with a one-time link to set a password: the same
// sender (Gmail when SMTP_USER and SMTP_PASS are set, else .eml files in .data/mail-preview locally).
const passwordLinks = createPasswordLinks({ db })
const accountMailer = createAccountMailer({
  db,
  links: passwordLinks,
  sender: leadMailSenderFromEnv(env, { previewDir: fileURLToPath(new URL('../../../.data/mail-preview/', import.meta.url)) }),
  appUrl: env.DASHBOARD_URL || 'http://localhost:5173',
  hours: LINK_HOURS,
  log: (line) => console.warn(line),
})
let authProvider
try {
  authProvider = authProviderFromEnv(env, (msg) => console.info(msg), { db, sendReset: accountMailer.reset })
} catch (err) {
  console.error(err.message)
  process.exit(1)
}
// Deskavo's AI receptionist (docs/ai-receptionist-plan.md): on when DEEPGRAM_API_KEY is set. Calls
// come in through Twilio when its keys and VOICE_PUBLIC_URL are set too; otherwise only the
// admin's browser test phone can reach it.
const voiceAgent = voiceAgentFromEnv(env)
const app = buildApp({
  db,
  voiceAgent,
  logger: true,
  inquiryBusinessId,
  // Tests may raise the limit; the default is 5 per IP per 10 minutes.
  inquiryRateLimit: { max: Number(env.INQUIRY_RATE_LIMIT_MAX) || 5, timeWindow: '10 minutes' },
  trustProxy: env.TRUST_PROXY === 'true' ? true : Number(env.TRUST_PROXY) || false,
  authProvider,
  accountMailer,
  passwordLinks,
  // Tests may raise the sign-in limit too; the default is 10 per IP per 15 minutes per step.
  authRateLimit: { max: Number(env.AUTH_RATE_LIMIT_MAX) || 10, timeWindow: '15 minutes' },
  // Local dev runs on plain http; every other environment must be HTTPS.
  secureCookies: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : env.NODE_ENV === 'production',
  // Tests may raise the chat limit; the default is 30 messages per IP per minute.
  chatRateLimit: { max: Number(env.CHAT_RATE_LIMIT_MAX) || 30, timeWindow: '1 minute' },
  ...(chatProvider ? { chatProvider } : {}),
  // Signs phone receptionist events from the voice provider (or the simulator). Unset: voice is off.
  voiceSecret: env.VOICE_WEBHOOK_SECRET || undefined,
  whatsappSecret: env.WHATSAPP_WEBHOOK_SECRET || undefined,
  whatsappModels,
  // WhatsApp voice notes: Gemini writes them down when WHATSAPP_AGENT_AI=gemini; otherwise "please type".
  whatsappTranscriber: transcriberFromEnv(env),
  // Public demos: Claude picks approved sample FAQs when ANTHROPIC_API_KEY is set, otherwise scripted.
  demoProvider,
  demoRateLimit: { max: Number(env.DEMO_RATE_LIMIT_MAX) || 20, timeWindow: '1 minute' },
  demoDailyBudgetUsd: env.DEMO_DAILY_BUDGET_USD ? Number(env.DEMO_DAILY_BUDGET_USD) : 1,
  assistantProvider,
  assistantRateLimit: { max: Number(env.ASSISTANT_RATE_LIMIT_MAX) || 20, timeWindow: '1 minute' },
  agentRateLimit: { max: Number(env.AGENT_RATE_LIMIT_MAX) || 30, timeWindow: '1 minute' },
  assistantDailyMax: env.ASSISTANT_DAILY_MAX_REPLIES ? Number(env.ASSISTANT_DAILY_MAX_REPLIES) : 500,
  allowedOrigins: (env.APP_ORIGIN ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  agentModels,
  leadMailer,
})
app.log.info(`Website agent: ${agentModels.chat ? `Gemini (${agentModels.chat.model})` : 'local search, no AI calls'}`)
// Local dev: publish the site's own facts as the agent's knowledge the first time. Real
// deployments (DATABASE_URL) wait for an admin to approve a draft.
if (!env.DATABASE_URL) {
  const made = await ensureLocalSiteKnowledge(app.agentKnowledge, inquiryBusinessId)
  if (made) app.log.info(`Website agent: published local knowledge version ${made.version}`)
}
app.log.info(`Lead emails: ${!leadMailer ? 'off (set LEAD_ALERT_EMAIL)' : leadMailSender.name === 'smtp' ? 'sent by SMTP' : 'saved as files in .data/mail-preview (set SMTP_USER and SMTP_PASS to send)'}`)
if (env.LEAD_ALERT_EMAIL && !leadMailer) app.log.warn('LEAD_ALERT_EMAIL is set but SMTP_USER and SMTP_PASS are not: no lead emails in production.')
app.log.info(`Demo answers: ${demoProvider.name}`)
app.log.info(`AI receptionist: ${!voiceAgent ? 'off (set DEEPGRAM_API_KEY)' : (voiceAgent.telnyx || voiceAgent.twilio) && voiceAgent.publicUrl ? `on, ${voiceAgent.telnyx ? 'Telnyx' : 'Twilio'} calls to ${voiceAgent.publicUrl}` : 'on, browser test phone only (set the TELNYX_ keys and VOICE_PUBLIC_URL for phone calls)'}`)
app.log.info(`Deskavo assistant: ${assistantProvider.name}`)
if (authProvider.name === 'dev') app.log.warn('Using the dev sign-in (password "demo"). Never use this outside local development and tests.')
if (accountMailer.mode !== 'smtp') app.log.warn('Invitation and reset emails are NOT emailed: set SMTP_USER and SMTP_PASS (a Gmail app password). Until then they are saved in .data/mail-preview.')
if (authProvider.name === 'local+dev') app.log.warn('Local sign-in: people without their own password yet use the demo password (local development only).')

// Alerts are also sent right after each change; this picks up retries and anything missed.
const delivery = setInterval(() => app.notifier.deliverPending().catch((err) => app.log.error({ err }, 'notification delivery failed')), 30_000)
delivery.unref()
// Lead emails that are due, including retries (leadEmails.js).
const leadEmailDelivery = setInterval(() => app.leadMailer?.deliverPending().catch((err) => app.log.error({ err }, 'lead email delivery failed')), 30_000)
leadEmailDelivery.unref()
// The website agent's demo requests: make leads for any that are due (agent/outbox.js).
const agentDelivery = setInterval(() => app.agentOutbox.deliverPending().catch((err) => app.log.error({ err }, 'website agent outbox failed')), 30_000)
agentDelivery.unref()
// Website agent chats are deleted 30 days after their last message (agent/store.js).
const agentPurge = setInterval(() => app.siteAgent?.store.purgeExpired().catch((err) => app.log.error({ err }, 'website agent purge failed')), 60 * 60_000)
agentPurge.unref()

// Expired sessions are refused when used; this just keeps the table small.
const sweep = setInterval(() => app.sessions.removeExpired().catch((err) => app.log.error({ err }, 'session sweep failed')), 15 * 60_000)
sweep.unref()

const shutdown = async () => {
  await app.close()
  await db.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

try {
  await app.listen({ port, host })
} catch (err) {
  app.log.error(err)
  process.exit(1)
}

/** Local dev: Deskavo's business, else the sample one, else any business of the platform's own account. */
async function localOwnBusiness(db) {
  const { rows } = await db.query(
    `select b.id from businesses b join tenants t on t.id = b.tenant_id where t.internal
     order by b.id = $1 desc, b.id = $2 desc, b.name limit 1`,
    [DESKAVO_IDS.business, IDS.businesses.pulse],
  )
  return rows[0]?.id ?? null
}

/** Telnyx keys, when both are set and the public key reads as one. */
function telnyxFromEnv(env) {
  const { TELNYX_API_KEY: apiKey, TELNYX_PUBLIC_KEY: publicKey } = env
  if (!apiKey && !publicKey) return null
  try {
    if (!apiKey) throw new Error('TELNYX_API_KEY is not set.')
    telnyxPublicKey(publicKey)
  } catch (err) {
    console.error(`${err.message} Telnyx calls stay off.`)
    return null
  }
  return { apiKey, publicKey, phone: env.TELNYX_PHONE_NUMBER || null }
}

function voiceAgentFromEnv(env) {
  if (!env.DEEPGRAM_API_KEY) return null
  const missing = ['GEMINI_API_KEY', 'VOICE_WEBHOOK_SECRET'].filter((k) => !env[k])
  if (missing.length) {
    console.error(`DEEPGRAM_API_KEY is set but ${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} not: the AI receptionist stays off.`)
    return null
  }
  const model = env.VOICE_AGENT_MODEL || undefined
  return {
    deepgramKey: env.DEEPGRAM_API_KEY,
    model,
    voice: env.VOICE_AGENT_VOICE || undefined,
    secret: env.VOICE_WEBHOOK_SECRET,
    publicUrl: env.VOICE_PUBLIC_URL || null,
    telnyx: telnyxFromEnv(env),
    twilio: env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN ? { accountSid: env.TWILIO_ACCOUNT_SID, authToken: env.TWILIO_AUTH_TOKEN, phone: env.TWILIO_PHONE_NUMBER || null } : null,
    staffNumber: env.STAFF_TRANSFER_NUMBER || null,
    maxCallMs: Math.max(2, Number(env.VOICE_MAX_CALL_MINUTES) || 10) * 60_000,
    blockedNumbers: (env.VOICE_BLOCKED_NUMBERS || '').split(',').map((n) => n.replace(/[^\d+]/g, '')).filter(Boolean),
    summaryModel: createGeminiChatModel({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || undefined }),
  }
}
