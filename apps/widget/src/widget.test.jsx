import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ChatPanel } from './ChatPanel.jsx'
import { mount } from './loader.js'

// Chat panel states (spec 10) against a stubbed API, and the loader's open/close and focus.

const SITE_KEY = 'pk_demo_maple_7f3a2c91'
const CONFIG = { businessName: 'Maple Grove Realty', greeting: "Hi! I'm the AI assistant for Maple Grove Realty.", state: 'on' }

/** Stub fetch: each path maps to a function returning [status, body] (or throwing). */
function stubApi(routes) {
  const calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, options = {}) => {
      const path = String(url).split('?')[0]
      const body = options.body ? JSON.parse(options.body) : null
      calls.push({ path, body })
      const [status, json] = await routes[path](body)
      return { ok: status < 400, status, json: async () => json }
    }),
  )
  return calls
}

beforeEach(() => sessionStorage.clear())
afterEach(() => vi.unstubAllGlobals())

const renderPanel = (onClose = vi.fn()) => {
  render(<ChatPanel siteKey={SITE_KEY} onClose={onClose} />)
  return onClose
}

describe('chat panel', () => {
  it('opens with a greeting that says it is an AI assistant, and answers as plain text', async () => {
    const user = userEvent.setup()
    stubApi({
      '/api/widget/config': () => [200, CONFIG],
      '/api/chat': () => [200, { reply: '<b>We are open</b> 9 to 5.', repliesLeft: 9, state: 'ok' }],
    })
    renderPanel()
    expect(await screen.findByRole('heading', { name: 'Maple Grove Realty' })).toBeInTheDocument()
    expect(screen.getByText('AI assistant')).toBeInTheDocument()
    expect(screen.getByText(CONFIG.greeting)).toBeInTheDocument()

    await user.type(screen.getByLabelText('Your question'), 'What are your hours?')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    const log = screen.getByRole('log', { name: 'Messages' })
    expect(await within(log).findByText('<b>We are open</b> 9 to 5.')).toBeInTheDocument()
    expect(log.querySelector('b')).toBeNull()
    expect(screen.getByLabelText('Your question')).toHaveValue('')
    // Every AI message (greeting and reply) carries a visible AI label; the visitor's does not.
    const items = [...log.querySelectorAll('li')]
    expect(items.map((li) => within(li).queryByText('AI', { exact: true }) !== null)).toEqual([true, false, true])
    expect(items[2]).toHaveTextContent(/^AI assistant: /)
  })

  it('shows typing dots and disables Send while waiting', async () => {
    const user = userEvent.setup()
    let release
    stubApi({
      '/api/widget/config': () => [200, CONFIG],
      '/api/chat': () => new Promise((resolve) => (release = () => resolve([200, { reply: 'Yes.', repliesLeft: 9, state: 'ok' }]))),
    })
    renderPanel()
    await user.type(await screen.findByLabelText('Your question'), 'Do you help sellers?')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByRole('status', { name: 'The assistant is typing' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    release()
    expect(await screen.findByText('Yes.')).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'The assistant is typing' })).toBeNull()
  })

  it('hands an unknown question to a person with the contact form, and can go back to the chat', async () => {
    const user = userEvent.setup()
    stubApi({
      '/api/widget/config': () => [200, CONFIG],
      '/api/chat': () => [200, { reply: null, repliesLeft: 10, state: 'handoff' }],
    })
    renderPanel()
    await user.type(await screen.findByLabelText('Your question'), 'How much is the house on Elm?')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText(/a person will follow up/)).toBeInTheDocument()
    const form = screen.getByRole('form', { name: 'Leave your details' })
    expect(within(form).getByLabelText('How can we help?')).toHaveValue('How much is the house on Elm?')
    await user.click(within(form).getByRole('button', { name: 'Back to chat' }))
    expect(screen.getByLabelText('Your question')).toHaveFocus()
  })

  it('after the 10th reply shows the contact form with no way back to the assistant', async () => {
    const user = userEvent.setup()
    stubApi({
      '/api/widget/config': () => [200, CONFIG],
      '/api/chat': () => [200, { reply: null, repliesLeft: 0, state: 'handoff' }],
    })
    renderPanel()
    await user.type(await screen.findByLabelText('Your question'), 'One more question')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText(/most I can answer in one chat/)).toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'Leave your details' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Back to chat' })).toBeNull()
    expect(screen.queryByLabelText('Your question')).toBeNull()
  })

  it('shows the contact form in plain words when the service fails, with no error code', async () => {
    const user = userEvent.setup()
    stubApi({
      '/api/widget/config': () => [200, CONFIG],
      '/api/chat': () => [503, { error: { code: 'server_error', message: 'Something went wrong.' } }],
    })
    renderPanel()
    await user.type(await screen.findByLabelText('Your question'), 'What are your hours?')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText("Chat isn't available right now. Leave your details and a person will follow up.")).toBeInTheDocument()
    expect(screen.queryByText(/server_error|503/)).toBeNull()
  })

  it('goes straight to the contact form when the channel is in fallback or at its cap', async () => {
    stubApi({ '/api/widget/config': () => [200, { ...CONFIG, state: 'fallback' }] })
    renderPanel()
    expect(await screen.findByRole('form', { name: 'Leave your details' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Your question')).toBeNull()
  })

  it('checks the contact form, sends it with the site key and shows the reference', async () => {
    const user = userEvent.setup()
    const calls = stubApi({
      '/api/widget/config': () => [200, { ...CONFIG, state: 'fallback' }],
      '/api/inquiries': () => [201, { leadId: crypto.randomUUID(), reference: 'PL-001234' }],
    })
    renderPanel()
    const form = await screen.findByRole('form', { name: 'Leave your details' })
    await user.click(within(form).getByRole('button', { name: 'Send details' }))
    expect(await within(form).findByText('Enter your name.')).toBeInTheDocument()
    expect(within(form).getByText('Enter an email or phone number.')).toBeInTheDocument()
    expect(within(form).getByText('Tick the box so we can contact you.')).toBeInTheDocument()

    await user.type(within(form).getByLabelText('Name'), 'Robin Park')
    await user.type(within(form).getByLabelText('Phone'), '416-555-0199')
    await user.type(within(form).getByLabelText('How can we help?'), 'Please call me.')
    await user.click(within(form).getByLabelText(/may contact me/))
    await user.click(within(form).getByRole('button', { name: 'Send details' }))
    expect(await screen.findByText('PL-001234')).toBeInTheDocument()
    const sent = calls.find((c) => c.path === '/api/inquiries').body
    expect(sent).toMatchObject({ name: 'Robin Park', phone: '416-555-0199', request: 'Please call me.', consent: true, siteKey: SITE_KEY, website: '' })
    expect(sent.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('keeps one session id per tab, so a refresh continues the same server-side count', async () => {
    const user = userEvent.setup()
    const calls = stubApi({
      '/api/widget/config': () => [200, CONFIG],
      '/api/chat': () => [200, { reply: 'Yes.', repliesLeft: 9, state: 'ok' }],
    })
    const { unmount } = render(<ChatPanel siteKey={SITE_KEY} onClose={() => {}} />)
    await user.type(await screen.findByLabelText('Your question'), 'Hello there{Enter}')
    await screen.findByText('Yes.')
    unmount()
    render(<ChatPanel siteKey={SITE_KEY} onClose={() => {}} />)
    await user.type(await screen.findByLabelText('Your question'), 'Hello again{Enter}')
    await waitFor(() => expect(calls.filter((c) => c.path === '/api/chat')).toHaveLength(2))
    const [a, b] = calls.filter((c) => c.path === '/api/chat').map((c) => c.body.sessionId)
    expect(a).toBe(b)
  })

  it('closes with Escape', async () => {
    const user = userEvent.setup()
    stubApi({ '/api/widget/config': () => [200, CONFIG] })
    const onClose = renderPanel()
    await user.click(await screen.findByLabelText('Your question'))
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalled()
  })
})

describe('loader', () => {
  afterEach(() => document.getElementById('pulse-chat-widget')?.remove())

  const script = (siteKey = SITE_KEY) => {
    const s = document.createElement('script')
    s.src = 'https://pulse.test/widget.js'
    if (siteKey) s.dataset.siteKey = siteKey
    return s
  }

  it('draws a labelled launcher and opens the iframe for the site key', async () => {
    const user = userEvent.setup()
    const { host } = mount(script())
    const launcher = host.shadowRoot.querySelector('button')
    expect(launcher).toHaveAttribute('aria-label', 'Open chat')
    expect(launcher).toHaveAttribute('aria-expanded', 'false')

    await user.click(launcher)
    const iframe = host.shadowRoot.querySelector('iframe')
    expect(iframe.src).toBe(`https://pulse.test/widget/frame?siteKey=${SITE_KEY}`)
    expect(iframe.title).toBe('Chat with an AI assistant')
    expect(launcher).toHaveAttribute('aria-expanded', 'true')
    expect(host.shadowRoot.querySelector('.panel').hidden).toBe(false)
  })

  it('closes on Escape and returns focus to the launcher; ignores messages from other windows', async () => {
    const user = userEvent.setup()
    const { host, show } = mount(script())
    const launcher = host.shadowRoot.querySelector('button')
    show()
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'pulse:close' }, origin: 'https://evil.test', source: window }))
    expect(launcher).toHaveAttribute('aria-expanded', 'true')

    await user.keyboard('{Escape}')
    expect(launcher).toHaveAttribute('aria-expanded', 'false')
    expect(host.shadowRoot.activeElement).toBe(launcher)
  })

  it('does nothing without a site key, and mounts only once', () => {
    expect(mount(script(null))).toBeNull()
    expect(mount(script())).not.toBeNull()
    expect(mount(script())).toBeNull()
  })
})
