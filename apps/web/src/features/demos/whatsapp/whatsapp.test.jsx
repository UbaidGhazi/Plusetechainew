import { describe, it, expect } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { WHATSAPP } from '../demoData.js'
import { initialState, reducer } from './whatsappDemo.js'
import WhatsAppDemo from './WhatsAppDemo.jsx'

const run = (actions, state = initialState('open')) => actions.reduce(reducer, state)

describe('WhatsApp demo rules', () => {
  it('the first customer message opens a lead and gets the greeting in open hours', () => {
    const s = run([{ type: 'customer', text: 'I want to see a 2-bed apartment' }])
    expect(s.messages.map((m) => m.from)).toEqual(['customer', 'auto'])
    expect(s.messages[1].text).toBe(WHATSAPP.greeting)
    expect(s.lead).toMatchObject({ channel: 'WhatsApp', status: 'New', request: 'I want to see a 2-bed apartment' })
  })

  it('after hours the away message goes out instead', () => {
    const s = run([{ type: 'hours', hours: 'closed' }, { type: 'customer', text: 'Hello' }])
    expect(s.messages[1].text).toBe(WHATSAPP.away)
  })

  it('nothing replies on its own after the first automatic message: not a chatbot', () => {
    const s = run([
      { type: 'customer', text: 'Hi' },
      { type: 'customer', text: 'Is it available Saturday?' },
      { type: 'customer', text: 'Please book me for Saturday' },
    ])
    expect(s.messages.map((m) => m.from)).toEqual(['customer', 'auto', 'customer', 'customer'])
    expect(s.lead.status).toBe('New') // a customer cannot book
  })

  it('staff cannot send before the customer writes', () => {
    expect(run([{ type: 'staff', text: 'Hello' }]).messages).toEqual([])
  })

  it('a staff reply assigns the lead; booking is a separate staff step', () => {
    const s = run([{ type: 'customer', text: 'Hi' }, { type: 'staff', text: 'Thanks!' }])
    expect(s.lead.status).toBe('Assigned')
    const booked = reducer(s, { type: 'book' })
    expect(booked.lead.status).toBe('Booked')
    expect(booked.labels).toContain('Booked')
  })
})

describe('WhatsApp demo page', () => {
  it('shows the not-a-chatbot message, sample banner, 8 saved replies and the QR code', async () => {
    render(<WhatsAppDemo />)
    expect(screen.getByRole('note')).toHaveTextContent('Sample demo. Nothing is sent to WhatsApp. Sample data.')
    expect(screen.getByText('Staff reply and follow up. This is not a WhatsApp chatbot.')).toBeInTheDocument()
    const staff = screen.getByRole('region', { name: 'Staff view · Sample Agent' })
    expect(within(staff).getByRole('group', { name: 'Saved replies' }).querySelectorAll('button')).toHaveLength(8)
    expect(screen.getByRole('textbox', { name: 'Sample link' })).toHaveValue('https://wa.me/15550100200?text=Hi%2C%20I%E2%80%99m%20interested%20in%20a%20listing')
    expect(await screen.findByRole('img', { name: 'QR code for the sample click-to-chat link' })).toHaveAttribute('src', expect.stringMatching(/^data:image\/svg\+xml/))
  })

  it('the Book button is only in the staff view and only staff can book', async () => {
    const user = userEvent.setup()
    render(<WhatsAppDemo />)
    const phone = screen.getByRole('region', { name: 'Customer’s phone' })
    const staff = screen.getByRole('region', { name: 'Staff view · Sample Agent' })

    // Before any chat there is nothing to book.
    expect(screen.queryByRole('button', { name: /^Book:/ })).toBeNull()

    await user.type(within(phone).getByRole('textbox', { name: 'Message as the customer' }), 'Please book me for Saturday{Enter}')
    expect(within(phone).queryByRole('button', { name: /^Book:/ })).toBeNull()
    const lead = within(staff).getByRole('listitem', { name: 'Lead L-2051, New' })
    expect(lead).toBeInTheDocument() // the customer asking to book does not book

    await user.click(within(lead).getByRole('button', { name: 'Book: mark L-2051 as booked' }))
    expect(within(staff).getByRole('listitem', { name: 'Lead L-2051, Booked' })).toBeInTheDocument()
    // The confirmation reply is ready for staff to check and send.
    expect(within(staff).getByRole('textbox', { name: 'Reply (edit before sending)' })).toHaveValue(WHATSAPP.savedReplies[4].text)
    expect(within(phone).queryByText(/marked the viewing as booked/)).toBeNull()
  })

  it('staff pick a saved reply, edit it and send it to the customer’s phone', async () => {
    const user = userEvent.setup()
    render(<WhatsAppDemo />)
    const phone = screen.getByRole('region', { name: 'Customer’s phone' })
    const staff = screen.getByRole('region', { name: 'Staff view · Sample Agent' })
    expect(within(staff).getByRole('button', { name: 'Send as staff' })).toBeDisabled()

    await user.click(within(phone).getByRole('button', { name: 'I want to see a 2-bed apartment' }))
    const viewing = within(staff).getByRole('button', { name: '/viewing Viewing request' })
    await user.click(viewing)
    expect(viewing).toHaveAttribute('aria-pressed', 'true')
    const box = within(staff).getByRole('textbox', { name: 'Reply (edit before sending)' })
    await user.type(box, ' Thanks, Sam!')
    await user.click(within(staff).getByRole('button', { name: 'Send as staff' }))

    const log = within(phone).getByRole('log')
    await waitFor(() => expect(log).toHaveTextContent('Sample Realty staff: Happy to help arrange a viewing.'))
    expect(log).toHaveTextContent('Thanks, Sam!')
    expect(within(staff).getByRole('listitem', { name: 'Lead L-2051, Assigned' })).toBeInTheDocument()
  })

  it('labels can be switched on and off by staff', async () => {
    const user = userEvent.setup()
    render(<WhatsAppDemo />)
    const buyer = screen.getByRole('button', { name: 'Buyer' })
    expect(buyer).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'I want to see a 2-bed apartment' }))
    await user.click(buyer)
    expect(buyer).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /New lead/ })).toHaveAttribute('aria-pressed', 'true')
  })
})
