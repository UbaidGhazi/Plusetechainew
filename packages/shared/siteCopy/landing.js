// Moved here from apps/web/src/features/landing/content.js so the website and Deskavo's website agent
// (packages/shared/siteKnowledge.js) read the same wording. The website imports it through that file.
// Landing page wording in one place, so Pulse can review and change it without touching layout.
// Prices and limits do NOT live here: they come from packages/shared/plans.js (one versioned file).
// Status: draft wording, pending Pulse's approval (plan Section 0).

export const BRAND = 'Deskavo'

export const HERO = {
  eyebrow: 'AI assistants for service businesses',
  // Short and catchy (website review, 15 Dec 2026).
  headline: 'Never miss a customer again.',
  offer: 'Capture customer calls, website chats and WhatsApp inquiries in one organized inbox.',
  // One factual reassurance under the buttons (website review, 17 Dec 2026).
  reassure: 'Answers from your approved information. Your team stays in control.',
  primary: 'Request a demo',
  secondary: 'Explore plans',
  sampleCall: 'Hear our AI Receptionist (sample call)',
  sampleCallHref: '/demos',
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
  headline: 'Eight intelligent assistants. One connected business platform.',
  sub: 'Simplify customer communication, capture leads, create content and automate routine tasks while keeping your team in control.',
}

/**
 * lead + text: the approved wording from the management review (09 Dec 2026), word for word.
 * short: one line for the assistants window on the home page (website review, 16 Dec 2026).
 */
// Live assistants first (website review, 17 Dec 2026), then the four coming soon.
export const AGENTS = [
  { code: 'website_lead_desk', short: 'Answers visitors from your approved information and captures their inquiry.', lead: 'Turn website visitors into qualified leads.', text: 'Engage visitors with an intelligent website assistant that answers common questions using your approved business information, captures customer inquiries and escalates complex requests to your team.' },
  { code: 'ai_receptionist', short: 'Answers routine calls, takes callback details and sends your team a summary.', lead: 'Your intelligent business receptionist.', text: 'Reduce missed calls with an AI-powered receptionist that answers routine customer inquiries, captures callback details and delivers organized call summaries to your team, including outside normal business hours.' },
  { code: 'phone_web_lead_desk', short: 'Calls and website chats in one inbox, with owners and follow-up deadlines.', lead: 'Every customer inquiry. One connected inbox.', text: 'Bring telephone calls and website conversations into a centralized lead management dashboard. Assign inquiries to team members, monitor follow-up deadlines and track customer opportunities from initial contact to resolution.' },
  { code: 'whatsapp_lead_desk_care', short: 'Greetings, saved replies, away messages and organized leads for your WhatsApp.', lead: 'Turn WhatsApp conversations into business opportunities.', text: 'Keep your business communication organized with professional greetings, saved replies, away messages and structured lead management. Help your team identify customer inquiries and follow up effectively.' },
  { code: 'reply_studio', short: 'Personalized replies to customer inquiries in seconds. You approve each one.', lead: 'Professional replies. Your brand’s voice.', text: 'Generate personalized, professional responses to customer inquiries in seconds. Review, edit and approve each response before sending.' },
  { code: 'content_studio', short: 'Post drafts and short video scripts in your brand’s voice, ready for your review.', lead: 'Create consistent content. Grow your brand.', text: 'Generate social media post drafts and short-form video scripts tailored to your business, audience and brand identity. Review and customize your content before publishing.' },
  { code: 'review_reply_desk', short: 'Personalized review replies and a monthly summary of what customers say.', lead: 'Respond professionally. Build customer trust.', text: 'Generate personalized responses to customer reviews and identify recurring feedback trends through monthly summaries. Review and approve responses before publishing.' },
  { code: 'booking_assist', short: 'Customers request a time on your booking page. Your team confirms it.', lead: 'Simplify appointment scheduling. Stay in control.', text: 'Allow customers to select services and request their preferred appointment times through a dedicated booking page. Your team receives organized booking requests and confirms appointments based on availability.' },
]

/**
 * Under each assistant's allowance: whether it is live (from `comingSoon` in plans.js) and where to
 * go next. A live plan can be chosen straight away; a coming-soon plan offers a demo instead.
 */
export const AGENT_ACTIONS = {
  live: 'Available now',
  soon: 'Coming soon',
  choose: 'Choose this plan',
  demo: 'Request a demo',
  view: 'View plan',
}

/**
 * Labels for pictures that show made-up businesses, people and figures (website review: label
 * simulated dashboard figures and sample companies as illustrative).
 */
export const SAMPLE = {
  badge: 'Sample data',
  note: 'Sample data: the businesses, people and figures shown are illustrative.',
}

/** The business dashboard section after the agents. */
export const BUSINESSES_INTRO = {
  tag: 'One dashboard',
  headline: 'Multiple businesses. One powerful dashboard.',
  // Two sentences (website review, 17 Dec 2026).
  sub: 'See customer inquiries and follow-ups across your businesses in one workspace. Each business’s information stays separate.',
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
  { icon: 'people', lead: 'Your team stays in control.', text: 'Booking requests, callbacks and follow-ups go to your staff, who confirm them based on availability.' },
  { icon: 'inbox', lead: 'Every channel, one inbox.', text: 'Calls, website chats and WhatsApp land in one list, each with an owner and a due time.' },
  { icon: 'meter', lead: 'No surprise bills.', text: 'A clear monthly allowance, an alert at 80%, and nothing charged automatically.' },
]

/**
 * The large quote after Why Deskavo. It is Deskavo's own promise, not a customer testimonial:
 * add real customer quotes only with their written permission.
 */
export const PROMISE = {
  // At most 20 words. `fade` is shown in grey at the end.
  text: 'Calls, chats and messages captured and organized, so your team spends the day with customers, not',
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
  sub: 'Inquiries captured, organized and followed up by your team.',
  stats: [
    { value: '4', label: 'assistants available now, 4 more coming soon' },
    { value: '1 inbox', label: 'for phone, website and WhatsApp' },
    { value: '80%', label: 'usage alert, well before any limit' },
    { value: '1 dashboard', label: 'for every business you run' },
  ],
}

/** The /pricing page. Prices, setup and allowances still come from packages/shared/plans.js. */
/** /pricing: the two groups of plan cards. */
export const PRICING_GROUPS = {
  live: { title: 'Available now', text: 'Choose a plan and we set it up with you.' },
  soon: { title: 'Coming soon', text: 'Not available to buy yet. Request a demo to see one early.' },
}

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
  review_reply_desk: { group: 'Messages', pitch: 'Professional draft replies to customer reviews.', tag: ['Monthly summary', 'amber'], points: ['Review response drafts', 'Monthly customer feedback summary', 'You approve before publishing'] },
  booking_assist: { group: 'Bookings', pitch: 'Organized booking requests for your team.', tag: ['Calendar included', 'purple'], points: ['Booking page, 3 appointment types', 'Requests land in your calendar', 'Your team confirms each appointment'] },
  website_lead_desk: { group: 'Website', pitch: 'Website chat that answers from your FAQs.', tag: ['Approved answers only', 'blue'], points: ['Answers from approved FAQs', 'Leads with an owner and due time', 'Contact form when unsure'] },
  ai_receptionist: { group: 'Phone', pitch: 'Answers routine calls and captures callback details.', tag: ['Callback summaries', 'purple'], points: ['One phone number', 'A summary of each call', 'Voicemail at the limit'] },
  phone_web_lead_desk: { group: 'Phone', pitch: 'Phone and website leads in one list.', tag: ['Phone + website', 'dark'], featured: true, points: ['One number and one site', 'Owners and due times', 'Follow-up deadlines tracked'] },
}

/** Words for the monthly allowances in plans.js: [one, many]. */
export const ALLOWANCE_LABELS = {
  replyDrafts: ['reply draft', 'reply drafts'],
  textDrafts: ['social media post draft', 'social media post drafts'],
  videoScripts: ['short-form video script', 'short-form video scripts'],
  savedReplyUpdates: ['saved-reply update', 'saved-reply updates'],
  greetingRefreshes: ['greeting or away-message update', 'greeting or away-message updates'],
  locations: ['business location', 'business locations'],
  reviewDrafts: ['review response draft', 'review response drafts'],
  bookingRequests: ['booking request', 'booking requests'],
  sites: ['website', 'websites'],
  faqs: ['FAQ', 'FAQs'],
  chatSessions: ['chat session', 'chat sessions'],
  numbers: ['telephone number', 'telephone numbers'],
  voiceMinutes: ['call minute', 'call minutes'],
}

/** The comparison table under the pricing cards. Allowance rows come from plans.js. */
export const COMPARE = {
  title: 'Compare every plan',
  text: 'Prices, monthly allowances and what each plan does, side by side.',
  // What each plan does: which packages include it.
  features: [
    ['Drafts replies to messages', ['reply_studio']],
    ['Social media post drafts and video scripts', ['content_studio']],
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
// `short` is the line on each card; `text` is the full step, used by the assistant's knowledge.
export const HOW = {
  tag: 'How it works',
  headline: 'Agents that work as one team.',
  sub: 'Follow one request from the first message to the follow-up. Your team approves what matters.',
  steps: [
    { key: 'in', short: 'Calls, chats and WhatsApp messages, even after hours.', title: 'A request comes in', text: 'A customer calls, chats on your website or messages you on WhatsApp, even at 9:40 p.m.', agents: ['ai_receptionist', 'website_lead_desk', 'whatsapp_lead_desk_care'] },
    { key: 'answer', short: 'Answers from your approved replies and saves the lead.', title: 'AI answers and records it', text: 'The assistant answers common questions from your approved answers, and records the request as a lead.', agents: ['ai_receptionist', 'website_lead_desk'] },
    { key: 'route', short: 'One inbox. Every lead gets an owner and a due time.', title: 'Routed to your team', text: 'The lead lands in one inbox with an owner and a due time, so nothing slips.', agents: ['phone_web_lead_desk'] },
    { key: 'approve', short: 'Your staff check availability and confirm the visit.', title: 'Your staff confirm', text: 'The customer asks for a time. Your staff check availability and confirm the appointment.', agents: ['booking_assist'] },
    { key: 'schedule', short: 'Booked in your calendar, with follow-ups drafted for you.', title: 'Scheduled and followed up', text: 'The visit goes in your calendar. A confirmation and, later, a review reply are drafted for your team to send.', agents: ['booking_assist', 'reply_studio', 'review_reply_desk'] },
  ],
}

/** "Try the demos" (website review page order: interactive demos), after the eight assistants. */
export const DEMOS = {
  tag: 'Demos',
  headline: 'Try the assistants yourself.',
  sub: 'Working demos with sample businesses and sample data.',
  cta: 'Try the demo',
  sample: 'Every demo uses a sample business and sample data.',
  request: 'Want to see it with your own business? Request a demo.',
  items: {
    'ai-receptionist': 'Call a sample line, ask a question and leave a callback request. Watch it reach the right business’s inbox.',
    'website-lead-desk': 'Ask the chat on a sample website a question. It answers from approved FAQs and hands anything else to a person.',
    'whatsapp-lead-desk': 'Play the customer, then answer as staff with saved replies, labels and a booking.',
  },
}

/** "Industries" (website review page 8): who uses Deskavo and for what. Administrative work only. */
export const INDUSTRIES = {
  tag: 'Industries',
  headline: 'Built for service businesses.',
  sub: 'Wherever customers call, chat or message to ask, book or get a quote.',
  note: 'Deskavo handles inquiries and requests. It does not give medical, legal or financial advice.',
  // One request and what happens to it, per industry (website review, 17 Dec 2026). Only what the
  // product does: capture, answer from approved information, assign, staff confirm or call back.
  items: [
    { name: 'Real estate', use: 'Viewing request captured → assigned to an agent' },
    { name: 'Cleaning', use: 'Quote request captured → assigned for a callback' },
    { name: 'Automotive', use: 'Service call answered → appointment request for staff' },
    { name: 'Dental', use: 'Scheduling question captured → front desk confirms' },
    { name: 'Restaurants', use: 'Opening hours answered → reservation request saved' },
    { name: 'Plumbing and HVAC', use: 'Urgent call after hours → callback first thing' },
    { name: 'Travel', use: 'Trip inquiry captured → consultation request for staff' },
    { name: 'Professional services', use: 'New client inquiry → intake details for staff' },
    { name: 'Beauty and wellness', use: 'Booking request captured → staff confirms the time' },
    { name: 'Retail', use: 'Product question answered from your approved FAQs' },
  ],
}

/** Compact plan comparison on the landing page; plans are on /pricing. */
export const PLANS_INTRO = {
  tag: 'Plans',
  headline: 'Compare the plans.',
  sub: 'Monthly prices in Canadian dollars, before tax. Setup fees and allowances are on the pricing page.',
  cta: 'Compare every plan',
}

/**
 * "Trust, privacy and support" (website review: privacy, support, subscription and cancellation
 * information). Every point must be true of the product today (see docs/handoff: retention.md,
 * services.md). Not stated until decided: retention periods, where data is hosted, cancellation terms.
 */
export const TRUST = {
  tag: 'Trust and support',
  // The /trust page (redesigned 20 Dec 2026: big statements, a does/never table, tiles, numbers,
  // then every point in detail). Only what Deskavo already does; no certifications claimed.
  hero: 'Your customers. Your data. That’s Deskavo.',
  compare: {
    title: 'An assistant that knows what it shouldn’t keep.',
    yes: 'Deskavo does',
    no: 'Deskavo never',
    rows: [
      ['Keeps each business’s customers apart', 'yes'],
      ['Says it is an AI on every call and chat', 'yes'],
      ['Stores call recordings, transcripts or chat text', 'no'],
      ['Puts personal details in links or logs', 'no'],
      ['Charges you automatically at your limit', 'no'],
    ],
  },
  tiles: {
    title: 'People first. Then the AI.',
    items: [
      ['Setup is done with you,', 'your channels, approved answers and routing, with a walkthrough for your team.'],
      ['Your team decides.', 'Prices, advice and bookings go to a person as a lead; the assistant never promises them.'],
    ],
  },
  numbers: {
    title: 'Clear bills. No surprises.',
    items: [
      ['C$', 'Monthly prices in Canadian dollars, before tax.'],
      ['80%', 'We let you know before you reach your allowance.'],
      ['0', 'Automatic charges. Each plan says what happens at its limit.'],
      ['1:1', 'You request a plan; we confirm it with you before it starts.'],
    ],
  },
  details: 'Everything, in detail.',
  cta: { title: 'Clear from day one.', sub: 'Ask us anything before you start.', primary: 'Request a demo', secondary: 'See plans and limits' },
  headline: 'Clear about your data, your plan and your support.',
  sub: 'What Deskavo keeps, how each business stays separate, and what to expect from your subscription.',
  groups: [
    {
      id: 'your-data',
      title: 'Privacy and your data',
      points: [
        'Each business’s records are kept apart and checked on every request, so one business never sees another’s customers.',
        'We keep what your team needs to follow up: the customer’s name, contact details and request.',
        'We do not store call recordings, call transcripts, chat message text or WhatsApp messages.',
        'No personal data goes in links or logs. Deskavo’s own staff sign in with a 6-digit code as well as a password.',
        'The AI says it is an AI at the start of every call, and website chat replies are labelled as AI.',
      ],
    },
    {
      id: 'support',
      title: 'Support',
      points: [
        'Setup is done with you: your channels, approved answers and routing, and a walkthrough for your team.',
        'Customers reach support from the Support link at the foot of their dashboard.',
        'Before you subscribe, ask us anything through the demo request form.',
        'If something went wrong, send us a complaint. You get a reference number, and a person replies.',
      ],
      link: { href: '/complaint', label: 'Make a complaint' },
    },
    {
      id: 'billing',
      title: 'Plans and billing',
      points: [
        'Monthly prices in Canadian dollars, before tax, plus a one-time setup fee where the plan has one.',
        'Each plan has a monthly allowance. We let you know at 80%, and unused allowance does not roll over.',
        'Nothing is charged automatically when you reach your allowance: each plan says what happens at its limit.',
        'You do not pay online. You request a plan, and we confirm the details with you before it starts.',
        'To change or cancel a plan, contact us. Cancellation terms are confirmed with you before your plan starts.',
      ],
      link: { href: '/pricing', label: 'See plans and limits' },
    },
  ],
}

/** Questions and answers before the final call to action. `{live}` is filled with the plans available now. */
export const FAQ = {
  tag: 'FAQ',
  headline: 'Frequently asked questions',
  sub: 'Short answers about plans, setup and your data.',
  help: 'Still need help? Chat with us.',
  // Topics in the order they are shown; each question names its topic. The questions keep their
  // order (the assistant's knowledge numbers them faq:site:1 to 10).
  groups: [
    { id: 'start', label: 'Getting started' },
    { id: 'assistant', label: 'How the assistant works' },
    { id: 'billing', label: 'Plans and billing' },
    { id: 'data', label: 'Your data' },
  ],
  items: [
    { group: 'start', q: 'Which plans can I start today?', a: 'Available now: {live}. The other assistants are coming soon; you can request a demo of any of them.' },
    { group: 'assistant', q: 'Will customers know they are talking to an AI?', a: 'Yes. The AI Receptionist says it is an AI at the start of every call, and website chat replies are labelled as AI.' },
    { group: 'assistant', q: 'What does the AI answer, and what goes to my team?', a: 'It answers only from the information you approve. Prices, advice, availability and anything new go to your team as a lead with an owner and a due time.' },
    { group: 'assistant', q: 'Does it book appointments by itself?', a: 'No. Booking requests go to your team, who confirm each appointment based on availability.' },
    { group: 'billing', q: 'What happens when I reach my monthly allowance?', a: 'We let you know at 80%. At the limit, each plan says what happens: for example, calls go to voicemail and your callback inbox, or website visitors see a contact form. Nothing is charged automatically.' },
    { group: 'start', q: 'Can I manage more than one business?', a: 'Yes. One dashboard shows the leads, calls, chats and usage of each business you run, and each business’s records are kept separate.' },
    { group: 'data', q: 'Do you record calls or keep chat messages?', a: 'No. We keep the details your team needs to follow up (name, contact details and request), not call recordings, transcripts or chat message text.' },
    { group: 'start', q: 'How do I get started?', a: 'Choose a plan or request a free 30-minute demo. We set up your channels, approved answers and routing with you, then walk your team through it.' },
    { group: 'billing', q: 'Is there a setup fee?', a: 'Some plans have a one-time setup fee. Each plan’s monthly price and setup fee are on the pricing page, in Canadian dollars before tax.' },
    { group: 'billing', q: 'How do I change or cancel my plan?', a: 'Contact us. Cancellation terms are confirmed with you before your plan starts.' },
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

/** /complaint: for Deskavo's own customers. */
export const COMPLAINT_COPY = {
  ...FORM_COPY,
  title: 'Make a complaint',
  text: 'Tell us what happened. Leave an email or phone number so we can reply.',
  consent: 'I agree that Deskavo may contact me about this complaint.',
  submit: 'Send complaint',
  successTitle: 'We have your complaint',
  successText: 'A person on our team will contact you. Keep this reference:',
  another: 'Send another complaint',
  networkError: 'We could not send your complaint. Your details are still here. Please try again.',
}

export const COMPLAINT_PAGE = {
  tag: 'Complaints',
  title: 'Tell us what went wrong.',
  steps: [
    { title: 'Send the form', text: 'Say what happened in your own words.' },
    { title: 'Get a reference number', text: 'You see it as soon as your complaint is sent.' },
    { title: 'We contact you', text: 'A person on our team reads your complaint and replies to you.' },
  ],
}

export const FOOTER = {
  privacy:
    'We use the details you send only to reply to your request. We collect your name, contact details and request, and nothing else.',
  contact: 'To contact us, use the demo request form.',
  big: ['Show me', 'what it', 'can do'],
}

/** Dark call to action above the footer; the round arrow opens the demo request form. */
/** /demo: the demo request page around the form. */
export const DEMO_PAGE = {
  tag: 'Request a demo',
  title: 'See Deskavo with your own calls and leads.',
  steps: [
    { title: 'Send the form', text: 'Tell us about your business and which channels you want covered.' },
    { title: 'We contact you', text: 'A member of the Deskavo team gets in touch to understand what you need.' },
    { title: 'A free 30-minute demo', text: 'We show how Deskavo answers your calls, chats and forms, and keeps leads organized.' },
  ],
}

export const DEMO_CTA = {
  lead: 'See every lead',
  soft: 'you are missing',
  text: 'No pitch deck and no pressure. A free 30-minute demo of how Deskavo answers your calls, chats and forms, and keeps your leads organized for follow-up.',
  open: 'Request a demo',
}
