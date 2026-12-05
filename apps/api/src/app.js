import Fastify from 'fastify'

// App factory: tests use buildApp().inject() without opening a port.
export function buildApp(opts = {}) {
  const app = Fastify({ logger: opts.logger ?? false })

  app.get('/api/health', async () => ({ status: 'ok' }))

  return app
}
