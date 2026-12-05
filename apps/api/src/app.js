import Fastify from 'fastify'
import rateLimitPlugin from '@fastify/rate-limit'
import { errorBody, registerErrorHandlers } from './errors.js'
import inquiryRoutes from './routes/inquiries.js'

/**
 * App factory. Tests pass an in-memory database and call app.inject() without opening a port.
 * options:
 *   db                 from @pulse/db createDb (required for routes that store data)
 *   inquiryBusinessId  business that receives landing-page inquiries (Pulse Tech AI Sales)
 *   inquiryRateLimit   { max, timeWindow } per IP for POST /api/inquiries
 *   trustProxy         set when running behind the host's proxy so rate limits see the real IP
 */
export function buildApp({
  db,
  logger = false,
  inquiryBusinessId,
  inquiryRateLimit = { max: 5, timeWindow: '10 minutes' },
  trustProxy = false,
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

  app.get('/api/health', async () => ({ status: 'ok' }))

  app.register(async (scope) => {
    await scope.register(inquiryRoutes, { businessId: inquiryBusinessId, rateLimit: inquiryRateLimit })
  })

  return app
}
