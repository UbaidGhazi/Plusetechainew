import { ApiError } from '../../lib/apiClient.js'

/** The server's message for a failed request, or a plain fallback. */
export function errorMessage(err, fallback) {
  if (err instanceof ApiError && err.status < 500 && err.body?.error?.message) return err.body.error.message
  return fallback
}

/** Field errors from a 409/422 answer, as { field: message }. */
export function fieldErrorsOf(err) {
  const fe = err instanceof ApiError ? err.body?.error?.fieldErrors : null
  return fe ? Object.fromEntries(Object.entries(fe).map(([k, v]) => [k.split('.').pop(), v[0]])) : {}
}
