import { IDS } from '@pulse/db'
import { buildApp } from './app.js'
import { openDatabase } from './db.js'
import { authProviderFromEnv } from './auth/providers.js'

const env = process.env
const port = Number(env.API_PORT) || 3001
const host = env.API_HOST || '127.0.0.1'

// Real deployments must name the business that receives landing-page inquiries.
// Local dev falls back to the seeded "Pulse Tech AI Sales" business.
const inquiryBusinessId = env.INQUIRY_BUSINESS_ID || (env.DATABASE_URL ? null : IDS.businesses.pulse)
if (!inquiryBusinessId) {
  console.error('INQUIRY_BUSINESS_ID is required when DATABASE_URL is set.')
  process.exit(1)
}

let authProvider
try {
  authProvider = authProviderFromEnv(env, (msg) => console.info(msg))
} catch (err) {
  console.error(err.message)
  process.exit(1)
}

const db = await openDatabase(env)
const app = buildApp({
  db,
  logger: true,
  inquiryBusinessId,
  // Tests may raise the limit; the default is 5 per IP per 10 minutes.
  inquiryRateLimit: { max: Number(env.INQUIRY_RATE_LIMIT_MAX) || 5, timeWindow: '10 minutes' },
  trustProxy: env.TRUST_PROXY === 'true' ? true : Number(env.TRUST_PROXY) || false,
  authProvider,
  // Tests may raise the sign-in limit too; the default is 10 per IP per 15 minutes per step.
  authRateLimit: { max: Number(env.AUTH_RATE_LIMIT_MAX) || 10, timeWindow: '15 minutes' },
  // Local dev runs on plain http; every other environment must be HTTPS.
  secureCookies: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : env.NODE_ENV === 'production',
  // Tests may raise the chat limit; the default is 30 messages per IP per minute.
  chatRateLimit: { max: Number(env.CHAT_RATE_LIMIT_MAX) || 30, timeWindow: '1 minute' },
  // Signs phone receptionist events from the voice provider (or the simulator). Unset: voice is off.
  voiceSecret: env.VOICE_WEBHOOK_SECRET || undefined,
  allowedOrigins: (env.APP_ORIGIN ?? '').split(',').map((s) => s.trim()).filter(Boolean),
})
if (authProvider.name === 'dev') app.log.warn('Using the dev sign-in (password "demo"). Never use this outside local development and tests.')

// Alerts are also sent right after each change; this picks up retries and anything missed.
const delivery = setInterval(() => app.notifier.deliverPending().catch((err) => app.log.error({ err }, 'notification delivery failed')), 30_000)
delivery.unref()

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
