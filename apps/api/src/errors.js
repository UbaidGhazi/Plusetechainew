import { ERROR_CODES } from '@pulse/shared'

// Every error leaves the API in one shape: { error: { code, message, fieldErrors? } } (docs/api.md).

const MESSAGES = {
  400: 'That request was not understood.',
  401: 'Please sign in.',
  403: 'You do not have access to this.',
  404: 'Not found.',
  409: 'Someone else changed this. Review the latest version and try again.',
  413: 'That request is too large.',
  415: 'Send the request as JSON.',
  422: 'Check the highlighted fields.',
  429: 'Too many attempts. Please wait a few minutes and try again.',
  500: 'Something went wrong. Please try again.',
}

export function errorBody(status, extra = {}) {
  const code = ERROR_CODES[status] ?? ERROR_CODES[500]
  return { error: { code, message: MESSAGES[status] ?? MESSAGES[500], ...extra } }
}

export function sendError(reply, status, extra) {
  return reply.code(status).send(errorBody(status, extra))
}

/** Fastify error and not-found handlers that keep the shape above and never leak internals. */
export function registerErrorHandlers(app) {
  app.setNotFoundHandler((request, reply) => sendError(reply, 404))
  app.setErrorHandler((error, request, reply) => {
    const status = error.statusCode ?? 500
    if (status >= 500) {
      request.log.error({ err: error }, 'request failed')
      return sendError(reply, 500)
    }
    return sendError(reply, ERROR_CODES[status] ? status : 400)
  })
}
