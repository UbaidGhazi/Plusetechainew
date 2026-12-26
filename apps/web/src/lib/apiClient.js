// Thin fetch wrapper. Same-site requests carry the HTTP-only session cookie; the browser code
// never sees the session token. Writes from a signed-in user also send the session's CSRF token,
// which is fetched once and kept in memory only (never localStorage).
export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message || body?.message || `Request failed with ${status}`)
    this.status = status
    this.body = body
    this.code = body?.error?.code
  }
}

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
// Sign-in steps and public forms run without a session, so they have no CSRF token.
const NO_CSRF = ['/auth/login', '/auth/mfa', '/auth/mfa/setup', '/auth/reset', '/auth/password', '/inquiries', '/plan-requests']

let csrfToken = null
let unauthorizedListener = null

/** Forget the CSRF token: call on sign-in and sign-out, since each session has its own. */
export function resetCsrfToken() {
  csrfToken = null
}

/** Called with the ApiError whenever a request that needed a session comes back 401 or suspended. */
export function onUnauthorized(listener) {
  unauthorizedListener = listener
}

async function send(path, { method = 'GET', body, headers, ...rest }) {
  // Absolute URL from the page origin: same-site in the browser, and resolvable in test runners.
  const res = await fetch(new URL(`/api${path}`, window.location.origin), {
    method,
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
    ...rest,
  })
  const data = res.status === 204 || res.status === 202 ? null : await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, data)
  return data
}

async function getCsrfToken() {
  csrfToken ??= (await send('/auth/csrf', {})).token
  return csrfToken
}

export async function api(path, options = {}) {
  const method = (options.method ?? 'GET').toUpperCase()
  const needsCsrf = UNSAFE.has(method) && !NO_CSRF.includes(path) && !path.startsWith('/plan-requests/')
  try {
    if (!needsCsrf) return await send(path, { ...options, method })
    const attempt = async () => send(path, { ...options, method, headers: { ...options.headers, 'X-CSRF-Token': await getCsrfToken() } })
    try {
      return await attempt()
    } catch (err) {
      // The token belongs to an older session (e.g. signed in again in another tab): fetch it once more.
      if (err.code !== 'csrf_failed') throw err
      resetCsrfToken()
      return await attempt()
    }
  } catch (err) {
    const sessionLost = err.status === 401 || err.code === 'account_suspended'
    if (sessionLost && !NO_CSRF.includes(path)) unauthorizedListener?.(err)
    throw err
  }
}
