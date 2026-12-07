// Sample data for the three demo pages. Everything here is made up (synthetic): businesses,
// people, numbers and addresses. Nothing is sent anywhere. FAQ answers never give prices,
// availability or advice; those questions go to a person.

export const BANNERS = {
  call: 'Sample demo. Not a real call. Sample data.',
  chat: 'Sample demo. Not a real chat. Sample data.',
  whatsapp: 'Sample demo. Nothing is sent to WhatsApp. Sample data.',
}

/** Demo usage allowance for a sample business (the real AI Receptionist plan is in plans.js). */
export const DEMO_ALLOWANCE = Object.freeze({ label: 'Sample business allowance', unit: 'minutes', limit: 100, startUsed: 62 })

// The sample businesses and the website's 25 FAQs live in @pulse/shared (demo.js), so the API's
// model prompt uses the same approved answers.
export { DEMO_BUSINESSES as BUSINESSES, DEMO_SITE as SITE, demoBusinessById as businessById } from '@pulse/shared'

/** WhatsApp demo: greeting and away messages, and the 8 saved replies (docs/whatsapp/messages.md). */
export const WHATSAPP = Object.freeze({
  business: 'Sample Realty',
  number: '+1 555 010 0200',
  hours: 'Mon–Fri, 9 am–5 pm',
  greeting: 'Hi, thanks for messaging Sample Realty! Tell us whether you’re buying, selling or asking about a listing, and an agent will reply during opening hours (Mon–Fri, 9 am–5 pm).',
  away: 'Thanks for your message. Our office is closed right now; an agent will reply on the next business day. If you’d like a viewing, send the listing and a few times that suit you, and an agent will confirm.',
  customerSamples: ['I want to see a 2-bed apartment', 'I’m thinking of selling my house', 'Is the house on Maple Street still listed?'],
  savedReplies: [
    { shortcut: '/buyer', title: 'Buyer intake', text: 'Thanks for getting in touch! To help an agent find the right homes for you, could you share: 1) the areas you’re looking in, 2) the type of home and bedrooms, 3) your timing, and 4) the best number and time to reach you?' },
    { shortcut: '/seller', title: 'Seller intake', text: 'Thanks for thinking of us! To prepare for a conversation with an agent, could you share: 1) the property address, 2) the type of home, 3) when you’re hoping to sell, and 4) the best number and time to reach you? An agent will follow up personally.' },
    { shortcut: '/listing', title: 'Listing inquiry', text: 'Thanks for asking about this listing. Please send the address or a link so we have the right one. An agent will reply with the details we can share and answer your questions.' },
    { shortcut: '/viewing', title: 'Viewing request', text: 'Happy to help arrange a viewing. Please send the listing and two or three days and times that suit you. An agent will check and confirm with you; the viewing is booked only once they confirm.' },
    { shortcut: '/confirm', title: 'Confirmation', text: 'You’re confirmed: Saturday at 11 am, 12 Maple Street. Sample Agent will meet you there. If anything changes, just reply here.' },
    { shortcut: '/reschedule', title: 'Reschedule', text: 'No problem, let’s find another time. Please send two or three days and times that work for you, and an agent will confirm the new time.' },
    { shortcut: '/followup', title: 'Follow-up', text: 'Hi Sam, following up on your message about the 2-bed apartment. Is there anything we can help with? Reply here whenever it suits you.' },
    { shortcut: '/handoff', title: 'Handoff', text: 'Thanks for your patience. I’m passing your request to Sample Agent, who looks after this. They’ll reply to you here.' },
  ],
  labels: ['New lead', 'Buyer', 'Seller', 'Viewing requested', 'Booked', 'Follow up'],
})

/** An older lead that missed its due time, shown in every lead tracker. */
export const OVERDUE_EXAMPLE = Object.freeze({
  id: 'L-1038',
  channel: 'Website chat',
  contact: 'Sample visitor · visitor@example.test',
  request: 'Asked about selling a townhouse',
  status: 'Overdue',
  next: 'Call back about a home visit',
  due: 'Yesterday, 4:00 p.m.',
})
