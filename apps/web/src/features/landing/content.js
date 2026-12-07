// Landing page wording in one place, so Pulse can review and change it without touching layout.
// Prices and limits do NOT live here: they come from packages/shared/plans.js (one versioned file).
// Status: draft wording, pending Pulse's approval (plan Section 0).

export const BRAND = 'Deskavo'

export const HERO = {
  eyebrow: 'AI subscriptions for service businesses',
  headline: 'Stop losing customers to missed calls and slow replies.',
  offer: 'Capture website, phone and WhatsApp inquiries in one place, then let your team follow up and confirm.',
  primary: 'Request a demo',
  secondary: 'View pricing',
  sampleCall: 'Hear a sample call',
  sampleCallHref: '/solutions/ai-receptionist/demo',
}

/**
 * The three products (Solutions). Wording only: prices and limits are read from
 * packages/shared/plans.js. `text` may use {allowance} placeholders filled from the plan.
 */
export const SOLUTION_COPY = {
  ai_receptionist: {
    menu: 'Answers calls and takes callback requests',
    text: 'One business, one number, {voiceMinutes} inbound AI minutes a month, approved FAQs and callback summaries.',
    note: 'No automatic booking or live transfers in this plan.',
  },
  website_lead_desk: {
    menu: 'FAQ chat and lead capture for your website',
    text: 'One website, {chatSessions} chat sessions a month, approved answers and lead capture, with a contact form as fallback.',
    note: 'Answers only from your approved FAQs.',
  },
  whatsapp_lead_desk_care: {
    menu: 'Saved replies and lead tracking for your staff',
    text: 'Greeting, away message, saved replies, lead tracking and a QR link. Staff reply and follow up.',
    note: 'This is not a WhatsApp chatbot.',
  },
}

export const OFFERS_INTRO = {
  tag: 'Solutions',
  title: 'Three ways to start.',
  sub: 'Pick the channel that loses you the most leads today.',
  learn: 'Learn more',
  demo: 'Try the demo',
  examplesTitle: 'What a lead looks like',
}

/** Two worked examples under the offer cards. Synthetic people and numbers only. */
export const EXAMPLES = [
  {
    key: 'realty',
    channel: 'Website chat',
    business: 'Sample Realty',
    when: 'Tuesday, 2:14 p.m.',
    message: 'Hi, is the 2-bed on Maple Street still available? Could I see it on Saturday?',
    lead: {
      contact: 'Sample buyer · buyer@example.test',
      request: 'Viewing request: 2-bed on Maple Street, Saturday',
      status: 'New',
      next: 'Agent confirms a viewing time',
      due: 'Today, 5:00 p.m.',
    },
  },
  {
    key: 'auto',
    channel: 'Phone, after hours',
    business: 'Sample Auto Shop',
    when: 'Monday, 9:40 p.m.',
    message: 'My car makes a grinding noise when I brake. Can someone call me back tomorrow?',
    lead: {
      contact: 'Sample caller · +1 555 0100',
      request: 'Callback request: grinding noise when braking',
      status: 'New',
      next: 'Call back when the shop opens',
      due: 'Tomorrow, 8:30 a.m.',
    },
  },
]

/** The agents section after the hero: one panel per package, in the plans order. */
export const AGENTS_INTRO = {
  tag: 'Agents',
  headline: 'Eight assistants. One calm front desk.',
  sub: 'They answer, draft and sort around the clock, and your team makes every final call.',
}

/** lead + text: at most 3 lines and about 20 words each, as Pulse asked. */
export const AGENTS = [
  { code: 'reply_studio', lead: 'Replies in your voice.', text: 'Paste any message and get a ready reply in your brand’s tone. You check it before it goes.' },
  { code: 'content_studio', lead: 'Posts planned, not rushed.', text: 'Monthly text drafts and short-video scripts written for your business, ready for you to edit.' },
  { code: 'whatsapp_lead_desk_care', lead: 'Your WhatsApp, kept tidy.', text: 'Saved replies, greetings and away messages stay current, and every chat is labelled as a lead.' },
  { code: 'review_reply_desk', lead: 'Every review answered.', text: 'Draft replies for new reviews, plus a monthly summary of what customers mention most.' },
  { code: 'booking_assist', lead: 'Requests in, staff confirm.', text: 'Visitors pick a service and a time they prefer. Your team confirms every booking; nothing books itself.' },
  { code: 'website_lead_desk', lead: 'Questions answered, leads captured.', text: 'A chat on your site answers from approved FAQs and hands anything else to your team.' },
  { code: 'ai_receptionist', lead: 'Every call picked up.', text: 'Answers common questions, takes callback details and sends staff a summary of each call.' },
  { code: 'phone_web_lead_desk', lead: 'Calls and chats, one inbox.', text: 'Phone and website inquiries land in one list, each with an owner and a due time.' },
]

/** The business dashboard section after the agents. */
export const BUSINESSES_INTRO = {
  tag: 'One dashboard',
  headline: 'Every business, one view.',
  sub: 'Leads, calls, chats and usage for each business you run, side by side and always current.',
  cta: 'Request a demo',
}

/**
 * "Why Deskavo", after the dashboard section. Each point is something the product really does
 * (see docs/handoff): keep it that way if the wording changes.
 */
export const WHY_INTRO = {
  tag: 'Why Deskavo',
  lead: 'The front desk with',
  headline: 'Full Context',
}

export const WHY_POINTS = [
  { icon: 'shield', lead: 'Your data stays yours.', text: 'Each business’s records are kept apart and checked on every request. No personal data in links or logs.' },
  { icon: 'check', lead: 'Only answers you approved.', text: 'The assistant replies from your approved FAQs. Prices, advice and anything new go to your team.' },
  { icon: 'people', lead: 'Your team makes the call.', text: 'Nothing books itself. Staff confirm every appointment, callback and follow-up.' },
  { icon: 'inbox', lead: 'Every channel, one inbox.', text: 'Calls, website chats and WhatsApp land in one list, each with an owner and a due time.' },
  { icon: 'meter', lead: 'No surprise bills.', text: 'A clear monthly allowance, an alert at 80%, and nothing charged automatically.' },
]

/**
 * The large quote after Why Deskavo. It is Deskavo's own promise, not a customer testimonial:
 * add real customer quotes only with their written permission.
 */
export const PROMISE = {
  // At most 20 words. `fade` is shown in grey at the end.
  text: 'Every call, chat and message answered, so your team spends the day with customers, not',
  fade: 'chasing leads.',
  by: 'Deskavo',
  for: 'For realtors, dental clinics, trades and other service businesses',
}

/**
 * "Built to grow": the rising curve section. The figures are what the product does, not usage
 * statistics; keep them true to plans.js and the handoff docs.
 */
export const GROWTH = {
  tag: 'Built to grow',
  headline: 'Grow without missing a lead.',
  sub: 'Every inquiry captured, followed up and confirmed by your team.',
  stats: [
    { value: '24/7', label: 'calls and chats answered' },
    { value: '1 inbox', label: 'for phone, website and WhatsApp' },
    { value: '80%', label: 'usage alert, well before any limit' },
    { value: '0', label: 'bookings made without your staff' },
  ],
}

/** The /pricing page. Prices, setup and allowances still come from packages/shared/plans.js. */
export const PRICING_INTRO = {
  tag: 'Pricing',
  title: 'Simple monthly plans.',
  sub: 'Pick what your front desk needs.',
  text: 'Monthly prices in Canadian dollars, before tax.',
}

/** Per package: group, one-line pitch, a tag (shown on the featured card), three included points. */
export const PRICING = {
  reply_studio: { group: 'Messages', pitch: 'Ready replies to any message, in your voice.', tag: ['No setup fee', 'green'], points: ['Paste a message, get a draft', 'Your brand’s tone', 'You approve every reply'] },
  content_studio: { group: 'Content', pitch: 'Monthly post drafts and short-video scripts.', tag: ['No setup fee', 'green'], points: ['Text drafts for your channels', '30-second video scripts', 'Edit before you publish'] },
  whatsapp_lead_desk_care: { group: 'Messages', pitch: 'Your WhatsApp replies, kept current.', tag: ['C$0 if ready', 'green'], points: ['Saved replies refreshed', 'Greeting and away messages', 'Chats labelled as leads'] },
  review_reply_desk: { group: 'Messages', pitch: 'Draft replies for every new review.', tag: ['Monthly summary', 'amber'], points: ['A draft for each review', 'What customers mention most', 'Your team posts every reply'] },
  booking_assist: { group: 'Bookings', pitch: 'Booking requests in, your staff confirm.', tag: ['Calendar included', 'purple'], points: ['Booking page, 3 service types', 'Requests land in your calendar', 'Nothing books itself'] },
  website_lead_desk: { group: 'Website', pitch: 'Website chat that answers from your FAQs.', tag: ['Approved answers only', 'blue'], points: ['Answers from approved FAQs', 'Leads with an owner and due time', 'Contact form when unsure'] },
  ai_receptionist: { group: 'Phone', pitch: 'Picks up calls and takes callback details.', tag: ['Callback summaries', 'purple'], points: ['One phone number', 'A summary of each call', 'Voicemail at the limit'] },
  phone_web_lead_desk: { group: 'Phone', pitch: 'Phone and website leads in one list.', tag: ['Phone + website', 'dark'], featured: true, points: ['One number and one site', 'Owners and due times', 'Staff confirm every booking'] },
}

/** Words for the monthly allowances in plans.js: [one, many]. */
export const ALLOWANCE_LABELS = {
  replyDrafts: ['reply draft', 'reply drafts'],
  textDrafts: ['text draft', 'text drafts'],
  videoScripts: ['short-video script', 'short-video scripts'],
  savedReplyUpdates: ['saved-reply update', 'saved-reply updates'],
  greetingRefreshes: ['greeting or away refresh', 'greeting or away refreshes'],
  locations: ['location', 'locations'],
  reviewDrafts: ['review draft', 'review drafts'],
  bookingRequests: ['booking request', 'booking requests'],
  sites: ['website', 'websites'],
  faqs: ['FAQ', 'FAQs'],
  chatSessions: ['chat', 'chats'],
  numbers: ['phone number', 'phone numbers'],
  voiceMinutes: ['call minute', 'call minutes'],
}

/** The comparison table under the pricing cards. Allowance rows come from plans.js. */
export const COMPARE = {
  title: 'Compare every plan',
  text: 'Prices, monthly allowances and what each plan does, side by side.',
  // What each plan does: which packages include it.
  features: [
    ['Drafts replies to messages', ['reply_studio']],
    ['Post drafts and video scripts', ['content_studio']],
    ['WhatsApp saved replies and greetings', ['whatsapp_lead_desk_care']],
    ['Draft replies to reviews', ['review_reply_desk']],
    ['Booking page and calendar', ['booking_assist']],
    ['Website chat from approved FAQs', ['website_lead_desk', 'phone_web_lead_desk']],
    ['Answers phone calls', ['ai_receptionist', 'phone_web_lead_desk']],
  ],
  every: 'Your team checks or confirms before anything is final',
}

export const PRICING_CTA = {
  title: 'Not sure which plan fits?',
  text: 'Tell us about your business and we will suggest one.',
  primary: 'Request a demo',
  secondary: 'See how it works',
}

export const LIMITS_INTRO = {
  title: 'Usage limits',
  text: 'Each package includes a monthly allowance. We let you know at 80%. Nothing is charged automatically, and unused allowance does not roll over.',
}

/** What happens when a package reaches its monthly allowance. */
export const AT_LIMIT = {
  reply_studio: 'Drafting pauses until your next monthly cycle.',
  content_studio: 'Drafting pauses until your next monthly cycle.',
  whatsapp_lead_desk_care: 'Further updates wait until your next monthly cycle.',
  review_reply_desk: 'Drafting pauses until your next monthly cycle.',
  booking_assist: 'Requests still reach your team; the assistant pauses until your next cycle.',
  website_lead_desk: 'Visitors see a contact form instead of AI replies.',
  ai_receptionist: 'Calls go to voicemail and your callback inbox.',
  phone_web_lead_desk: 'Calls go to voicemail; website visitors see a contact form.',
}

/**
 * "How it works": one request moving through the agents, step by step. `agents` are plan codes
 * (names come from plans.js). Keep it true to the product: the AI answers only from approved
 * answers, and staff approve every booking and send every message.
 */
export const HOW = {
  tag: 'How it works',
  headline: 'Agents that work as one team.',
  sub: 'Follow one request from the first message to the follow-up. Your team approves what matters.',
  pause: 'Pause the walkthrough',
  play: 'Play the walkthrough',
  steps: [
    { key: 'in', title: 'A request comes in', text: 'A customer calls, chats on your website or messages you on WhatsApp, even at 9:40 p.m.', agents: ['ai_receptionist', 'website_lead_desk', 'whatsapp_lead_desk_care'] },
    { key: 'answer', title: 'AI answers and records it', text: 'The assistant answers common questions from your approved answers, and records the request as a lead.', agents: ['ai_receptionist', 'website_lead_desk'] },
    { key: 'route', title: 'Routed to your team', text: 'The lead lands in one inbox with an owner and a due time, so nothing slips.', agents: ['phone_web_lead_desk'] },
    { key: 'approve', title: 'Your staff approve', text: 'The customer asks for a time. Your staff check it and approve it. Nothing books itself.', agents: ['booking_assist'] },
    { key: 'schedule', title: 'Scheduled and followed up', text: 'The visit goes in your calendar. A confirmation and, later, a review reply are drafted for your team to send.', agents: ['booking_assist', 'reply_studio', 'review_reply_desk'] },
  ],
}

export const FORM_COPY = {
  title: 'Request a demo',
  text: 'Tell us about your business and what you need. A member of the Deskavo team will contact you.',
  consent: 'I agree that Deskavo may contact me about this request.',
  submit: 'Send request',
  sending: 'Sending…',
  successTitle: 'Thanks, we have your request',
  successText: 'A member of the Deskavo team will contact you. Keep this reference if you need to follow up:',
  another: 'Send another request',
  networkError: 'We could not send your request. Your details are still here. Please try again.',
  retry: 'Try again',
}

export const FOOTER = {
  privacy:
    'We use the details you send only to reply to your request. We collect your name, contact details and request, and nothing else.',
  contact: 'To contact us, use the demo request form.',
  big: ['Show me', 'what it', 'can do'],
}

/** Dark call to action above the footer; the round arrow opens the demo request form. */
export const DEMO_CTA = {
  lead: 'See every lead',
  soft: 'you are missing',
  text: 'No pitch deck and no pressure. A free 30-minute demo of how Deskavo answers your calls, chats and forms, and keeps every lead followed up.',
  open: 'Open the demo request form',
}
