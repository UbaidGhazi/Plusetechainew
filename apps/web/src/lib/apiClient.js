// Thin fetch wrapper. Same-site requests carry the HTTP-only session cookie.
// CSRF token handling is added in Section 5.
export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message || `Request failed with ${status}`)
    this.status = status
    this.body = body
  }
}

export async function api(path, { method = 'GET', body, headers, ...rest } = {}) {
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
  const data = res.status === 204 ? null : await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, data)
  return data
}
