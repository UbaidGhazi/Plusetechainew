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

/** The two businesses in the receptionist demo. Each answers only from its own FAQs. */
export const BUSINESSES = Object.freeze([
  {
    id: 'realty',
    name: 'Sample Realty',
    key: '1',
    hours: 'Monday to Friday, 9 am to 5 pm',
    faqs: [
      { question: 'What are your office hours?', answer: 'Sample Realty is open Monday to Friday, 9 am to 5 pm.' },
      { question: 'Where is your office located?', answer: 'The office is at 100 Sample Street, Suite 2.' },
      { question: 'Do you help buyers and sellers?', answer: 'Yes. Agents help people buying, selling and renting homes.' },
      { question: 'Can I arrange a viewing of a listing?', answer: 'An agent arranges viewings. I can take your details so an agent calls you back to set a time.' },
      { question: 'Which areas do you cover?', answer: 'Agents cover the city centre and the surrounding suburbs.' },
    ],
  },
  {
    id: 'auto',
    name: 'Sample Auto Shop',
    key: '2',
    hours: 'Monday to Saturday, 8 am to 6 pm',
    faqs: [
      { question: 'What are your opening hours?', answer: 'Sample Auto Shop is open Monday to Saturday, 8 am to 6 pm.' },
      { question: 'Where is the shop located?', answer: 'The shop is at 200 Example Road, next to the car wash.' },
      { question: 'What services do you offer?', answer: 'Oil changes, brakes, tires, batteries and general repairs.' },
      { question: 'Do you service electric or hybrid cars?', answer: 'Yes, the shop services hybrid and electric cars as well as gas cars.' },
      { question: 'Can I drop off my car after hours?', answer: 'Yes. There is a key drop box by the front door for after-hours drop-off.' },
    ],
  },
])

export const businessById = (id) => BUSINESSES.find((b) => b.id === id) ?? null

/** The website chat demo: a sample client site with 25 approved FAQs. */
export const SITE = Object.freeze({
  name: 'Sample Realty',
  tagline: 'Homes in the city and suburbs',
  faqs: [
    { question: 'What are your office hours?', answer: 'The office is open Monday to Friday, 9 am to 5 pm.' },
    { question: 'Are you open on weekends?', answer: 'The office is closed on weekends. Leave your details and an agent will reply on Monday.' },
    { question: 'Where is your office located?', answer: 'The office is at 100 Sample Street, Suite 2.' },
    { question: 'Is there parking at the office?', answer: 'Yes, there is free visitor parking behind the building.' },
    { question: 'Which areas do you cover?', answer: 'Agents cover the city centre and the surrounding suburbs.' },
    { question: 'Do you help people buying a home?', answer: 'Yes. An agent can help you search, arrange viewings and make an offer.' },
    { question: 'Do you help people selling a home?', answer: 'Yes. An agent can visit your home, explain the selling steps and list it.' },
    { question: 'Do you handle rentals?', answer: 'Yes, agents help with long-term rentals for tenants and landlords.' },
    { question: 'Can I arrange a viewing of a listing?', answer: 'Yes. Leave the listing and a few times that suit you, and an agent will confirm with you.' },
    { question: 'Do you offer virtual tours?', answer: 'Many listings have a video tour. An agent can send you the link.' },
    { question: 'What documents do I need to buy a home?', answer: 'Usually photo ID and proof of funds or a pre-approval letter. An agent will go through the list with you.' },
    { question: 'What documents do I need to sell a home?', answer: 'Usually photo ID and the property deed or title. An agent will go through the list with you.' },
    { question: 'How long does selling usually take?', answer: 'It varies with the home and the market. An agent can talk you through the usual steps.' },
    { question: 'Do you work with first-time buyers?', answer: 'Yes. Agents often help first-time buyers and explain each step.' },
    { question: 'Can I get alerts for new listings?', answer: 'Yes. Leave your email and the areas you like, and an agent will set up alerts.' },
    { question: 'Do you speak other languages?', answer: 'Agents speak English and French. Ask if you need another language.' },
    { question: 'How do I contact an agent?', answer: 'Leave your name and number here, and an agent will call you back.' },
    { question: 'Can I meet an agent in person?', answer: 'Yes. Meetings are at the office or at the property, arranged by an agent.' },
    { question: 'Do you list commercial property?', answer: 'No, Sample Realty works with homes only.' },
    { question: 'Do you help with new construction homes?', answer: 'Yes, agents can help you visit new-build homes and understand the steps.' },
    { question: 'Do you accept pets in rentals?', answer: 'It depends on each landlord. An agent can check a listing for you.' },
    { question: 'How do I make an offer on a home?', answer: 'An agent prepares the offer with you and sends it to the seller’s agent.' },
    { question: 'Do you have a list of home inspectors?', answer: 'An agent can share a list of local inspectors for you to choose from.' },
    { question: 'Do you have an online listing page?', answer: 'Yes, all current listings are on the Listings page of this site.' },
    { question: 'How do I unsubscribe from your emails?', answer: 'Use the unsubscribe link at the bottom of any email, or ask an agent here.' },
  ],
})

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
