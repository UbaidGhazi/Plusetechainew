// Sample (synthetic) data for the public demos, shared so the browser's scripted answers and the
// API's model prompt use the same approved FAQs. Answers never give prices, availability or advice.
import { z } from 'zod'

/** Most AI replies in one demo chat session; the next message gets the contact form instead. */
export const DEMO_REPLY_LIMIT = 10
/** Longest visitor message the demo accepts. */
export const DEMO_MESSAGE_MAX = 500

/** The two businesses in the receptionist demo. Each answers only from its own FAQs. */
export const DEMO_BUSINESSES = Object.freeze([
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

export const demoBusinessById = (id) => DEMO_BUSINESSES.find((b) => b.id === id) ?? null

const demoMessage = { sessionId: z.uuid(), message: z.string().trim().min(1).max(DEMO_MESSAGE_MAX) }
/** One message to POST /api/demo/chat: the website chat, or a call to one receptionist business. */
export const demoChatRequestSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('website'), ...demoMessage }),
  z.object({ mode: z.literal('receptionist'), businessId: z.enum(DEMO_BUSINESSES.map((b) => b.id)), ...demoMessage }),
])

/** The website chat demo: a sample client site with 25 approved FAQs. */
export const DEMO_SITE = Object.freeze({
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
