import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { VOICE_PROMPTS } from '@pulse/shared'
import { BUSINESSES } from '../demoData.js'
import { NAMES, SAMPLE_CALL, advance, answered, formatNumber, startCall } from './callEngine.js'
import ReceptionistDemo from './ReceptionistDemo.jsx'

const [REALTY, AUTO] = BUSINESSES

describe('receptionist call flow', () => {
  it('two unclear menu answers end the call with the neutral fallback and nothing collected', () => {
    let call = advance(startCall(), '7')
    expect(call.stage).toBe('menu')
    expect(call.say).toEqual([VOICE_PROMPTS.menuRetry(NAMES)])
    call = advance(call, 'pizza')
    expect(call).toMatchObject({ stage: 'ended', outcome: 'unclear', businessId: null, caller: {} })
    expect(call.say).toEqual([VOICE_PROMPTS.menuUnclear()])
  })

  it('takes a callback request: name, number (one retry), reason', () => {
    let call = advance(startCall(), 'two')
    expect(call).toMatchObject({ stage: 'faq', businessId: 'auto' })
    call = advance(call, 'Is the car ready?')
    expect(call.needsAnswer).toBe(true)
    call = answered(call, { kind: 'handoff' })
    expect(call).toMatchObject({ stage: 'name', say: [VOICE_PROMPTS.askName(false)] })
    call = advance(call, 'Sam Sample')
    call = advance(call, '12')
    expect(call).toMatchObject({ stage: 'number', say: [VOICE_PROMPTS.askNumberAgain()] })
    call = advance(call, '555 010 0123')
    call = advance(call, 'Brake check')
    expect(call).toMatchObject({ stage: 'ended', outcome: 'callback', caller: { name: 'Sam Sample', number: '5550100123', reason: 'Brake check' } })
    expect(formatNumber('5550100123')).toBe('(555) 010-0123')
  })

  it('a caller who asks for a callback goes straight to the name', () => {
    const call = advance(advance(startCall(), '1'), 'Can someone call me back?')
    expect(call).toMatchObject({ stage: 'name', say: [VOICE_PROMPTS.askName(true)] })
  })

  it('two bad numbers end the call and drop the name', () => {
    let call = advance(advance(advance(startCall(), '1'), 'callback'), 'Sam')
    call = advance(advance(call, 'no'), 'nope')
    expect(call).toMatchObject({ stage: 'ended', outcome: 'no-number', caller: {} })
  })
})

// Answers from the scripted matching for the chosen business, as without the API.
const scripted = vi.fn((message, { fallback }) => Promise.resolve({ ...fallback(message), source: 'scripted' }))
afterEach(() => scripted.mockClear())

const log = () => screen.getByRole('log')
const inbox = (b) => screen.getByRole('region', { name: `Inbox · ${b.name}` })
const meter = (b) => screen.getByRole('meter', { name: `Sample business allowance · ${b.name}` })

async function say(user, text) {
  await user.type(screen.getByRole('textbox', { name: 'What you say to the receptionist' }), `${text}{Enter}`)
}

function renderDemo() {
  render(<ReceptionistDemo getReply={scripted} replyDelay={0} pace={1} />)
  return userEvent.setup()
}

describe('receptionist demo', () => {
  it('Business A: key 1 picks it, the AI says it is an AI and answers only from its FAQs, and only its inbox gets the summary', async () => {
    const user = renderDemo()
    await user.click(screen.getByRole('button', { name: 'Start the sample call' }))
    expect(log()).toHaveTextContent(VOICE_PROMPTS.menu(NAMES))
    await user.keyboard('1')
    expect(log()).toHaveTextContent(`You're through to the AI receptionist for ${REALTY.name}`)

    await say(user, 'What are your office hours?')
    await waitFor(() => expect(log()).toHaveTextContent(REALTY.faqs[0].answer))
    expect(scripted).toHaveBeenLastCalledWith('What are your office hours?', expect.objectContaining({ request: { mode: 'receptionist', businessId: 'realty' } }))

    // Business B's FAQ is not Business A's: it becomes a callback request.
    await say(user, 'Do you service electric or hybrid cars?')
    await waitFor(() => expect(log()).toHaveTextContent(VOICE_PROMPTS.askName(false)))
    expect(log()).not.toHaveTextContent(AUTO.faqs[3].answer)

    await say(user, 'Sam Sample')
    await say(user, '555 010 0123')
    await say(user, 'Selling my condo')
    await waitFor(() => expect(log()).toHaveTextContent(VOICE_PROMPTS.done(REALTY.name)))

    expect(within(inbox(REALTY)).getByText('Sam Sample')).toBeInTheDocument()
    expect(within(inbox(REALTY)).getByText('(555) 010-0123')).toBeInTheDocument()
    expect(within(inbox(REALTY)).getByText('Selling my condo')).toBeInTheDocument()
    expect(within(inbox(AUTO)).getByText('No callback requests yet.')).toBeInTheDocument()
    expect(meter(REALTY)).toHaveAttribute('aria-valuenow', '63')
    expect(meter(AUTO)).toHaveAttribute('aria-valuenow', '79')
    expect(screen.getByRole('button', { name: 'Call again' })).toBeInTheDocument()
  })

  it('an invalid choice twice ends the call and collects nothing', async () => {
    const user = renderDemo()
    await user.click(screen.getByRole('button', { name: 'Start the sample call' }))
    await user.click(screen.getByRole('button', { name: '3' }))
    expect(log()).toHaveTextContent(VOICE_PROMPTS.menuRetry(NAMES))
    await user.keyboard('9')
    expect(log()).toHaveTextContent(VOICE_PROMPTS.menuUnclear())
    expect(log()).toHaveTextContent('Nothing was collected')
    expect(screen.queryByRole('textbox')).toBeNull()
    for (const b of BUSINESSES) expect(within(inbox(b)).getByText('No callback requests yet.')).toBeInTheDocument()
    expect(meter(REALTY)).toHaveAttribute('aria-valuenow', '62')
    expect(meter(AUTO)).toHaveAttribute('aria-valuenow', '79')
    expect(scripted).not.toHaveBeenCalled()
  })

  it('Business B: a price question becomes a callback request in its inbox, and its meter passes the 80% alert', async () => {
    const user = renderDemo()
    await user.click(screen.getByRole('button', { name: 'Start the sample call' }))
    await user.click(screen.getByRole('button', { name: `2, ${AUTO.name}` }))
    await say(user, 'How much are new brakes?')
    await waitFor(() => expect(log()).toHaveTextContent(VOICE_PROMPTS.askName(false)))
    await say(user, 'Sam Sample')
    await say(user, '5550100123')
    await say(user, 'Brake quote')
    await waitFor(() => expect(within(inbox(AUTO)).getByText('Brake quote')).toBeInTheDocument())
    expect(within(inbox(REALTY)).getByText('No callback requests yet.')).toBeInTheDocument()
    expect(meter(AUTO)).toHaveAttribute('aria-valuetext', '80 of 100 minutes, 80% used')
  })

  it('hanging up mid-call collects nothing', async () => {
    const user = renderDemo()
    await user.click(screen.getByRole('button', { name: 'Start the sample call' }))
    await user.keyboard('2')
    await say(user, 'callback')
    await say(user, 'Sam Sample')
    await user.click(screen.getByRole('button', { name: 'Hang up' }))
    expect(log()).toHaveTextContent('Nothing was collected')
    expect(within(inbox(AUTO)).getByText('No callback requests yet.')).toBeInTheDocument()
  })

  it('without the API it still answers from the scripted FAQs', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 404 }))
    render(<ReceptionistDemo replyDelay={0} pace={1} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Start the sample call' }))
    await user.keyboard('2')
    await say(user, 'Can I drop off my car after hours?')
    await waitFor(() => expect(log()).toHaveTextContent(AUTO.faqs[4].answer))
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ mode: 'receptionist', businessId: 'auto', message: 'Can I drop off my car after hours?' })
    expect(screen.getByText('Answers: scripted sample matching')).toBeInTheDocument()
    fetch.mockRestore()
  })

  it('plays the sample call line by line with captions, and pauses', async () => {
    const user = renderDemo()
    const player = screen.getByRole('region', { name: 'Hear a sample call' })
    await user.click(within(player).getByRole('button', { name: 'Play sample call' }))
    expect(within(player).getByText(SAMPLE_CALL[0].text, { selector: 'span' })).toBeInTheDocument()
    await user.click(within(player).getByRole('button', { name: 'Pause' }))
    expect(within(player).getByRole('button', { name: 'Resume' })).toBeInTheDocument()
    await user.click(within(player).getByRole('button', { name: 'Resume' }))
    await waitFor(() => expect(within(player).getByRole('button', { name: 'Play again' })).toBeInTheDocument(), { timeout: 5000 })
    expect(within(player).getByRole('list', { name: 'Sample call transcript' }).children).toHaveLength(SAMPLE_CALL.length)
  })
})
