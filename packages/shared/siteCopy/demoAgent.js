// The free demo agent behind /demos (website chat, WhatsApp and the voice call), approved 21 Dec 2026.
// It runs in the visitor's browser with no AI: typos are corrected against a word list, the whole
// sentence is scored against every answer, and a small memory (business, how customers reach it,
// the plan suggested, a booking in progress) carries the conversation. Each answer has one id: the
// voice call plays the clip recorded for it (scripts/record-demo-voices.js), the chats show its text,
// some lines personalised in chat ("For your dental clinic"). Only what Deskavo really does; a line
// that isn't settled (number forwarding, what happens if no one picks up) is left out until confirmed.
// Questions outside Deskavo are politely declined. Bookings are a demo: nothing is booked or saved.
import { PLANS, formatCad, setupText } from '../plans.js'

// ── Words ──────────────────────────────────────────────────────────────────────────────────────────

const w = (...alts) => new RegExp(`\\b(${alts.join('|')})\\b`)

// Shorthand and common misspellings, replaced before anything else.
const SHORT = {
  u: 'you', ya: 'you', r: 'are', ur: 'your', urs: 'yours', wat: 'what', wht: 'what', whta: 'what', wut: 'what', abt: 'about', hw: 'how', hav: 'have', hv: 'have',
  pls: 'please', plz: 'please', thx: 'thanks', tnx: 'thanks', nite: 'night', tmrw: 'tomorrow', tmr: 'tomorrow', msg: 'message', ph: 'phone', fone: 'phone', appt: 'appointment',
  apt: 'appointment', biz: 'business', wats: 'whats', whatsap: 'whatsapp', watsapp: 'whatsapp', watsap: 'whatsapp', whatapp: 'whatsapp', whtsapp: 'whatsapp', wa: 'whatsapp',
  krta: 'karta', krti: 'karti', kia: 'kya', helo: 'hello', hellow: 'hello', bcz: 'because', coz: 'because', cuz: 'because', ppl: 'people', info: 'information', im: 'im',
}
// Correctly spelled words a typo is matched to. Only words the answers listen for, plus common words
// that look like them (date, safe), so a correct word is never "fixed" into another.
const VOCAB = new Set(`
about account address advice afford agency agent agents ai alert always annual answer answered answering answers anytime appointment appointments approve approved
assistant attorney auto automate automatic automation available availability bakery barber beauty benefit benefits best book booking bookings both budget business businesses
calendar call calls cancel cancellation catalog catalogue chatbot charge charges cheap clean cleaners cleaning client clients clinic code coding company compare confirm
confirmed consultation contact contract control cost costs customer customers dashboard data date dates deskavo demo dental dentist details developer different difference
doctor during email english estate evening example expensive explain facebook features fee fees financial follow forward free french friday garage google grow growth
handle hello help helps hidden holiday hours human information install instagram insurance integrate language languages lawyer lead leads legal limit limits location
manage mechanic medical meeting message messages minutes miss missed missing monday monthly morning night notification notifications notified number offer offers office
online outlook owner patient patients payment people person phone plan plans plumber plumbing practice price prices pricing privacy private products property questions
receptionist recommend record recorded recording records refund remember repair reply restaurant retail robot safe safety salon saturday schedule secure security
service services setup shop sign speak staff start store sunday support team teeth thanks thursday today tomorrow track transfer travel trial tuesday website wednesday
weekend weekends whatsapp work worth
`.trim().split(/\s+/))
// Words never corrected: greetings, Roman Urdu, and anything a name could be.
const KEEP = new Set(`salam salaam assalam walaikum alaikum hiii hiiii heyy heyyy haan nahi acha theek shukriya faida fayda kitne kitna karta mera meri hamara hai
date sale show shows tell sure some sell what want have does much more time take make like know need next name here there they them then this that with from your also
mostly only just very good nice case call give gave look looks send seen come comes when where which while will would could should shall about above after again
said says same such than thing things think those want ways well were what whom whose wish yours`.split(/\s+/))

function distance(a, b) {
  // Optimal string alignment: insert, delete, substitute or swap two neighbours (catlaog → catalog).
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[a.length][b.length]
}

function correctWord(word) {
  if (SHORT[word]) return SHORT[word]
  if (word.length < 4 || VOCAB.has(word) || KEEP.has(word) || /\d/.test(word)) return word
  const limit = word.length >= 7 ? 2 : 1
  let best = word
  let bestD = limit + 1
  for (const v of VOCAB) {
    if (v[0] !== word[0] || Math.abs(v.length - word.length) > limit) continue
    const dist = distance(word, v)
    if (dist < bestD) [best, bestD] = [v, dist]
  }
  return best
}

/** Lower case, accents and punctuation off, shorthand expanded, typos corrected. */
export function understand(text) {
  const plain = String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/whats app|whats ap/g, 'whatsapp')
    .replace(/web site/g, 'website')
    .replace(/[^a-z0-9@ ]+/g, ' ')
    .trim()
  return plain.split(/\s+/).filter(Boolean).map(correctWord).join(' ')
}

// ── What the agent can say ─────────────────────────────────────────────────────────────────────────

const ASK_CHANNEL = 'How do most of your customers reach you: by phone, your website or WhatsApp?'
const REQUEST = 'Tap Request a demo and we’ll set it up for your business.'

// One entry per business type: how to spot it, what to call it in chat, and how Deskavo helps.
const INDUSTRIES = [
  { key: 'clinic', re: w('dental', 'dentist', 'dentists', 'dentistry', 'orthodontist', 'clinic', 'clinics', 'doctor', 'doctors', 'dr', 'medical', 'physio', 'physiotherapy', 'chiropractor', 'optometrist', 'vet', 'veterinary', 'healthcare', 'health care'), label: (t) => (/dent|orthodont/.test(t) ? 'dental clinic' : 'clinic'), a: 'a clinic', body: 'I answer patients’ calls and messages day and night, answer common questions like your hours and services, and take appointment requests that your front desk confirms.', ask: 'How do most patients reach you: by phone, your website or WhatsApp?', book: 'For example, a cleaning or a consultation.' },
  { key: 'salon', re: w('salon', 'salons', 'saloon', 'spa', 'barber', 'barbers', 'barbershop', 'hair', 'hairdresser', 'nail', 'nails', 'beauty', 'lash', 'lashes', 'makeup', 'wellness', 'massage', 'esthetician'), label: () => 'salon', a: 'a salon', body: 'I answer booking questions day and night, check your calendar for a free slot, and your staff confirms the time. Every enquiry becomes a lead, so no client slips away.', ask: 'How do most clients reach you: by phone, your website or WhatsApp?', book: 'For example, a haircut or a colour.' },
  { key: 'realestate', re: w('real estate', 'realtor', 'realtors', 'realty', 'property', 'properties', 'brokerage', 'rentals', 'rental'), label: () => 'real estate business', a: 'real estate', body: 'I answer buyer and seller enquiries any time, capture viewing requests with their details, and assign each one to the right agent with a due time.', ask: 'How do most clients reach you: by phone, your website or WhatsApp?', book: 'For example, a viewing or a valuation.' },
  { key: 'auto', re: w('auto', 'auto shop', 'car', 'cars', 'garage', 'mechanic', 'mechanics', 'tire', 'tyre', 'tires', 'tyres', 'body shop', 'dealership', 'car wash', 'detailing'), label: () => 'auto shop', a: 'an auto shop', body: 'I answer service calls even when you’re under a car, note the vehicle and the problem, and send an appointment request to your staff.', ask: ASK_CHANNEL, book: 'For example, an oil change or a repair.' },
  { key: 'restaurant', re: w('restaurant', 'restaurants', 'cafe', 'coffee shop', 'diner', 'bakery', 'catering', 'takeout', 'pizzeria', 'food truck'), label: () => 'restaurant', a: 'a restaurant', body: 'I answer questions like your opening hours and menu from your approved information, and save reservation requests for your team to confirm.', ask: 'How do most guests reach you: by phone, your website or WhatsApp?', book: 'For example, a table for four.' },
  { key: 'trades', re: w('plumber', 'plumbers', 'plumbing', 'hvac', 'heating', 'furnace', 'electrician', 'electrical', 'roofing', 'roofer', 'contractor', 'contractors', 'handyman', 'renovation', 'renovations', 'landscaping'), label: (t) => (/plumb/.test(t) ? 'plumbing business' : /hvac|heating|furnace/.test(t) ? 'HVAC business' : 'business'), a: 'plumbing, heating and other trades', body: 'I answer urgent calls after hours, take the details of the job, and line up a callback for your team first thing.', ask: ASK_CHANNEL, book: 'For example, a repair visit or a quote.' },
  { key: 'cleaning', re: w('cleaning company', 'cleaning business', 'cleaning services?', 'cleaners', 'janitorial', 'maid', 'maids', 'carpet cleaning', 'pest control'), label: () => 'cleaning business', a: 'a cleaning business', body: 'I capture quote requests with the address, size and preferred date, and assign each one for a callback.', ask: ASK_CHANNEL, book: 'For example, a home cleaning quote.' },
  { key: 'travel', re: w('travel', 'travels', 'tours', 'tour operator', 'visa', 'immigration', 'ticketing'), label: () => 'travel agency', a: 'a travel agency', body: 'I capture trip enquiries with dates and destinations, and turn each one into a consultation request for your staff.', ask: 'How do most clients reach you: by phone, your website or WhatsApp?', book: 'For example, a trip consultation.' },
  { key: 'professional', re: w('law firm', 'lawyer', 'lawyers', 'attorney', 'accountant', 'accountants', 'accounting', 'bookkeeping', 'bookkeeper', 'tax', 'consultant', 'consulting', 'insurance', 'financial', 'mortgage'), label: () => 'firm', a: 'a firm like yours', body: 'I answer new client enquiries, collect the intake details your team needs, and pass each one on with a due time. I never give advice myself.', ask: 'How do most clients reach you: by phone, your website or WhatsApp?', book: 'For example, a first consultation.' },
  { key: 'retail', re: w('retail', 'store', 'stores', 'shop', 'boutique', 'ecommerce', 'e commerce', 'online store', 'pharmacy', 'grocery'), label: () => 'store', a: 'a store', body: 'I answer product and opening-hour questions from your approved answers, and pass anything else to your team as a lead.', ask: ASK_CHANNEL, book: 'For example, a product pickup or a fitting.' },
]
const OTHER = { key: 'other', label: () => 'business', a: 'your business', body: 'I answer your customers’ questions from information you approve, take their details, and send your team organised leads, day and night.', ask: ASK_CHANNEL, book: '' }
const industryFor = (key) => INDUSTRIES.find((i) => i.key === key) ?? OTHER

// The plans the agent suggests, by how customers reach the business (Unified = phone + website).
const PRODUCT_PLAN = { receptionist: 'ai_receptionist', website: 'website_lead_desk', whatsapp: 'whatsapp_lead_desk_care', unified: 'phone_web_lead_desk' }
const planOf = (product) => PLANS.find((p) => p.code === PRODUCT_PLAN[product])
const priceOf = (product) => {
  const plan = planOf(product)
  return `the ${plan.name} is ${formatCad(plan.monthlyCents)} a month (${setupText(plan)})`
}

const forYour = (ctx) => (ctx.biz ? `your ${ctx.bizLabel}` : 'your business')

/**
 * Every line. `text` is what the voice says (and the chat, unless `chat` gives a personalised
 * version). Change a line's text and re-record its clips.
 */
export const LINES = {
  greeting: { text: (name) => `Hi, this is ${name}, Deskavo’s AI receptionist. Ask me anything about Deskavo, or tell me about your business.`, chat: () => 'Hi! I’m Deskavo’s assistant. Ask me anything about Deskavo, or tell me about your business.' },

  what: { text: 'Deskavo answers your business’s calls, website chats and WhatsApp messages, and turns each one into a lead your team can follow up.' },
  'what-more': { text: 'Here’s the idea: customers reach you by phone, on your website or on WhatsApp. Deskavo answers each one from information you approve, takes their details, and puts every enquiry in one dashboard with an owner and a due time, so your team never misses a customer.' },
  who: { text: 'Deskavo is built for service businesses that get calls and messages from customers: clinics, salons, real estate, auto shops, restaurants, trades, cleaners, travel agencies and more. If customers contact you to ask questions or book, it fits. What kind of business do you run?' },
  different: { text: 'A normal chatbot just chats. Deskavo answers only from information you approve, never guesses prices, and turns every call and message into a lead with an owner and a due time, so nothing is missed.' },
  leadlook: { text: 'Every call, chat and WhatsApp message becomes a lead in one dashboard: the customer’s name, contact details, what they need, who owns it and when it’s due. Your team moves it from new to booked.' },
  automate: { text: 'I answer routine calls, website chats and WhatsApp messages, capture each customer’s details, take booking requests, and send everything to your team as organised leads, day and night.' },
  benefit: { text: 'Deskavo makes sure you never miss a customer. Every call, website chat and WhatsApp message is answered, day and night, and turned into a lead your team can follow up. To tell you exactly how it helps, what kind of business do you run?' },
  'ask-business': { text: 'Sure. What kind of business do you run?' },
  'ask-channel': { text: ASK_CHANNEL },
  catalog: { text: 'Here’s what Deskavo offers: the AI Receptionist answers your calls, the Website Lead Desk answers your website chat, the WhatsApp Lead Desk answers WhatsApp, and the Unified Lead Desk handles your calls and website chat together. Which sounds closest to what you need?' },

  ...Object.fromEntries(
    [...INDUSTRIES, OTHER].map((i) => [
      `biz-${i.key}`,
      {
        text: i.key === 'other' ? `Deskavo works for most service businesses: ${i.body} ${i.ask}` : `For ${i.a}, ${i.body} ${i.ask}`,
        chat: (ctx) => `For your ${ctx.bizLabel ?? i.label('')}, ${i.body} ${i.ask}`,
      },
    ]),
  ),

  'rec-receptionist': { text: `Then the AI Receptionist is the best fit: it answers your calls day and night, in English or French. ${REQUEST}` },
  'rec-website': { text: `Then the Website Lead Desk is the best fit: it answers your website chat and turns every visitor question into a lead. ${REQUEST}` },
  'rec-whatsapp': { text: `Then the WhatsApp Lead Desk is the best fit: it works on your current WhatsApp Business number. ${REQUEST}` },
  'rec-unified': { text: `Then the Unified Lead Desk is the best fit: your calls and website chats in one place. ${REQUEST}` },
  'rec-phone-wa': { text: `Then the AI Receptionist for your calls, with the WhatsApp Lead Desk for WhatsApp, is the best fit, and every lead lands in one dashboard. ${REQUEST}` },
  'rec-web-wa': { text: `Then the Website Lead Desk with the WhatsApp Lead Desk is the best fit, and every lead lands in one dashboard. ${REQUEST}` },
  'rec-all': { text: `Then the Unified Lead Desk for your calls and website chat, with the WhatsApp Lead Desk for WhatsApp, is the best fit. Every lead lands in one dashboard. ${REQUEST}` },
  'more-receptionist': { text: 'The AI Receptionist picks up every call, says it’s an AI, answers from your approved information in English or French, transfers callers to your staff when needed, and sends your team a summary of each call as a lead.' },
  'more-website': { text: 'The Website Lead Desk adds a chat to your website. It answers visitors from your approved answers, takes their details when a person is needed, and turns every conversation into a lead with an owner and a due time.' },
  'more-whatsapp': { text: 'The WhatsApp Lead Desk answers customers on your current WhatsApp Business number, labels its replies as AI, takes booking requests, and logs every conversation as a lead for your team.' },
  'more-unified': { text: 'The Unified Lead Desk puts your phone calls and website chats in one list, with an owner and a due time for each lead, so your team follows up everything from one place.' },

  price: { text: 'Plans are monthly, in Canadian dollars before tax. Every plan and what it includes is on our pricing page.', chat: (ctx) => (ctx.products.length ? `For ${forYour(ctx)}, ${ctx.products.map(priceOf).join(', and ')}, in Canadian dollars before tax. Every plan is on the pricing page.` : 'Plans are monthly, in Canadian dollars before tax, and start at C$39 a month. Every plan and what it includes is on our pricing page.') },
  setupfee: { text: 'Some plans have a one-time setup fee. Every plan’s monthly price and setup fee are on the pricing page, with no hidden charges.' },
  trial: { text: 'There’s no free trial, but you can try this demo free right now, and request a free 30-minute demo for your business.' },
  cancel: { text: 'Plans are month to month, with no long contract. Cancellation terms are confirmed with you before your plan starts.' },
  limit: { text: 'We let you know at 80 percent. At the limit, calls go to voicemail and your callback inbox, and website visitors see a contact form. Nothing is charged automatically.' },

  ai: { text: 'Yes, I’m an AI assistant. On real calls I say so at the start of every call.', chat: () => 'Yes, I’m an AI assistant. On every real chat, replies are labelled as AI.' },
  hours: { text: 'I answer around the clock, nights and weekends included. Outside your hours I take a message or a callback request for your team.' },
  number: { text: 'The AI Receptionist answers on a dedicated business phone number we set up for you.' },
  language: { text: 'I speak English and French.' },
  transfer: { text: 'Yes. When a caller needs a person, I can transfer the call to you or your staff.' },
  unknown: { text: 'I never guess. If I don’t have an approved answer, I take the customer’s details and pass the question to your team.' },
  channels: { text: 'The Website Lead Desk answers your website chat, and the WhatsApp Lead Desk answers WhatsApp, both from your approved information.' },
  addsite: { text: 'We set it up with you, so you don’t need a developer. Your website chat goes live as part of your setup.' },
  waai: { text: 'Yes. Replies on WhatsApp are labelled as AI, so customers always know.' },
  wanumber: { text: 'Yes. The WhatsApp Lead Desk works on your current WhatsApp Business number.' },
  booking: { text: 'Yes. I check your calendar for a free time and take the booking request, and your staff confirms it with the customer. Want to try it? Just tell me what you’d like to book.' },
  notify: { text: 'Every new lead shows up in your dashboard right away, with who owns it and when it’s due.' },
  followup: { text: 'Yes. Each lead gets an owner and a due time, and your team can see what’s new, booked or overdue.' },
  data: { text: 'Each business’s records are kept apart. We keep the customer’s name, contact details and request, and we don’t store call recordings or transcripts.' },
  madeup: { text: 'No. I answer only from information you approve. Prices, advice and availability go to your team.' },
  control: { text: 'Yes. You approve every answer I give, and you can change them anytime.' },
  setup: { text: 'Setup is done with you: your hours, approved answers and routing, with a walkthrough for your team.' },
  demo: { text: 'Happy to set that up. Tap Request a demo on this page, and the team will contact you to pick a time.' },
  person: { text: 'Of course. On a real call I would transfer you to the team. Here, tap Request a demo and a person will contact you.', chat: () => 'Of course. Tap Request a demo on this page, and a person from the team will contact you.' },

  hello: { text: 'I’m doing well, thanks for asking! What would you like to know about Deskavo?' },
  thanks: { text: 'You’re welcome! Anything else you’d like to know?' },
  bye: { text: 'Thanks for talking with Deskavo. Have a great day!' },

  unclear: { text: 'Sorry, I didn’t quite get that. I can help with what Deskavo does for your business, prices, bookings, or WhatsApp and website chat. Which would you like?', chat: (ctx) => (ctx.biz ? `Sorry, I didn’t quite get that. For ${forYour(ctx)}, most owners ask about bookings and prices. Want me to explain either?` : LINES.unclear.text) },
  unclear2: { text: 'Let’s make sure you get the right answer. Tap Request a demo, and someone from our team will walk you through it for your business.' },
  offtopic: { text: 'Sorry, I can only help with questions about Deskavo. Would you like to know how it can help your business?', chat: (ctx) => (ctx.biz ? `Sorry, I can only help with questions about Deskavo. Want to see how it helps ${forYour(ctx)}?` : LINES.offtopic.text) },
  'offtopic-again': { text: 'I’m only here for Deskavo questions. If you’d like to talk to our team, tap Request a demo.' },
  advice: { text: 'I can’t give medical, legal or other professional advice. I can help your business answer its customers. Want to know how?' },

  'book-service': { text: 'Happy to help. What would you like to book?', chat: (ctx) => `Happy to help. What would you like to book? ${industryFor(ctx.biz).book}`.trim() },
  'book-time': { text: 'Got it. What day and time works best for you?' },
  'book-name': { text: 'Noted. In a real setup I’d check your calendar here. What’s your name?' },
  'book-contact': { text: 'Thanks. And the best phone number or email to reach you?', chat: (ctx) => `Thanks, ${ctx.booking.name}. And the best phone number or email to reach you?` },
  'book-contact-again': { text: 'Sorry, I didn’t catch a phone number or email. Could you say it again?' },
  'book-done': { text: 'All set. Your team would receive this request and confirm the time with you. This is a demo, so nothing was booked or saved.' },
  'book-stop': { text: 'No problem, I’ve stopped the booking. Anything else you’d like to know about Deskavo?' },
}

/** What a line says in a voice (the recordings), and in the chats. */
export const voiceText = (id, voiceName) => (typeof LINES[id].text === 'function' ? LINES[id].text(voiceName) : LINES[id].text)
const chatText = (id, ctx) => (LINES[id].chat ? LINES[id].chat(ctx) : voiceText(id))

// ── Understanding a message ────────────────────────────────────────────────────────────────────────

const SELF = w('i am', 'im', 'i have', 'ive', 'i own', 'i run', 'i manage', 'we are', 'were', 'we have', 'we run', 'we own', 'my', 'our', 'running', 'owner', 'own', 'here', 'mera', 'meri', 'hamara', 'hamari', 'i do', 'i work')
const HELP = w('help', 'helps', 'helping', 'benefit', 'benefits', 'beneficial', 'faida', 'fayda', 'grow', 'growth', 'worth', 'advantage', 'advantages', 'improve', 'value', 'roi', 'do for', 'for me', 'for my', 'useful', 'more customers', 'more bookings', 'more clients', 'more patients', 'more sales', 'miss', 'missed', 'missing', 'lose', 'losing')
const BIZWORD = w('business', 'businesses', 'company', 'shop', 'store', 'practice', 'office', 'agency', 'firm', 'kaarobar', 'karobar', 'startup', 'brand')
const PHONE = w('phone', 'phones', 'call', 'calls', 'calling', 'landline', 'telephone', 'mobile')
const WEB = w('website', 'site', 'web', 'online', 'internet', 'webchat', 'chat')
const WHATSAPP = w('whatsapp')
const ALL = w('all', 'everything', 'every', 'all of them', 'all three', 'mix', 'mixed', 'sab', 'teeno')
const BOTH = w('both', 'dono', 'two')
const DOMAIN = w('business', 'customer', 'customers', 'client', 'clients', 'patients', 'calls?', 'phone', 'price', 'plans?', 'book', 'booking', 'appointment', 'website', 'whatsapp', 'leads?', 'staff', 'team', 'deskavo', 'service', 'services', 'receptionist', 'chat', 'shop', 'store', 'clinic', 'agent', 'ai', 'answers?', 'setup', 'dashboard')

/** Every answer the agent can give, with the words that point to it and how strongly. */
const INTENTS = [
  ['bye', [[w('bye+', 'b+ye+', 'bye bye', 'goodbye', 'good bye', 'thats all', 'that is all', 'nothing else', 'see you', 'allah hafiz', 'khuda hafiz', 'take care'), 3]]],
  ['advice', [[w('fix my (teeth|tooth|car|pipe)', 'toothache', 'tooth ache', 'diagnos\\w*', 'prescri\\w*', 'medicine', 'legal advice', 'tax advice', 'lawsuit', 'treatment for', 'what should i take', 'is it legal'), 5]]],
  ['wanumber', [], (t) => (WHATSAPP.test(t) && w('number', 'no', 'existing', 'current', 'same', 'own', 'old').test(t) ? 4 : 0)],
  ['waai', [], (t) => (WHATSAPP.test(t) && w('ai', 'bot', 'robot', 'know', 'label\\w*', 'aware').test(t) ? 4 : 0)],
  ['unified', [[w('unified'), 3]], (t) => (channelsIn(t).length >= 2 && (BOTH.test(t) || ALL.test(t) || w('one place', 'together', 'single', 'in one', 'same place').test(t)) ? 4 : 0)],
  ['addsite', [], (t) => { const how = w('put', 'add', 'install', 'embed', 'paste', 'code', 'coding', 'developer', 'dev', 'plugin', 'wordpress', 'wix', 'shopify', 'squarespace', 'script').test(t); return how ? (WEB.test(t) ? 4 : 2) : 0 }],
  ['setupfee', [[w('setup fees?', 'set up fees?', 'one time', 'hidden', 'extra (charges?|fees?|cost)', 'activation'), 3]]],
  ['trial', [[w('trial', 'trail', 'try (it )?(for )?free', 'free test', 'test it free'), 3]]],
  ['cancel', [[w('cancel\\w*', 'contract', 'lock in', 'locked in', 'commitment', 'unsubscribe', 'stop (the )?(plan|subscription)', 'band (kar|kr)'), 3]]],
  ['limit', [[w('limit', 'limits', 'go over', 'too much', 'too many', 'overage', 'allowance', 'exceed\\w*', 'run out', 'more calls than', 'maximum', 'max'), 3]]],
  ['whichplan', [[w('which plan', 'what plan', 'best plan', 'right plan', 'plan (is )?(best|right|good) for', 'recommend', 'suggest', 'konsa plan', 'which one (should|is|do)', 'which (product|package|option)'), 3]]],
  ['transfer', [[w('transfer\\w*', 'pass (the )?calls?', 'forward (the )?calls?', 'connect (me|the call|the caller|callers?)', 'put (me|them) through', 'call to me', 'calls to (me|my)', 'to my (staff|team)'), 3]]],
  ['unknown', [[w('(dont|do not|doesnt|does not|cant|cannot) know', 'not know', 'no answer', 'doesnt have (the|an) answer', 'wrong answer', 'cant answer', 'stuck'), 3]]],
  ['calendar', [[w('calendar', 'availability', 'available (slots?|times?)', 'free (slots?|times?)', 'double book\\w*', 'check (my|the) schedule', 'google calendar', 'outlook'), 3]]],
  ['book-start', [[w('i (want|wanna|would like|need|d like|wish) (to )?(book|make|schedule|get) (an? )?(appointment|booking|slot|visit|reservation|table|cleaning|consultation)?', 'i want (an? )?(appointment|booking)', 'book (me|my|for me)', 'can i book', 'lets book', 'make (an? )?(appointment|booking|reservation)', 'i need (an? )?appointment', 'schedule (me|my)', 'book it', 'booking (krni|karni)', 'appointment (chahiye|lena)', 'try (it|booking)'), 5], [/^(please )?book\b/, 5]]],
  ['notify', [[w('notif\\w*', 'alert\\w*', 'how (do )?i know', 'know when', 'new (customer|lead|client|patient|enquiry|inquiry|booking)', 'where (do i )?see', 'email me', 'text me', 'get (the )?leads'), 3]]],
  ['leadlook', [[w('what (does|do|is) (a )?leads?', 'leads? look', 'example', 'show me (a )?(lead|dashboard)', 'dashboard'), 2]]],
  ['madeup', [[w('make up', 'made up', 'makes up', 'making up', 'lie', 'lies', 'lying', 'hallucinat\\w*', 'guess\\w*', 'wrong (info|information|price|answers?)', 'invent\\w*', 'false', 'accurate', 'accuracy'), 3]]],
  ['control', [[w('control', 'change (the )?answers?', 'edit (the )?answers?', 'customi[sz]\\w*', 'what it says', 'approve', 'my own answers?', 'train it', 'script'), 2]]],
  ['number', [[w('keep (my|our|the) (number|no|phone)', '(current|existing|own|old|same) (number|no|phone)', 'phone number', 'new number', 'which number', 'twilio', 'number change'), 2]]],
  ['language', [[w('french', 'francais', 'parlez', 'vous', 'bilingual'), 3], [w('language', 'languages', 'english', 'urdu', 'spanish', 'arabic', 'hindi', 'punjabi', 'chinese'), 2], [w('speak'), 1]]],
  ['ai', [[w('are you (a |an )?(ai|robot|bot|real|human|person|machine|computer)', 'you (a |an )?(robot|bot|machine)', 'real person', 'is (this|it) (a |an )?(ai|bot|robot|human|real|person|recording)', 'ai or (a )?(human|person|real)', 'human or (an? )?(ai|bot|robot)', 'talking to (a |an )?(ai|bot|robot|machine)'), 3]]],
  ['person', [[w('(talk|speak|chat) (to|with) (a |an |the |your )?(human|person|someone|agent|sales|team|you guys|owner|manager|representative|real person)', 'real (person|human|people)', 'call me', 'contact (me|you|someone|sales|the team)', 'sales (team|rep)', 'representative', 'manager', 'insaan'), 3]]],
  // "What can you do?" alone is automation; "...for my business" is the business conversation.
  ['automate', [[w('automat\\w*', 'tasks', 'take over', 'handle (for me|everything)', 'kya kya kar\\w*'), 3], [w('what (will|can|would) (you|it) do', 'what (you|it) (will|can) do'), 2]]],
  ['different', [[w('chatbot', 'chat bot', 'different', 'difference', 'vs', 'versus', 'better than', 'compared?', 'answering service', 'call (center|centre)', 'like a bot', 'competitors?'), 2]]],
  ['who', [[w('who (is it|its|is this|uses?|it is|can use)( for)?', 'what (kind|type|types|kinds) of business(es)?', 'which business(es)?', 'for whom', 'kis ke liye', 'which industr\\w*', 'what industr\\w*'), 3]]],
  ['price', [[w('price', 'prices', 'pricing', 'cost', 'costs', 'how much', 'kitne', 'kitna', 'charge', 'charges', 'rate', 'rates', 'expensive', 'cheap', 'afford\\w*', 'pay', 'paid', 'budget', 'qeemat', 'paise', 'fee', 'fees', 'monthly'), 2]]],
  ['data', [[w('data', 'privacy', 'private', 'secure', 'security', 'safe', 'safety', 'store', 'stored', 'storage', 'pipeda', 'hipaa', 'gdpr', 'hack\\w*', 'leak\\w*', 'confidential', 'record', 'records', 'recording', 'recorded', 'transcripts?'), 2]]],
  ['followup', [[w('follow ?ups?', 'follow', 'track\\w*', 'assign\\w*', 'owner', 'due', 'manage leads?', 'overdue', 'pipeline', 'crm'), 2]]],
  ['booking', [[w('appointments?', 'appoint\\w*', 'bookings?', 'book', 'schedule', 'scheduling', 'reservations?', 'reserve', 'slots?'), 2], [w('confirm\\w*'), 1]]],
  ['setup', [[w('set ?up', 'install\\w*', 'onboard\\w*', 'how long', 'configure', 'integrat\\w*', 'go live', 'start using', 'kitna time', 'take to start', 'implementation', 'ready'), 2]]],
  ['demo', [[w('demo', 'meeting', 'get started', 'sign ?up', 'how (do i|to|can i) (start|begin|join|buy|sign|get it)', 'buy', 'purchase', 'subscribe'), 2]]],
  ['hours', [[w('hours?', 'night', 'nights', 'weekend', 'weekends', 'sunday', 'saturday', 'holiday', 'holidays', 'after hours', '24 ?7', '24', 'around the clock', 'late', 'closed', 'raat', 'always', 'anytime'), 1]]],
  ['channels', [[w('whatsapp', 'website', 'web', 'chat', 'channels?', 'instagram', 'facebook', 'messenger', 'sms', 'text messages?'), 1]]],
  ['catalog', [[w('catalog', 'catalogue', 'products?', 'services?', 'offer', 'offers', 'offering', 'sell', 'solutions?', 'packages?', 'plans?', 'options', 'kya kya', 'features'), 1], [w('what (do|does) you (offer|sell|have)'), 2]]],
  ['what', [[w('what is (deskavo|this|it)', 'whats (deskavo|this)', 'what (do|does) (you|deskavo|it) do', 'tell me about', 'about (deskavo|you|your company)', 'explain', 'how (does|do) (it|this|deskavo|you) work', 'deskavo', 'your company', 'kya (karta|karti) hai', 'kya hai', 'overview', 'introduce'), 1]]],
  ['thanks', [[w('thanks', 'thank you', 'thanku', 'thankyou', 'ty', 'tysm', 'cheers', 'shukriya', 'appreciate it', 'appreciated'), 1]]],
  ['hello', [[w('hi+', 'hey+', 'hiya', 'hel+o+', 'hola', 'yo', 'sup', 'wass?up', 'whats up', 'good (morning|afternoon|evening)', 'how are you', 'how are ya', 'hw are you', 'how you doing', 'hows it going', 'how (do you do|have you been)', '(as+)?sala+m', 'as+alam\\w*', 'salaam'), 1]]],
]
const ORDER = INTENTS.map(([id]) => id)

function channelsIn(t) {
  const found = []
  if (PHONE.test(t)) found.push('phone')
  if (WEB.test(t)) found.push('website')
  if (WHATSAPP.test(t)) found.push('whatsapp')
  if (ALL.test(t) && !found.length) return ['phone', 'website', 'whatsapp']
  return found
}

function industryIn(t) {
  return INDUSTRIES.find((i) => i.re.test(t)) ?? null
}

/** The best answer for a message, with its score (0: nothing matched). */
function bestIntent(t) {
  const industry = industryIn(t)
  const self = SELF.test(t)
  const help = HELP.test(t)
  const scores = {}
  for (const [id, words, extra] of INTENTS) scores[id] = words.reduce((s, [re, weight]) => s + (re.test(t) ? weight : 0), 0) + (extra ? extra(t) : 0)
  scores.biz = industry ? 2 + (self || help ? 2 : 0) : 0
  scores.benefit = !industry && help ? (BIZWORD.test(t) || self ? 3 : 1.5) : 0
  const ranked = [...ORDER.slice(0, ORDER.indexOf('automate') + 1), 'biz', 'benefit', ...ORDER.slice(ORDER.indexOf('automate') + 1)]
  let best = null
  for (const id of ranked) if (scores[id] > 0 && (!best || scores[id] > scores[best])) best = id
  return { id: best, score: best ? scores[best] : 0, industry }
}

// ── Booking details (a demo: shown back, never saved) ──────────────────────────────────────────────

const DAY = '(?:today|tonight|tomorrow|tmrw|(?:this|next) (?:week|weekend)|(?:this |next )?(?:mon|tues|wednes|thurs|fri|satur|sun)day|weekend)'
const TIME = '(?:\\d{1,2}(?::\\d{2})? ?(?:am|pm|a\\.m\\.|p\\.m\\.)|\\d{1,2}:\\d{2}|morning|afternoon|evening|noon|night|after work|asap)'
const TIME_RE = new RegExp(`\\b(${DAY}|${TIME})\\b(?:[ ,]*(?:at |around |in the )?\\b(${DAY}|${TIME})\\b)*`, 'i')
const SERVICE_RE = /\b((?:teeth |dental |deep |home |carpet |hair |car |first )?(?:cleaning|check ?-?up|consultation|filling|whitening|exam|haircut|hair ?cut|colou?r|manicure|pedicure|nails|facial|massage|viewing|showing|valuation|oil change|repair|tune ?-?up|inspection|table for \w+|table|reservation|quote|estimate|tour|fitting|pickup|visit))\b/i
const NAME_RE = /\b(?:my name is|my names|name is|i am|i'm|im|this is|it's|its|call me)\s+([a-z][a-z'-]+(?:\s+[a-z][a-z'-]+)?)/i
const NOT_NAME = /^(a|an|the|not|looking|interested|here|fine|good|ok|okay|free|available|from|in|at|on|calling|running|booking|trying|going)\b/i
const CONTACT_RE = /[\w.+-]+@[\w-]+\.[\w.]+|\+?\d[\d\s().-]{5,}\d/

const titleCase = (s) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase())
const tidy = (s, max = 60) => s.replace(/\s+/g, ' ').replace(/^[\s,.-]+|[\s,.?!-]+$/g, '').slice(0, max)
const validContact = (s) => /@/.test(s) || (s.match(/\d/g) ?? []).length >= 7

function bookingDetails(raw) {
  const found = {}
  const service = raw.match(SERVICE_RE)
  if (service) found.service = tidy(service[1].toLowerCase())
  const time = raw.match(TIME_RE)
  if (time) found.time = tidy(time[0])
  const name = raw.match(NAME_RE)
  if (name && !NOT_NAME.test(name[1])) found.name = titleCase(tidy(name[1].toLowerCase(), 40))
  const contact = raw.match(CONTACT_RE)
  if (contact && validContact(contact[0])) found.contact = tidy(contact[0], 60)
  return found
}

const STEPS = ['service', 'time', 'name', 'contact']
const nextStep = (booking) => STEPS.find((s) => !booking[s])

function bookingTurn(ctx, raw, t) {
  const step = ctx.awaiting.slice('book-'.length)
  if (w('cancel', 'stop', 'never ?mind', 'forget it', 'leave it', 'no thanks', 'nahi', 'not now').test(t)) {
    return { ctx: { ...ctx, awaiting: null, booking: {} }, ids: ['book-stop'] }
  }
  const found = bookingDetails(raw)
  const booking = { ...ctx.booking }
  for (const s of STEPS) if (found[s] && !booking[s]) booking[s] = found[s]
  if (!found[step]) {
    const asked = bestIntent(t)
    // A question in the middle of the booking: answer it, then ask again where we stopped.
    if (asked.score >= 2 && !['booking', 'book-start', 'hours', 'catalog'].includes(asked.id)) {
      const answer = handle({ ...ctx, booking, awaiting: null }, raw, t, asked)
      return { ...answer, ids: [...answer.ids, `book-${step}`], ctx: { ...answer.ctx, awaiting: `book-${step}`, booking } }
    }
    if (step === 'contact') return { ctx: { ...ctx, booking }, ids: ['book-contact-again'] }
    const said = tidy(raw.replace(/^(i want|i'd like|i would like|id like|book|a|an|my|it's|its|for|please)\s+/gi, ''), step === 'name' ? 40 : 60)
    if (!said) return { ctx, ids: [`book-${step}`] }
    booking[step] = step === 'name' ? titleCase(said.toLowerCase().split(' ').slice(0, 2).join(' ')) : said
  }
  return askNext({ ...ctx, booking })
}

function askNext(ctx) {
  const step = nextStep(ctx.booking)
  if (step) return { ctx: { ...ctx, awaiting: `book-${step}` }, ids: [`book-${step}`] }
  return { ctx: { ...ctx, awaiting: null, booking: {} }, ids: ['book-done'], card: { ...ctx.booking } }
}

// ── The conversation ───────────────────────────────────────────────────────────────────────────────

export const newConversation = () => ({ biz: null, bizLabel: null, channels: [], products: [], awaiting: null, booking: {}, misses: 0, offtopic: 0 })

function recommend(ctx, channels) {
  const all = [...new Set([...ctx.channels, ...channels])]
  const has = (c) => all.includes(c)
  const [id, products] =
    has('phone') && has('website') && has('whatsapp') ? ['rec-all', ['unified', 'whatsapp']]
    : has('phone') && has('website') ? ['rec-unified', ['unified']]
    : has('phone') && has('whatsapp') ? ['rec-phone-wa', ['receptionist', 'whatsapp']]
    : has('website') && has('whatsapp') ? ['rec-web-wa', ['website', 'whatsapp']]
    : has('phone') ? ['rec-receptionist', ['receptionist']]
    : has('website') ? ['rec-website', ['website']]
    : ['rec-whatsapp', ['whatsapp']]
  return { ctx: { ...ctx, channels: all, products, awaiting: null }, ids: [id] }
}

const withBiz = (ctx, industry, t) => (industry ? { ...ctx, biz: industry.key, bizLabel: industry.label(t) } : ctx)

function bizAnswer(ctx) {
  const line = `biz-${ctx.biz ?? 'other'}`
  if (!ctx.channels.length) return { ctx: { ...ctx, awaiting: 'channel' }, ids: [line] }
  const rec = recommend(ctx, []) // channels already known: say how it helps, then the plan
  return { ...rec, ids: [line, ...rec.ids] }
}

function handle(ctx, raw, t, best) {
  const base = { ...ctx, misses: 0, offtopic: 0 }
  switch (best.id) {
    case 'biz':
      return bizAnswer(base)
    case 'benefit':
      return base.biz ? bizAnswer(base) : { ctx: { ...base, awaiting: 'business' }, ids: ['benefit'] }
    case 'who':
      return { ctx: { ...base, awaiting: 'business' }, ids: ['who'] }
    case 'whichplan':
      if (base.biz && base.channels.length) return recommend(base, [])
      return base.biz ? { ctx: { ...base, awaiting: 'channel' }, ids: ['ask-channel'] } : { ctx: { ...base, awaiting: 'business' }, ids: ['ask-business'] }
    case 'catalog':
      return { ctx: { ...base, awaiting: 'channel' }, ids: ['catalog'] }
    case 'unified':
      return recommend(base, channelsIn(t))
    case 'book-start':
      return askNext({ ...base, booking: bookingDetails(raw) })
    case 'booking':
    case 'calendar':
      return { ctx: { ...base, awaiting: 'try-book' }, ids: ['booking'] }
    default:
      return { ctx: base, ids: [best.id] }
  }
}

const YES = w('yes', 'yeah', 'yep', 'yup', 'sure', 'ok', 'okay', 'please', 'haan', 'han', 'ji', 'lets do it', 'go ahead', 'why not', 'of course')
const MORE = /^(ok |okay |and |so )?(tell me more|more( info| information| details)?|go on|continue|elaborate|explain more|details|aur batao|what else|and then)\b/

/**
 * The agent's answer to one message. Returns the new memory, the line ids to say (in order), and
 * when a booking is complete, the demo card. `end` is true after goodbye.
 */
export function reply(ctx, raw) {
  const t = understand(raw)
  const best = bestIntent(t)
  ctx = withBiz(ctx, best.industry && (SELF.test(t) || HELP.test(t) || ctx.awaiting === 'business') ? best.industry : null, t)
  let out

  if (ctx.awaiting?.startsWith('book-')) out = bookingTurn(ctx, raw, t)
  else if (best.id === 'bye' || best.id === 'advice') out = handle(ctx, raw, t, best)
  else if (ctx.awaiting === 'business' && (best.industry || (best.score < 2 && !['hello', 'thanks'].includes(best.id)))) {
    // The answer to "what kind of business?": a business we know, or one we don't (still helped).
    out = bizAnswer({ ...withBiz(ctx, best.industry ?? OTHER, t), misses: 0, offtopic: 0 })
  } else if (ctx.awaiting === 'channel' && channelsIn(t).length && best.score < 3) out = recommend(ctx, channelsIn(t))
  else if (ctx.awaiting === 'try-book' && YES.test(t) && best.score < 3) out = askNext({ ...ctx, booking: {} })
  else if (ctx.channels.length && channelsIn(t).length && w('also', 'and', 'too', 'bhi', 'both', 'plus', 'as well').test(t) && best.score < 3) {
    out = recommend(ctx, channelsIn(t)) // "and WhatsApp too?" after a suggestion
  } else if (MORE.test(t) && t.split(' ').length <= 4) {
    const product = ctx.products[0]
    out = { ctx, ids: [product ? `more-${product}` : ctx.biz ? `biz-${ctx.biz}` : 'what-more'] }
  } else if (best.id) out = handle(ctx, raw, t, best)
  else if (DOMAIN.test(t)) {
    const misses = ctx.misses + 1
    out = { ctx: { ...ctx, misses, awaiting: null }, ids: [misses >= 2 ? 'unclear2' : 'unclear'] }
  } else {
    const offtopic = ctx.offtopic + 1
    out = { ctx: { ...ctx, offtopic, awaiting: null }, ids: [offtopic >= 3 ? 'offtopic-again' : 'offtopic'] }
  }

  const memory = out.ctx
  return { ...out, text: out.ids.map((id) => chatText(id, memory)).join(' '), chips: chipsFor(out), end: out.ids.includes('bye') }
}

/** The chat's opening message. */
export const greeting = () => ({ ctx: newConversation(), ids: ['greeting'], text: chatText('greeting'), chips: CHIPS.start })

// Tap-to-answer buttons under the agent's last message (the voice call shows them without a microphone).
export const CHIPS = {
  start: ['What can you do for my business?', 'How much is it?', 'Book an appointment', 'Talk to a person'],
  business: ['Clinic', 'Salon', 'Real estate', 'Auto shop', 'Restaurant', 'Other'],
  channel: ['Phone', 'Website', 'WhatsApp', 'All of them'],
  unclear: ['What it does for my business', 'Prices', 'Bookings', 'WhatsApp and website'],
}
function chipsFor({ ctx, ids }) {
  if (ctx.awaiting === 'business') return CHIPS.business
  if (ctx.awaiting === 'channel') return CHIPS.channel
  if (ids.includes('unclear') || ids.includes('offtopic')) return CHIPS.unclear
  return []
}
