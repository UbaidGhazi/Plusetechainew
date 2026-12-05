import { IDS } from '@pulse/db'
import { buildApp } from './app.js'
import { openDatabase } from './db.js'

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

const db = await openDatabase(env)
const app = buildApp({
  db,
  logger: true,
  inquiryBusinessId,
  // Tests may raise the limit; the default is 5 per IP per 10 minutes.
  inquiryRateLimit: { max: Number(env.INQUIRY_RATE_LIMIT_MAX) || 5, timeWindow: '10 minutes' },
  trustProxy: env.TRUST_PROXY === 'true' ? true : Number(env.TRUST_PROXY) || false,
})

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
