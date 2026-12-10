// What the live Deskavo assistant (on Deskavo's own public pages) knows. Prices and limits are read
// from PLANS, so they never drift from the pricing page. The rest repeats the site's own wording
// (landing, solutions and pricing pages): keep it in step when that wording changes, and never add
// the private founding-client offer, discounts or anything the site does not say.
import { PLANS, formatCad, setupText } from './plans.js'
import { SITE_ASSISTANT } from './demo.js'

/** What each plan does, and what happens at its monthly limit. Keyed by plan code. */
const PLAN_FACTS = {
  reply_studio: { does: 'Paste any customer message and get a ready reply in your brand’s tone. You check every reply before it goes.', atLimit: 'Drafting pauses until the next monthly cycle.' },
  content_studio: { does: 'Monthly text post drafts and short-video scripts written for your business, ready for you to edit and publish.', atLimit: 'Drafting pauses until the next monthly cycle.' },
  whatsapp_lead_desk_care: { does: 'Sets up your own WhatsApp Business app: greeting and away messages, 8 saved replies, chat labels, a lead tracker and a click-to-chat link with QR code. It is not a chatbot: staff read and answer every chat, and there is no WhatsApp API connection. You keep your account, phone and codes.', atLimit: 'Further updates wait until the next monthly cycle.' },
  review_reply_desk: { does: 'Draft replies for new reviews, plus a monthly summary of what customers mention most. Your team posts every reply.', atLimit: 'Drafting pauses until the next monthly cycle.' },
  booking_assist: { does: 'A booking page with up to 3 service types. Customers pick a service and a preferred time; the request lands in your calendar and your staff confirm it based on availability.', atLimit: 'Requests still reach your team; the assistant pauses until the next cycle.' },
  website_lead_desk: { does: 'A chat on your website that answers only from your approved FAQs, labels every reply as AI, captures the visitor’s details as a lead with a status, next action and due time, and shows a contact form when it can’t help. Price, availability and unknown questions go to your team. After 10 AI replies in one chat, the contact form takes over.', atLimit: 'Visitors see a contact form instead of AI replies.' },
  ai_receptionist: { does: 'Answers inbound calls on one business number, says it is an AI at the start of every call, answers from your approved FAQs, takes the caller’s name, callback number and reason, and sends a callback summary to your inbox. It never books appointments, transfers calls live, quotes prices, gives advice or promises availability.', atLimit: 'Calls go to voicemail and the callback inbox.' },
  phone_web_lead_desk: { does: 'The AI Receptionist and the Website Lead Desk together: phone and website inquiries land in one list, each with an owner and a due time, so your team can track every follow-up.', atLimit: 'Calls go to voicemail; website visitors see a contact form.' },
}

const GENERAL = [
  'Deskavo sells AI front-desk subscriptions for service businesses such as realtors, dental clinics, trades and other businesses that take calls, chats and messages.',
  'It captures website, phone and WhatsApp inquiries in one place, then the business’s team follows up and confirms. Every inquiry becomes a lead with an owner and a due time.',
  'Customers’ assistants answer only from wording the business approves. Prices, advice and anything new go to the business’s team.',
  'Your team stays in control: staff confirm appointments, callbacks and follow-ups.',
  'Each business’s records are kept apart and checked on every request. No personal data goes in links or logs.',
  'One dashboard shows leads, calls, chats and usage for each business a customer runs.',
  'Each plan has a monthly allowance. Deskavo alerts the customer at 80%. Nothing is charged automatically, and unused allowance does not roll over.',
  'Prices are in Canadian dollars (CAD), before tax. There is no online checkout: plans start after a demo.',
  'Getting started: request a free 30-minute demo (no pitch deck, no pressure). Then Deskavo sets up the channels, approved answers and routing with the customer, and trains the team.',
  'The Solutions pages have working demos with sample data: the AI Receptionist, the website chat and the WhatsApp desk.',
  'How a request flows: it comes in by phone, website chat or WhatsApp; the AI answers from approved answers and records a lead; the lead is routed to an owner with a due time; staff approve any booking; the visit goes in the calendar and confirmation and review replies are drafted for the team to send.',
]

/** The knowledge block for the assistant's instructions: stable text, so it can be cached. */
export function siteKnowledgeText() {
  const plans = PLANS.map((p) => {
    const f = PLAN_FACTS[p.code] ?? {}
    return `- ${p.name}: ${formatCad(p.monthlyCents)}/month, ${setupText(p)}. Included: ${p.limitsText}. ${f.does ?? ''} At the monthly limit: ${f.atLimit ?? 'the team is told.'}`
  })
  const faqs = SITE_ASSISTANT.faqs.map((f) => `- Q: ${f.question} A: ${f.answer}`)
  return [`About Deskavo:\n${GENERAL.map((g) => `- ${g}`).join('\n')}`, `Plans (prices in CAD, before tax):\n${plans.join('\n')}`, `Approved answers:\n${faqs.join('\n')}`].join('\n\n')
}
