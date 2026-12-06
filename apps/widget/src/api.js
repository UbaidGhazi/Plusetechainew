// Calls from the chat panel. The panel runs on Pulse's own origin (inside the iframe), so these
// are same-origin requests. Any failure becomes { failed: true }: the panel then shows the
// contact form in plain words, never an error code.

async function request(path, options) {
  try {
    const res = await fetch(path, { headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, ...options })
    const body = await res.json().catch(() => null)
    return { ok: res.ok, status: res.status, body }
  } catch {
    return { ok: false, status: 0, body: null }
  }
}

export async function loadConfig(siteKey) {
  const res = await request(`/api/widget/config?siteKey=${encodeURIComponent(siteKey)}`, { method: 'GET', headers: { Accept: 'application/json' } })
  return res.ok ? res.body : { failed: true, notFound: res.status === 404 }
}

export async function sendMessage({ siteKey, sessionId, message }) {
  const res = await request('/api/chat', { method: 'POST', body: JSON.stringify({ siteKey, sessionId, message }) })
  return res.ok ? res.body : { failed: true }
}

/** Contact form: one idempotency key per form, so a double click or retry makes one lead. */
export async function sendContact({ siteKey, idempotencyKey, values }) {
  const res = await request('/api/inquiries', {
    method: 'POST',
    body: JSON.stringify({ ...values, website: '', siteKey, idempotencyKey }),
  })
  if (res.ok) return { reference: res.body.reference }
  return { failed: true, fieldErrors: res.status === 422 ? res.body?.error?.fieldErrors : null }
}

/** One chat session per tab and site key; the server counts replies against it. */
export function sessionIdFor(siteKey) {
  const key = `pulse-chat-session:${siteKey}`
  try {
    let id = sessionStorage.getItem(key)
    if (!id) {
      id = crypto.randomUUID()
      sessionStorage.setItem(key, id)
    }
    return id
  } catch {
    return crypto.randomUUID() // storage blocked: a new session each load, still counted by the server
  }
}
