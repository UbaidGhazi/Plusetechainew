import { describe, it, expect, vi } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SITE } from '../demoData.js'
import { CHAT_COPY, scriptedReply } from './chatEngine.js'
import WebsiteDemo from './WebsiteDemo.jsx'

describe('scripted chat answers', () => {
  it('answers from the sample FAQs', () => {
    expect(scriptedReply('What are your office hours?')).toEqual({ kind: 'answer', text: SITE.faqs[0].answer })
  })

  it.each(['How much is the 2-bed condo?', 'What is the price?', 'Is the condo available on Saturday?', 'Should I invest now?', 'Can you fix my roof?'])(
    'hands off "%s"',
    (q) => {
      expect(scriptedReply(q)).toEqual({ kind: 'handoff', text: CHAT_COPY.handoff })
    },
  )
})

async function openChat(user) {
  await user.click(screen.getByRole('button', { name: 'Open chat' }))
  return screen.getByRole('dialog', { name: 'Sample Realty chat' })
}

async function ask(user, dialog, text) {
  await user.type(within(dialog).getByRole('textbox', { name: 'Your question' }), `${text}{Enter}`)
}

const assistantReplies = (dialog) => [...within(dialog).getByRole('log').querySelectorAll('li')].filter((li) => li.textContent.startsWith('AI assistant: '))

describe('website chat demo', () => {
  it('opens with the AI greeting, answers an FAQ, and Escape closes it back to the launcher', async () => {
    const user = userEvent.setup()
    render(<WebsiteDemo replyDelay={0} />)
    const dialog = await openChat(user)
    expect(within(dialog).getByText('AI assistant')).toBeInTheDocument()
    expect(within(dialog).getByRole('textbox', { name: 'Your question' })).toHaveFocus()
    await ask(user, dialog, 'Is there parking at the office?')
    await waitFor(() => expect(within(dialog).getByRole('log')).toHaveTextContent(SITE.faqs[3].answer))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: 'Open chat' })).toHaveFocus()
  })

  it('a price question hands off to a person with the contact form', async () => {
    const user = userEvent.setup()
    render(<WebsiteDemo replyDelay={0} />)
    const dialog = await openChat(user)
    await ask(user, dialog, 'How much is the 2-bed condo?')
    expect(await within(dialog).findByRole('form', { name: 'Leave your details' })).toBeInTheDocument()
    expect(within(dialog).getByRole('log')).toHaveTextContent(CHAT_COPY.handoff)
    expect(within(dialog).getByRole('textbox', { name: 'How can we help?' })).toHaveValue('How much is the 2-bed condo?')
  })

  it('the 11th message shows the contact form with no AI reply', async () => {
    const user = userEvent.setup()
    render(<WebsiteDemo replyDelay={0} />)
    const dialog = await openChat(user)
    for (let i = 0; i < 10; i++) {
      await ask(user, dialog, 'What are your office hours?')
      await waitFor(() => expect(assistantReplies(dialog)).toHaveLength(i + 2)) // + greeting
    }
    expect(screen.getByText('AI replies: 10 of 10')).toBeInTheDocument()
    await ask(user, dialog, 'Where is your office located?')
    expect(await within(dialog).findByRole('form', { name: 'Leave your details' })).toBeInTheDocument()
    expect(assistantReplies(dialog)).toHaveLength(11) // greeting + 10: no reply to the 11th
    expect(within(dialog).getByRole('log')).toHaveTextContent(CHAT_COPY.limit)
    expect(within(dialog).queryByRole('textbox', { name: 'Your question' })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: 'Back to chat' })).toBeNull()
  })

  it('Simulate service failure shows the fallback form straight away', async () => {
    const user = userEvent.setup()
    render(<WebsiteDemo replyDelay={0} />)
    await user.click(screen.getByRole('switch', { name: 'Simulate service failure' }))
    const dialog = await openChat(user)
    expect(within(dialog).getByRole('log')).toHaveTextContent(CHAT_COPY.fallback)
    expect(within(dialog).getByRole('form', { name: 'Leave your details' })).toBeInTheDocument()
    expect(assistantReplies(dialog)).toHaveLength(0)
  })

  it('the contact form checks details, then the lead appears in the tracker as New', async () => {
    const user = userEvent.setup()
    render(<WebsiteDemo replyDelay={0} />)
    const dialog = await openChat(user)
    await ask(user, dialog, 'Is the condo available on Saturday?')
    const form = await within(dialog).findByRole('form', { name: 'Leave your details' })
    await user.click(within(form).getByRole('button', { name: 'Send details' }))
    expect(within(form).getByRole('textbox', { name: 'Name' })).toHaveAttribute('aria-invalid', 'true')

    await user.type(within(form).getByRole('textbox', { name: 'Name' }), 'Sample Visitor')
    await user.type(within(form).getByRole('textbox', { name: 'Email' }), 'visitor@example.test')
    await user.click(within(form).getByRole('checkbox'))
    await user.click(within(form).getByRole('button', { name: 'Send details' }))

    expect(await within(dialog).findByText(/Your reference is/)).toHaveTextContent('DEMO-3001')
    const tracker = screen.getByRole('region', { name: 'Lead tracker' })
    const lead = within(tracker).getByRole('listitem', { name: 'Lead L-3001, New' })
    expect(lead).toHaveTextContent('Sample Visitor · visitor@example.test')
    expect(lead).toHaveTextContent('Is the condo available on Saturday?')
    expect(within(tracker).getByRole('listitem', { name: 'Lead L-1038, Overdue' })).toBeInTheDocument()
  })

  it('uses the API reply when the server is there, and its session id', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ state: 'ok', reply: SITE.faqs[3].answer, repliesLeft: 9, source: 'model' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    try {
      const user = userEvent.setup()
      render(<WebsiteDemo replyDelay={0} />)
      const dialog = await openChat(user)
      await ask(user, dialog, 'Can I leave my car there?')
      await waitFor(() => expect(within(dialog).getByRole('log')).toHaveTextContent(SITE.faqs[3].answer))
      expect(screen.getByText('Answers: AI model picks the approved FAQ')).toBeInTheDocument()
      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe('/api/demo/chat')
      expect(JSON.parse(init.body)).toEqual({ mode: 'website', sessionId: expect.stringMatching(/^[0-9a-f-]{36}$/), message: 'Can I leave my car there?' })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('an API handoff shows the handoff wording and the contact form', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ state: 'handoff', reply: null, repliesLeft: 9, source: 'rule' }), { status: 200 })))
    try {
      const user = userEvent.setup()
      render(<WebsiteDemo replyDelay={0} />)
      const dialog = await openChat(user)
      await ask(user, dialog, 'How much is the 2-bed condo?')
      expect(await within(dialog).findByRole('form', { name: 'Leave your details' })).toBeInTheDocument()
      expect(assistantReplies(dialog).at(-1)).toHaveTextContent(CHAT_COPY.handoff)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('falls back to scripted answers when the API is missing (404)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
    try {
      const user = userEvent.setup()
      render(<WebsiteDemo replyDelay={0} />)
      const dialog = await openChat(user)
      await ask(user, dialog, 'Do you handle rentals?')
      await waitFor(() => expect(within(dialog).getByRole('log')).toHaveTextContent(SITE.faqs[7].answer))
      expect(screen.getByText('Answers: scripted sample matching')).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('shows messages as plain text', async () => {
    const user = userEvent.setup()
    render(<WebsiteDemo replyDelay={0} />)
    const dialog = await openChat(user)
    await ask(user, dialog, '<img src=x onerror=alert(1)>')
    await within(dialog).findByRole('form', { name: 'Leave your details' })
    expect(dialog.querySelector('img')).toBeNull()
    expect(within(dialog).getByRole('log')).toHaveTextContent('<img src=x onerror=alert(1)>')
  })
})
