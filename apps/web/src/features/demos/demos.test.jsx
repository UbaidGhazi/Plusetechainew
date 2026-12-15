import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { matchFaq, NEVER_ANSWER } from '@pulse/shared'
import { SampleBanner } from './SampleBanner.jsx'
import { DemoChatPanel } from './DemoChatPanel.jsx'
import { InboxPanel } from './InboxPanel.jsx'
import { LeadTrackerPanel } from './LeadTrackerPanel.jsx'
import { DemoUsageMeter } from './DemoUsageMeter.jsx'
import { BANNERS, BUSINESSES, OVERDUE_EXAMPLE, SITE, WHATSAPP } from './demoData.js'

describe('sample data', () => {
  it('has two businesses, 25 website FAQs and 8 saved replies', () => {
    expect(BUSINESSES.map((b) => b.name)).toEqual(['Sample Realty', 'Sample Auto Shop'])
    expect(SITE.faqs).toHaveLength(25)
    expect(WHATSAPP.savedReplies.map((r) => r.title)).toEqual([
      'Buyer intake', 'Seller intake', 'Listing inquiry', 'Viewing request', 'Confirmation', 'Reschedule', 'Follow-up', 'Handoff',
    ])
  })

  it('every FAQ can be reached: its own question finds its own answer', () => {
    for (const faqs of [SITE.faqs, ...BUSINESSES.map((b) => b.faqs)]) {
      for (const faq of faqs) {
        expect(NEVER_ANSWER.test(faq.question), faq.question).toBe(false)
        expect(matchFaq(faq.question, faqs), faq.question).toBe(faq.answer)
      }
    }
  })

  it('never states a price', () => {
    const all = JSON.stringify({ BUSINESSES, SITE, WHATSAPP })
    expect(all).not.toMatch(/\$\s?\d/)
  })
})

describe('SampleBanner', () => {
  it('shows the sample label', () => {
    render(<SampleBanner>{BANNERS.call}</SampleBanner>)
    expect(screen.getByRole('note')).toHaveTextContent('Sample demo. Not a real call. Sample data.')
  })
})

describe('DemoChatPanel', () => {
  const messages = [
    { id: 1, from: 'assistant', text: 'Hello' },
    { id: 2, from: 'visitor', text: '<b>not bold</b>' },
  ]

  it('shows messages as plain text, with who said each one', () => {
    render(<DemoChatPanel title="Sample Realty" messages={messages} />)
    const log = screen.getByRole('log', { name: 'Messages: Sample Realty' })
    expect(within(log).getByText('<b>not bold</b>', { exact: false })).toBeInTheDocument()
    expect(log.querySelector('b')).toBeNull()
    expect(log).toHaveTextContent('AI assistant:')
    expect(log).toHaveTextContent('Hello')
    expect(log).toHaveTextContent('You: <b>not bold</b>')
  })

  it('shows a visible AI label on every AI reply, and not on the visitor’s messages', () => {
    render(<DemoChatPanel title="Sample Realty" messages={messages} />)
    const items = [...screen.getByRole('log', { name: 'Messages: Sample Realty' }).querySelectorAll('li')]
    for (const li of items) {
      const isAi = li.textContent.startsWith('AI assistant: ')
      expect(within(li).queryByText('AI', { exact: true }) !== null, li.textContent).toBe(isAi)
    }
  })

  it('shows typing dots with a text label', () => {
    render(<DemoChatPanel title="Chat" messages={[]} typing />)
    expect(screen.getByRole('status', { name: 'The assistant is typing' })).toBeInTheDocument()
    expect(screen.getByText('No messages yet.')).toBeInTheDocument()
  })

  it('sends trimmed text and clears the box; blank text is not sent', async () => {
    const user = userEvent.setup()
    const onSend = vi.fn()
    render(<DemoChatPanel title="Chat" messages={[]} onSend={onSend} inputLabel="Your question" />)
    const box = screen.getByRole('textbox', { name: 'Your question' })
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    await user.type(box, '   ')
    await user.keyboard('{Enter}')
    expect(onSend).not.toHaveBeenCalled()
    await user.type(box, '  hours?  {Enter}')
    expect(onSend).toHaveBeenCalledWith('hours?')
    expect(box).toHaveValue('')
  })

  it('caps the message length and has no input when read-only', () => {
    const { unmount } = render(<DemoChatPanel title="Chat" messages={[]} onSend={() => {}} />)
    expect(screen.getByRole('textbox')).toHaveAttribute('maxLength', '500')
    unmount()
    render(<DemoChatPanel title="Chat" messages={[]} />)
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})

describe('InboxPanel', () => {
  it('shows an empty state, then each callback request with its status', () => {
    const { rerender } = render(<InboxPanel businessName="Sample Auto Shop" items={[]} />)
    const inbox = () => screen.getByRole('region', { name: 'Inbox · Sample Auto Shop' })
    expect(inbox()).toHaveTextContent('No callback requests yet.')
    rerender(<InboxPanel businessName="Sample Auto Shop" items={[{ id: 1, name: 'Sample caller', number: '+1 555 0100', reason: 'Brakes', receivedAt: 'Now', status: 'New' }]} />)
    expect(inbox()).toHaveTextContent('1 request')
    expect(within(inbox()).getByText('Brakes')).toBeInTheDocument()
    expect(within(inbox()).getByText('New')).toBeInTheDocument()
  })
})

describe('LeadTrackerPanel', () => {
  it('lists leads with status text, next action and due time, and the overdue example', () => {
    const lead = { id: 'L-1042', channel: 'Website chat', contact: 'Sample buyer', request: 'Viewing', status: 'New', next: 'Confirm a time', due: 'Today' }
    render(<LeadTrackerPanel leads={[lead, OVERDUE_EXAMPLE]} actions={(l) => <button type="button">Book {l.id}</button>} />)
    const tracker = screen.getByRole('region', { name: 'Lead tracker' })
    expect(within(tracker).getByRole('listitem', { name: 'Lead L-1042, New' })).toHaveTextContent('Confirm a time')
    expect(within(tracker).getByRole('listitem', { name: 'Lead L-1038, Overdue' })).toHaveTextContent('Yesterday, 4:00 p.m.')
    expect(within(tracker).getByRole('button', { name: 'Book L-1042' })).toBeInTheDocument()
  })

  it('has an empty state', () => {
    render(<LeadTrackerPanel leads={[]} />)
    expect(screen.getByText('No leads yet.')).toBeInTheDocument()
  })
})

describe('DemoUsageMeter', () => {
  it('measures minutes of the 100-minute sample allowance and flags 80%', () => {
    render(<DemoUsageMeter used={84} businessName="Sample Realty" />)
    const meter = screen.getByRole('meter', { name: 'Sample business allowance · Sample Realty' })
    expect(meter).toHaveAttribute('aria-valuemax', '100')
    expect(meter).toHaveAttribute('aria-valuetext', '84 of 100 minutes, 80% used')
  })
})
