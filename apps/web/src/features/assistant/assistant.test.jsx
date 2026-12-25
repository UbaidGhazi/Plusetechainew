import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SITE_ASSISTANT } from '@pulse/shared'
import { SiteAssistant } from './SiteAssistant.jsx'
import AssistantPanel from './AssistantPanel.jsx'
import { ASSISTANT_COPY, assistantReply, scriptedSiteReply, sendFile } from './assistantEngine.js'

afterEach(() => {
  delete window.webkitSpeechRecognition
  vi.restoreAllMocks()
})

const renderPanel = (props = {}) => {
  const onClose = vi.fn()
  const getReply = props.getReply ?? vi.fn(async (message) => scriptedSiteReply(message))
  render(<AssistantPanel id="p" onClose={onClose} getReply={getReply} replyDelay={0} {...props} />)
  return { onClose, getReply }
}

describe('Deskavo assistant answers', () => {
  const agentResponse = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
  const CHAT = '0b6f1c2e-3d4a-4b5c-8d6e-7f8091a2b3c4'

  it('asks the website agent, keeps its chat id for the next message, and shows its button and page link', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      agentResponse({ state: 'ok', chatId: CHAT, reply: { kind: 'answer', text: 'AI Receptionist: C$79/month.', action: 'pricing', link: { href: '/solutions/ai-receptionist', title: 'AI Receptionist' }, sources: ['plan:ai_receptionist'], by: 'approved' } }),
    )
    const session = crypto.randomUUID()
    const reply = await assistantReply('How much is the receptionist?', { sessionId: session })
    expect(reply).toEqual({ kind: 'answer', text: 'AI Receptionist: C$79/month.', action: { label: 'View pricing', href: '/pricing' }, link: { href: '/solutions/ai-receptionist', title: 'AI Receptionist' } })
    const first = JSON.parse(fetchSpy.mock.calls[0][1].body)
    expect(fetchSpy.mock.calls[0][0]).toBe('/api/agent/messages')
    expect(first).toEqual({ messageId: expect.any(String), text: 'How much is the receptionist?' })
    await assistantReply('and the setup?', { sessionId: session })
    expect(JSON.parse(fetchSpy.mock.calls[1][1].body)).toMatchObject({ chatId: CHAT, text: 'and the setup?' })
  })

  it('"Request a demo" from the agent asks for it in the chat; links to other sites are dropped', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      agentResponse({ state: 'ok', chatId: CHAT, reply: { kind: 'handoff', text: 'A person will answer.', action: 'demo', link: { href: 'https://evil.example', title: 'x' } } }),
    )
    expect(await assistantReply('roof?', { sessionId: crypto.randomUUID() })).toEqual({ kind: 'handoff', text: 'A person will answer.', action: { label: 'Request a demo', say: 'I would like to book a demo' } })
  })

  it('shows the demo link when the server says the chat reached its limit', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ state: 'limit', chatId: '0b6f1c2e-3d4a-4b5c-8d6e-7f8091a2b3c4' }), { status: 200 }))
    expect(await assistantReply('one more?', { sessionId: 's' })).toEqual({ kind: 'limit', text: ASSISTANT_COPY.limit, action: { label: 'Request a demo', href: '/demo' } })
  })

  it('falls back to Deskavo’s approved answers when the API isn’t there', async () => {
    const ask = vi.fn(async () => {
      throw new Error('no api')
    })
    expect(await assistantReply('Which channels do you work with?', { ask })).toEqual({ kind: 'answer', text: SITE_ASSISTANT.faqs[1].answer })
    const pricing = await assistantReply('How much does it cost?', { ask })
    expect(pricing).toEqual({ kind: 'pricing', text: ASSISTANT_COPY.pricing, action: { label: 'View pricing', href: '/pricing' } })
    expect(pricing.text).not.toMatch(/C\$|\d/)
    expect(await assistantReply('Can you fix my roof?', { ask })).toEqual({ kind: 'handoff', text: ASSISTANT_COPY.handoff, action: { label: 'Request a demo', href: '/demo' } })
  })
})
describe('Deskavo assistant chat', () => {
  it('opens from the round button, loads the panel, and Escape closes it with focus back on the button', async () => {
    const user = userEvent.setup()
    render(<SiteAssistant />)
    const button = screen.getByRole('button', { name: 'Chat with the Deskavo assistant' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    await user.click(button)
    const panel = await screen.findByRole('dialog', { name: ASSISTANT_COPY.name })
    expect(within(panel).getByText(ASSISTANT_COPY.greeting)).toBeInTheDocument()
    expect(within(panel).getByText(ASSISTANT_COPY.status)).toBeInTheDocument()
    await waitFor(() => expect(within(panel).getByLabelText('Your question')).toHaveFocus())
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: 'Chat with the Deskavo assistant' })).toHaveFocus()
  })

  it('sends with Enter, shows the answer and keeps the question box ready', async () => {
    const user = userEvent.setup()
    const { getReply } = renderPanel()
    const box = screen.getByLabelText('Your question')
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    await user.type(box, 'Does the assistant book appointments automatically?{Enter}')
    expect(getReply).toHaveBeenCalledWith('Does the assistant book appointments automatically?', expect.objectContaining({ sessionId: expect.any(String) }))
    const log = screen.getByRole('log', { name: 'Conversation' })
    expect(await within(log).findByText(SITE_ASSISTANT.faqs[2].answer)).toBeInTheDocument()
    expect(within(log).getByText('Does the assistant book appointments automatically?')).toBeInTheDocument()
    expect(box).toHaveValue('')
  })

  it('shows the action link on a handoff, and following it closes the panel', async () => {
    const user = userEvent.setup()
    const { onClose } = renderPanel({ getReply: async () => ({ kind: 'handoff', text: ASSISTANT_COPY.handoff, action: { label: 'Request a demo', href: '/demo' } }) })
    await user.type(screen.getByLabelText('Your question'), 'Can you fix my roof?{Enter}')
    const link = await screen.findByRole('link', { name: 'Request a demo' })
    expect(link).toHaveAttribute('href', '/demo')
    link.addEventListener('click', (e) => e.preventDefault())
    await user.click(link)
    expect(onClose).toHaveBeenCalled()
  })

  it('a "Request a demo" button sends that message in the chat, and a page link is shown', async () => {
    const user = userEvent.setup()
    const getReply = vi.fn(async (message) =>
      message === 'I would like to book a demo'
        ? { kind: 'contact_question', text: 'Great, what is your name?' }
        : { kind: 'handoff', text: 'A person will answer.', action: { label: 'Request a demo', say: 'I would like to book a demo' }, link: { href: '/pricing', title: 'Plans and prices' } },
    )
    renderPanel({ getReply })
    await user.type(screen.getByLabelText('Your question'), 'Can you fix my roof?{Enter}')
    expect(await screen.findByRole('link', { name: 'Read more: Plans and prices' })).toHaveAttribute('href', '/pricing')
    await user.click(screen.getByRole('button', { name: 'Request a demo' }))
    expect(getReply).toHaveBeenLastCalledWith('I would like to book a demo', expect.anything())
    expect(await screen.findByText('Great, what is your name?')).toBeInTheDocument()
  })

  it('shows the offer to book a demo or an appointment; each button sends its message in the chat', async () => {
    const user = userEvent.setup()
    const offer = { text: 'Would you like to book a free demo, or an appointment with our team?', buttons: [{ label: 'Book a demo', say: 'I would like to book a demo' }, { label: 'Book an appointment', say: 'I would like to book an appointment' }] }
    const getReply = vi.fn(async (message) =>
      message.startsWith('I would like') ? { kind: 'contact_question', text: 'What is your name?' } : { kind: 'answer', text: 'Deskavo is a front desk.', offer },
    )
    renderPanel({ getReply })
    await user.type(screen.getByLabelText('Your question'), 'What is Deskavo?{Enter}')
    expect(await screen.findByText(offer.text)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Book an appointment' }))
    expect(getReply).toHaveBeenLastCalledWith('I would like to book an appointment', expect.anything())
    expect(await screen.findByText('What is your name?')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Book a demo' })).toBeInTheDocument()
  })

  it('keeps the agent’s offer only when it is well formed', async () => {
    const agentResponse = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
    const CHAT = '0b6f1c2e-3d4a-4b5c-8d6e-7f8091a2b3c4'
    const buttons = [{ label: 'Book a demo', say: 'I would like to book a demo' }, { label: 'x', say: 42 }, { label: 'third', say: 'c' }]
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => agentResponse({ state: 'ok', chatId: CHAT, reply: { kind: 'answer', text: 'Hi.', action: null, offer: { text: 'Book?', buttons } } }))
    expect(await assistantReply('hi', { sessionId: crypto.randomUUID() })).toEqual({ kind: 'answer', text: 'Hi.', offer: { text: 'Book?', buttons: [buttons[0]] } })
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => agentResponse({ state: 'ok', chatId: CHAT, reply: { kind: 'answer', text: 'Hi.', offer: 'nope' } }))
    expect(await assistantReply('hi', { sessionId: crypto.randomUUID() })).toEqual({ kind: 'answer', text: 'Hi.' })
  })

  it('shows an attached picture in the chat and the agent’s answer to it', async () => {
    const user = userEvent.setup({ applyAccept: false })
    URL.createObjectURL = vi.fn(() => 'blob:preview')
    URL.revokeObjectURL = vi.fn()
    const getFileReply = vi.fn(async () => ({ kind: 'answer', text: 'That looks like a kitchen showroom.' }))
    renderPanel({ getFileReply })
    const file = new File(['img'], 'kitchen.png', { type: 'image/png' })
    await user.upload(document.querySelector('input[type="file"]'), file)
    expect(screen.getByRole('img', { name: 'Attached picture: kitchen.png' })).toHaveAttribute('src', 'blob:preview')
    expect(await screen.findByText('That looks like a kitchen showroom.')).toBeInTheDocument()
    expect(getFileReply).toHaveBeenCalledWith(file, { sessionId: expect.any(String) })
    await user.upload(document.querySelector('input[type="file"]'), new File(['x'], 'a.docx', { type: 'application/msword' }))
    expect(screen.getByText(/I can read pictures/)).toBeInTheDocument()
    expect(getFileReply).toHaveBeenCalledTimes(1)
  })

  it('sends a file to the agent; without the API it asks for a few words instead', async () => {
    const file = new File(['menu'], 'menu.txt', { type: 'text/plain' })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', { status: 404 }))
    expect((await sendFile(file, { sessionId: 's' })).text).toBe(ASSISTANT_COPY.file)
    expect(JSON.parse(fetchSpy.mock.calls[0][1].body)).toMatchObject({ name: 'menu.txt', mime: 'text/plain', data: btoa('menu') })
  })

  it('a spoken question is recorded, written down, sent, and its answer read aloud', async () => {
    let recorder
    const track = { stop: vi.fn() }
    vi.stubGlobal('MediaRecorder', class {
      constructor() { recorder = this; this.state = 'inactive'; this.mimeType = 'audio/webm' }
      start() { this.state = 'recording' }
      stop() { this.state = 'inactive'; this.ondataavailable({ data: new Blob(['a']) }); this.onstop() }
    })
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(text) { this.text = text } })
    vi.stubGlobal('speechSynthesis', { speak: vi.fn(), cancel: vi.fn() })
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [track] }) } })
    try {
      const user = userEvent.setup()
      const hear = vi.fn(async () => ({ text: 'I run a bakery', language: 'en' }))
      const { getReply } = renderPanel({ hear, getReply: vi.fn(async () => ({ kind: 'answer', text: 'A bakery, lovely.' })) })
      await user.click(screen.getByRole('button', { name: 'Speak your question' }))
      await waitFor(() => expect(recorder?.state).toBe('recording'))
      await user.click(screen.getByRole('button', { name: 'Stop listening' }))
      expect(await screen.findByText('A bakery, lovely.')).toBeInTheDocument()
      expect(getReply.mock.calls[0][0]).toBe('I run a bakery')
      expect(track.stop).toHaveBeenCalled()
      expect(window.speechSynthesis.speak.mock.calls[0][0].text).toBe('A bakery, lovely.')
    } finally {
      vi.unstubAllGlobals()
      delete navigator.mediaDevices
    }
  })

  it('refuses a file over 5 MB', async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderPanel()
    const big = new File(['x'], 'scan.pdf', { type: 'application/pdf' })
    Object.defineProperty(big, 'size', { value: 6 * 1024 * 1024 })
    await user.upload(document.querySelector('input[type="file"]'), big)
    expect(screen.getByText('That file is over 5 MB. Please pick a smaller one.')).toBeInTheDocument()
    expect(screen.queryByText('scan.pdf')).toBeNull()
  })

  it('adds an emoji to the question, and Escape closes the emoji list before the panel', async () => {
    const user = userEvent.setup()
    const { onClose } = renderPanel()
    await user.type(screen.getByLabelText('Your question'), 'Thanks ')
    await user.click(screen.getByRole('button', { name: 'Add an emoji' }))
    await user.click(within(screen.getByRole('group', { name: 'Emoji' })).getByRole('button', { name: 'Add 👍' }))
    expect(screen.getByLabelText('Your question')).toHaveValue('Thanks 👍')
    await user.click(screen.getByRole('button', { name: 'Add an emoji' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('group', { name: 'Emoji' })).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalled()
  })

  it('fills the question from the microphone, with a note about the browser’s speech service', async () => {
    let rec
    window.webkitSpeechRecognition = class {
      constructor() {
        rec = this
      }
      start() {}
      abort() {}
    }
    const user = userEvent.setup()
    renderPanel()
    const mic = screen.getByRole('button', { name: 'Speak your question' })
    await user.click(mic)
    expect(screen.getByRole('button', { name: 'Stop listening' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(/may send your voice to its own speech service/)).toBeInTheDocument()
    rec.onresult({ results: [[{ transcript: 'Do you work with dental clinics' }]] })
    rec.onend()
    await waitFor(() => expect(screen.getByLabelText('Your question')).toHaveValue('Do you work with dental clinics'))
    expect(screen.getByRole('button', { name: 'Speak your question' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('hides the microphone when the browser cannot listen', () => {
    renderPanel()
    expect(screen.queryByRole('button', { name: 'Speak your question' })).toBeNull()
  })

  it('starts a new chat from the menu and drops a reply that was still on its way', async () => {
    const user = userEvent.setup()
    let answer
    renderPanel({ getReply: () => new Promise((r) => (answer = r)) })
    await user.type(screen.getByLabelText('Your question'), 'What is Deskavo?{Enter}')
    await user.click(screen.getByRole('button', { name: 'More options' }))
    await user.click(screen.getByRole('button', { name: 'Start a new chat' }))
    answer({ kind: 'answer', text: 'Late answer' })
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByText('Late answer')).toBeNull()
    expect(screen.queryByText('What is Deskavo?')).toBeNull()
    expect(screen.getByText(ASSISTANT_COPY.greeting)).toBeInTheDocument()
  })

  it('shows the privacy note with a link, and it can be dismissed', async () => {
    const user = userEvent.setup()
    renderPanel()
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/trust#your-data')
    await user.click(screen.getByRole('button', { name: 'Dismiss the privacy note' }))
    expect(screen.queryByText(ASSISTANT_COPY.privacy, { exact: false })).toBeNull()
  })
})
