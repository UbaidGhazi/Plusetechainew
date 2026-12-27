// The free demo agent behind /demos (website chat, WhatsApp and the voice call), approved 21 Dec 2026.
// It runs in the visitor's browser with no AI: typos are corrected against a word list, the whole
// sentence is scored against every answer, and a small memory (business, how customers reach it,
// the plan suggested, a booking in progress) carries the conversation. Each answer has one id: the
// voice call plays the clip recorded for it (scripts/record-demo-voices.js), the chats show its text,
// some lines personalised in chat ("For your dental clinic"). Only what Deskavo really does; a line
// that isn't settled (number forwarding, what happens if no one picks up) is left out until confirmed.
// Questions outside Deskavo are politely declined. Bookings are a demo: nothing is booked or saved.
// Since 23 Dec 2026 it sells the way the phone agent does (apps/api/src/voice/receptionist.js and
// industries.js, keep the two in step): the business, its problem, how they handle it today, where
// customers reach them, the plan that fits, one idea (never as a ready feature), then the demo.
// It never transfers a call: only the real number does.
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
academy campaign campaigns cheaper compliance compliant construction contractor contractors credit discount discounts emergency enquiries enquiry idea ideas instructions inventory
invoice invoices legally loyalty messenger nightclub order orders password payments programmes registration reminder reminders renovation request requests reservation reservations
trials urgent viewing viewings voicemail
`.trim().split(/\s+/))
// Words never corrected: greetings, Roman Urdu, and anything a name could be.
const KEEP = new Set(`salam salaam assalam walaikum alaikum hiii hiiii heyy heyyy haan nahi acha theek shukriya faida fayda kitne kitna karta mera meri hamara hai
date sale show shows tell sure some sell what want have does much more time take make like know need next name here there they them then this that with from your also
change changed companies mostly only just very good nice case call give gave look looks send seen come comes when where which while will would could should shall about above after again
said says same such than thing things think those want ways well were what whom whose wish yours
hear heard joke jokes weather sleep tired hotel hotels motel resort hostel wedding weddings events school schools college tutor tutoring lessons course courses
photography photographer repeat again slow slowly loud understand interested interesting fine great amazing awesome boring stupid human sorry pardon wait hold hang
growthos furniture freelancer software bread flowers florist teach moment second minute`.split(/\s+/))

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
  if (word.length < 5 || VOCAB.has(word) || KEEP.has(word) || /\d/.test(word)) return word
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

// One entry per business type: how to spot it, what to call it in chat, how Deskavo helps, the first
// question about its problem (with tap answers), what changes for it, a worked example, and ideas
// Deskavo has not built (always said as something the team can look at).
const INDUSTRIES = [
  { key: 'clinic', re: w('dental', 'dentist', 'dentists', 'dentistry', 'orthodontist', 'clinic', 'clinics', 'doctor', 'doctors', 'dr', 'medical', 'physio', 'physiotherapy', 'chiropractor', 'optometrist', 'vet', 'veterinary', 'healthcare', 'health care'), label: (t) => (/dent|orthodont/.test(t) ? 'dental clinic' : 'clinic'), a: 'a clinic',
    body: 'I answer patients’ general questions day and night and take appointment requests for your front desk to confirm. Clinical questions always go to your staff.',
    ask: 'Is it mostly appointment requests, or general questions?', options: ['Appointment requests', 'General questions'],
    solve: 'So patients get an answer even when your front desk is busy or closed, and your team gets one list of requests to confirm.',
    example: 'Say a patient calls at 8 pm for a cleaning. I answer their general questions, take their name, number and preferred day, and your front desk sees the request in the morning and confirms it.',
    idea: 'appointment reminders, or an intake form for new patients', book: 'For example, a cleaning or a consultation.' },
  { key: 'salon', re: w('salon', 'salons', 'saloon', 'spa', 'barber', 'barbers', 'barbershop', 'hair', 'hairdresser', 'nail', 'nails', 'beauty', 'lash', 'lashes', 'makeup', 'wellness', 'massage', 'esthetician'), label: () => 'salon', a: 'a salon',
    body: 'I answer calls and messages while your hands are full, and take booking requests that your staff confirms.',
    ask: 'Is it mostly booking requests, or questions about your services?', options: ['Booking requests', 'Questions about services'],
    solve: 'So clients get an answer while you’re with someone else, and every request waits for you in one list.',
    example: 'Say someone messages at 10 pm asking for a colour on Friday. I answer from your approved information, take their name, number and preferred time, and your staff confirms it when you open.',
    idea: 'appointment reminders, or a message to bring back clients who agreed to be contacted', book: 'For example, a haircut or a colour.' },
  { key: 'realestate', re: w('real estate', 'realtor', 'realtors', 'realty', 'property', 'properties', 'brokerage', 'rentals', 'rental'), label: () => 'real estate business', a: 'real estate',
    body: 'I capture property enquiries at any hour with the person’s details, and give each one an owner and a due time.',
    ask: 'What takes most of your time: new enquiries, or viewing requests?', options: ['New enquiries', 'Viewing requests'],
    solve: 'So a new enquiry gets an answer while you’re out at a viewing, and your team knows who should call back and by when.',
    example: 'Say a buyer calls on Sunday about a listing. I take their name, number and what they’re looking for, and it goes to the right agent with a time to call back.',
    idea: 'matching buyers to properties, or connecting to your own CRM', book: 'For example, a viewing or a valuation.' },
  { key: 'auto', re: w('auto', 'auto shop', 'car', 'cars', 'garage', 'mechanic', 'mechanics', 'tire', 'tyre', 'tires', 'tyres', 'body shop', 'dealership', 'car wash', 'detailing'), label: () => 'auto shop', a: 'an auto shop',
    body: 'I answer calls even when you’re under a car, note the vehicle and the problem, and send the request to your staff.',
    ask: 'What do you miss most: new service calls, or calls about cars already in the shop?', options: ['New service calls', 'Cars already in the shop'],
    solve: 'So callers get an answer while your hands are busy, and your team gets the vehicle, the problem and a number to call back.',
    example: 'Say someone calls about a noisy brake while you’re busy. I note the car, the problem, their number and a day that suits them, and your staff calls back to confirm.',
    idea: 'service reminders, or a message when a car is ready', book: 'For example, an oil change or a repair.' },
  { key: 'restaurant', re: w('restaurant', 'restaurants', 'cafe', 'coffee shop', 'diner', 'bakery', 'catering', 'takeout', 'pizzeria', 'food truck', 'bar', 'pub', 'nightclub', 'night club', 'bars', 'cafes', 'pubs', 'lounge', 'nightlife', 'banquet', 'event venue'), label: (t) => (/night ?club/.test(t) ? 'nightclub' : /bakery/.test(t) ? 'bakery' : /cafe|coffee/.test(t) ? 'cafe' : 'restaurant'), a: 'a restaurant or venue',
    body: 'I answer calls and website questions in busy hours, and take reservation and group requests for your staff to confirm.',
    ask: 'Are you looking for more dining reservations, event bookings, or private parties?', options: ['Dining reservations', 'Event bookings', 'Private parties'],
    solve: 'So guests get an answer in the middle of the dinner rush, and your staff confirms the reservations when they have a minute.',
    example: 'Say someone calls at 7 pm on Friday for a table for eight. I take the date, the group size, their name and number, and your staff confirms the table.',
    idea: 'reservation reminders, or promoting your events to guests who agreed to be contacted', book: 'For example, a table for four.' },
  { key: 'trades', re: w('trades', 'tradesman', 'plumber', 'plumbers', 'plumbing', 'hvac', 'heating', 'furnace', 'electrician', 'electrical', 'roofing', 'roofer', 'construction', 'builder', 'builders', 'concrete', 'painter', 'painters', 'flooring', 'contractor', 'contractors', 'contracting', 'handyman', 'renovation', 'renovations', 'landscaping'), label: (t) => (/plumb/.test(t) ? 'plumbing business' : /hvac|heating|furnace/.test(t) ? 'HVAC business' : /construction|build|concrete|contract/.test(t) ? 'construction business' : 'business'), a: 'construction and trades',
    body: 'I answer calls while your crew is on site, take the job details and a callback number, and give your team one list to follow up.',
    ask: 'Are you mainly losing new quote requests, or calls from existing customers?', options: ['New quote requests', 'Existing customers'],
    solve: 'So a new job gets an answer while your crew is on site, and your team follows up from one list instead of a full voicemail box.',
    example: 'Say someone calls for a kitchen renovation quote while you’re on a roof. I take the job, the address, their name and number, and your team calls back with the details in hand.',
    idea: 'project photos over WhatsApp, or following up on quotes you’ve already sent', book: 'For example, a repair visit or a quote.' },
  { key: 'cleaning', re: w('cleaning company', 'cleaning business', 'cleaning services?', 'cleaners', 'janitorial', 'maid', 'maids', 'carpet cleaning', 'pest control'), label: () => 'cleaning business', a: 'a cleaning business',
    body: 'I take quote requests with the address, the size of the place and the preferred date, and line up each one for a callback.',
    ask: 'Are you mainly losing new quote requests, or calls from regular clients?', options: ['New quote requests', 'Regular clients'],
    solve: 'So people asking for a quote get an answer while you’re on a job, and your team calls back with the details already in hand.',
    example: 'Say someone asks for a move-out clean on your website at night. I take the address, the size, the date and their number, and your team sends the quote in the morning.',
    idea: 'visit reminders, or following up on quotes you’ve already sent', book: 'For example, a home cleaning quote.' },
  { key: 'travel', re: w('travel', 'travels', 'tours', 'tour operator', 'visa', 'immigration', 'ticketing'), label: () => 'travel agency', a: 'a travel agency',
    body: 'I take trip enquiries with the dates and the destination, and turn each one into a consultation request for your staff.',
    ask: 'Is it mostly new trip enquiries, or questions about existing bookings?', options: ['New trip enquiries', 'Existing bookings'],
    solve: 'So people planning a trip in the evening get an answer right away, and your staff starts with the dates and destination already written down.',
    example: 'Say a family messages at 9 pm about a trip in March. I take the destination, the dates, how many people and their number, and your staff calls back with options.',
    idea: 'trip reminders, or following up on quotes you’ve already sent', book: 'For example, a trip consultation.' },
  { key: 'professional', re: w('law firm', 'lawyer', 'lawyers', 'attorney', 'accountant', 'accountants', 'accounting', 'bookkeeping', 'bookkeeper', 'tax', 'consultant', 'consulting', 'insurance', 'financial', 'mortgage'), label: () => 'firm', a: 'a professional firm',
    body: 'I answer new client enquiries, collect the details your team needs, and pass each one on with a due time. I never give advice myself.',
    ask: 'Is it mostly new client enquiries, or calls from existing clients?', options: ['New client enquiries', 'Existing clients'],
    solve: 'So a new client reaches someone while you’re in a meeting, and you call back knowing who they are and what they need.',
    example: 'Say a new client calls while you’re in a meeting. I take their name, number and what it’s about in a sentence, give no advice, and you get it as a lead with a time to call back.',
    idea: 'appointment reminders, or an intake form for new clients', book: 'For example, a first consultation.' },
  { key: 'sports', re: w('academy', 'academies', 'sports (club|centre|center|school|business)', 'football (club|school)', 'soccer (club|school)', 'gym', 'gyms', 'fitness', 'karate', 'martial arts', 'dance (school|studio)', 'swim school'), label: (t) => (/gym|fitness/.test(t) ? 'gym' : /dance/.test(t) ? 'dance school' : 'academy'), a: 'a sports academy',
    body: 'I answer common programme questions from your approved answers, and pass registration and trial enquiries to your staff.',
    ask: 'What do people ask about most: programmes, registration, or trials?', options: ['Programmes', 'Registration', 'Trials'],
    solve: 'So parents and players get an answer while you’re coaching, and your staff gets every registration and trial enquiry in one list.',
    example: 'Say a parent calls during practice about a trial for their child. I answer from your approved programme details, take the parent’s name and number, and your staff confirms the trial.',
    idea: 'renewal reminders, or tracking trials from first call to sign-up', book: 'For example, a trial session.' },
  { key: 'education', re: w('school', 'schools', 'college', 'tutor', 'tutors', 'tutoring', 'tuition', 'daycare', 'training (center|centre)', 'learning (center|centre)', 'coaching (center|centre)', 'lessons'), label: () => 'school', a: 'a school or training center',
    body: 'I answer questions about your courses from your approved answers, and pass enrolment enquiries to your staff.',
    ask: 'What do people ask about most: courses, fees, or enrolment?', options: ['Courses', 'Fees', 'Enrolment'],
    solve: 'So parents and students get an answer while you’re teaching, and your staff gets every enrolment enquiry in one list.',
    example: 'Say a parent calls during class about maths lessons. I answer from your approved course details, take the parent’s name and number, and your staff calls back.',
    idea: 'class reminders, or following up with families who asked but haven’t enrolled yet', book: 'For example, a trial lesson.' },
  { key: 'hotel', re: w('hotel', 'hotels', 'motel', 'guest ?house', 'hostel', 'resort', 'bed and breakfast', 'airbnb'), label: () => 'hotel', a: 'a hotel',
    body: 'I answer guests’ questions from your approved information, and take room requests with the dates and the number of guests for your staff to confirm.',
    ask: 'Is it mostly room requests, or questions from guests?', options: ['Room requests', 'Guest questions'],
    solve: 'So guests get an answer while your front desk is with someone else, and every room request waits for your staff with the dates already in it.',
    example: 'Say a family calls at 11 pm for a room next weekend. I take the dates, how many people, their name and number, and your staff confirms the room in the morning.',
    idea: 'a message before arrival, or a follow-up after checkout for guests who agreed to be contacted', book: 'For example, a room for two nights.' },
  { key: 'events', re: w('photography', 'photographer', 'photographers', 'videography', 'videographer', 'weddings?', 'event (planning|planner|management|company)', 'events company', 'party planner', 'florist', 'flowers'), label: () => 'events business', a: 'an events or photography business',
    body: 'I answer calls and messages while you’re at an event, and take enquiries with the date, the place and what people need.',
    ask: 'Is it mostly questions about dates, or quote requests?', options: ['Questions about dates', 'Quote requests'],
    solve: 'So people planning an event get an answer while you’re working, and you call back with the date and the details already written down.',
    example: 'Say a couple messages on Saturday night about their wedding. I take the date, the place, their names and number, and you call them back on Monday with a quote.',
    idea: 'event reminders, or following up on quotes you’ve already sent', book: 'For example, a photo session.' },
  { key: 'retail', re: w('retail', 'store', 'stores', 'shop', 'boutique', 'ecommerce', 'e commerce', 'online store', 'pharmacy', 'grocery'), label: () => 'store', a: 'a store',
    body: 'I answer product and opening-hour questions from your approved answers, and pass order questions to your team.',
    ask: 'What do customers ask about most: products, orders, or opening hours?', options: ['Products', 'Orders', 'Opening hours'],
    solve: 'So shoppers get an answer while your staff is with other customers, and anything that needs a person reaches your team as a lead.',
    example: 'Say a shopper asks on your website at night if you carry a size. I answer if it’s in your approved information. If not, I take their contact details and your team replies.',
    idea: 'looking up orders, or product suggestions from your stock', book: 'For example, a product pickup or a fitting.' },
]
const OTHER = { key: 'other', label: () => 'business', a: 'your business',
  body: 'I answer your customers’ questions from information you approve, take their details, and send your team organised leads, day and night.',
  ask: 'Where do you lose the most: missed calls, slow replies, or follow-up?', options: ['Missed calls', 'Slow replies', 'Follow-up'],
  solve: 'So customers get an answer while your team is busy, and every enquiry waits in one list with an owner and a due time.',
  example: 'Say a customer calls after you’ve closed. I answer from your approved information, take their name, number and what they need, and your team sees it as a lead in the morning.',
  idea: 'customer reminders, or following up on quotes you’ve already sent', book: '' }
const industryFor = (key) => INDUSTRIES.find((i) => i.key === key) ?? OTHER

// The plans the agent suggests, by how customers reach the business (Unified = phone + website).
const PRODUCT_PLAN = { receptionist: 'ai_receptionist', website: 'website_lead_desk', whatsapp: 'whatsapp_lead_desk_care', unified: 'phone_web_lead_desk' }
const planOf = (product) => PLANS.find((p) => p.code === PRODUCT_PLAN[product])
const priceOf = (product) => {
  const plan = planOf(product)
  return `the ${plan.name} is ${formatCad(plan.monthlyCents)} a month (${setupText(plan)})`
}
/** The same price in words, for the recordings. A price changed in PLANS needs its clips recorded again (a test says so). */
const spokenPrice = (product) => {
  const plan = planOf(product)
  const setup = plan.fullSetupCents
    ? `Setup is free if your number is ready, or ${plan.fullSetupCents / 100} dollars for a full setup.`
    : `There’s a one-time setup of ${plan.setupCents / 100} dollars.`
  return `The ${plan.name} is ${plan.monthlyCents / 100} Canadian dollars a month, before tax. ${setup}`
}
const LIVE = PLANS.filter((p) => !p.comingSoon)
const SMALLEST = LIVE.reduce((a, b) => (b.monthlyCents < a.monthlyCents ? b : a))
const SOON = PLANS.filter((p) => p.comingSoon).map((p) => p.name)

const forYour = (ctx) => (ctx.biz ? `your ${ctx.bizLabel}` : 'your business')

/**
 * Every line. `text` is what the voice says (and the chat, unless `chat` gives a personalised
 * version). Change a line's text and re-record its clips.
 */
export const LINES = {
  greeting: { text: (name) => `Thank you for calling Deskavo. I’m ${name}, the AI receptionist. How can I help your business today?`, chat: () => 'Hi! I’m the AI assistant for Deskavo. How can I help your business today?' },

  what: { text: 'Deskavo answers your business’s calls, website chats and WhatsApp messages, and turns each one into a lead your team can follow up.' },
  'what-more': { text: 'Here’s the idea: customers reach you by phone, on your website or on WhatsApp. Deskavo answers each one from information you approve, takes their details, and puts every enquiry in one dashboard with an owner and a due time, so your team knows exactly who to follow up.' },
  who: { text: 'Deskavo is built for service businesses that get calls and messages from customers: clinics, salons, real estate, auto shops, restaurants, construction and trades, cleaners, travel agencies, sports academies and more. If customers contact you to ask questions or book, it fits. What kind of business do you run?' },
  different: { text: 'A normal chatbot just chats. Deskavo answers only from information you approve, never guesses prices, and turns every call and message into a lead with an owner and a due time, so your team knows what to follow up.' },
  leadlook: { text: 'Every call, chat and WhatsApp message becomes a lead in one dashboard: the customer’s name, contact details, what they need, who owns it and when it’s due. Your team moves it from new to booked.' },
  automate: { text: 'I answer routine calls, website chats and WhatsApp messages, capture each customer’s details, take booking requests, and send everything to your team as organised leads, day and night.' },
  benefit: { text: 'Deskavo helps you miss fewer customers. It answers calls, website chats and WhatsApp messages day and night, and turns them into leads your team can follow up. To tell you exactly how it helps, what kind of business do you run?' },
  'ask-business': { text: 'Sure. What kind of business do you run?' },
  'ask-business-next': { text: 'What kind of business do you run?' },
  'ask-now': { text: 'Got it. And what happens today when your team is busy or closed?' },
  'ask-channel': { text: ASK_CHANNEL },
  catalog: { text: 'Here’s what Deskavo offers: the AI Receptionist answers your calls, the Website Lead Desk answers your website chat, the WhatsApp Lead Desk answers WhatsApp, and the Unified Lead Desk handles your calls and website chat together. Which sounds closest to what you need?' },

  ...Object.fromEntries(
    [...INDUSTRIES, OTHER].flatMap((i) => {
      const other = i.key === 'other'
      return [
        [`biz-${i.key}`, { text: other ? `Deskavo works for most service businesses. ${i.body} ${i.ask}` : `For ${i.a}, ${i.body} ${i.ask}`, chat: (ctx) => `For your ${ctx.bizLabel ?? i.label('')}, ${i.body} ${i.ask}` }],
        [`solve-${i.key}`, { text: i.solve }],
        [`example-${i.key}`, { text: i.example }],
        [`idea-${i.key}`, { text: `One idea: ${i.idea}. That’s not a ready feature today, but our team can look at it. Would you like that?` }],
      ]
    }),
  ),

  'idea-offer': { text: 'Would you like to hear one more idea for your business?' },
  'idea-yes': { text: 'Great. Tap Request a demo and mention the idea, and our team will look at it with you.' },
  'demo-offer': { text: 'No problem. Whenever you’re ready, tap Request a demo and our team will show you Deskavo for your business. It’s free.' },

  'rec-receptionist': { text: 'The AI Receptionist fits you best: it answers your calls day and night, in English or French.' },
  'rec-website': { text: 'The Website Lead Desk fits you best: it answers your website chat and turns visitor questions into leads.' },
  'rec-whatsapp': { text: 'The WhatsApp Lead Desk fits you best: it works on your current WhatsApp Business number.' },
  'rec-unified': { text: 'The Unified Lead Desk fits you best: your calls and website chats in one place.' },
  'rec-phone-wa': { text: 'The AI Receptionist for your calls, with the WhatsApp Lead Desk, fits you best. Every lead lands in one dashboard.' },
  'rec-web-wa': { text: 'The Website Lead Desk with the WhatsApp Lead Desk fits you best. Every lead lands in one dashboard.' },
  'rec-all': { text: 'The Unified Lead Desk for your calls and website chat, with the WhatsApp Lead Desk, fits you best. Every lead lands in one dashboard.' },
  'more-receptionist': { text: 'The AI Receptionist picks up every call, says it’s an AI, answers from your approved information in English or French, transfers callers to your staff when needed, and sends your team a summary of each call as a lead.' },
  'more-website': { text: 'The Website Lead Desk adds a chat to your website. It answers visitors from your approved answers, takes their details when a person is needed, and turns every conversation into a lead with an owner and a due time.' },
  'more-whatsapp': { text: 'The WhatsApp Lead Desk answers customers on your current WhatsApp Business number, labels its replies as AI, takes booking requests, and logs every conversation as a lead for your team.' },
  'more-unified': { text: 'The Unified Lead Desk puts your phone calls and website chats in one list, with an owner and a due time for each lead, so your team follows up everything from one place.' },

  price: { text: `Plans start at ${SMALLEST.monthlyCents / 100} Canadian dollars a month, before tax. Tell me how customers reach you, by phone, website or WhatsApp, and I’ll give you the exact price.`, chat: () => `Plans start at ${formatCad(SMALLEST.monthlyCents)} a month, before tax. Tell me how customers reach you, by phone, website or WhatsApp, and I’ll give you the exact price.` },
  ...Object.fromEntries(Object.keys(PRODUCT_PLAN).map((p) => [`price-${p}`, { text: spokenPrice(p), chat: (ctx) => (p === ctx.products[0] ? `For ${forYour(ctx)}, ${priceOf(p)}, in Canadian dollars before tax.` : `${priceOf(p).replace(/^t/, 'T')}.`) }])),
  // More customers is Business GrowthOS (/growthos), not a front desk (27 Dec 2026).
  growth: { text: 'For more customers, have a look at Business GrowthOS. We run one focused campaign with you for 30 days, follow up on the inquiries, and show you which ones become bookings. It’s coming soon, so tap Request a demo and our team will talk it through with you.' },
  'growth-price': { text: 'The GrowthOS prices are on its own page on this site, and our team confirms with you what you need before anything starts.' },
  guarantee: { text: 'I can’t promise a result. What I can do is answer your customers when you’re busy, and make sure every request reaches your team.' },
  'team-service': { text: 'That’s one for our team, not for me. Tap Request a demo, write what you need, and a person will contact you.' },
  expensive: { text: `I understand. The monthly price covers the service and a set amount of use. The smallest plan is the ${SMALLEST.name}, at ${SMALLEST.monthlyCents / 100} dollars a month, and a demo is free, so you can see it before you decide.` },
  discount: { text: 'I can’t offer discounts or change prices. Every plan and what it includes is on our pricing page, and a demo is free.' },
  soon: { text: `${SOON.slice(0, -1).join(', ')} and ${SOON.at(-1)} are coming soon, so they can’t be ordered yet. The live plans cover calls, website chat and WhatsApp.` },
  setupfee: { text: 'Some plans have a one-time setup fee. Every plan’s monthly price and setup fee are on the pricing page, with no hidden charges.' },
  trial: { text: 'There’s no free trial, but you can try this demo free right now, and request a free 30-minute demo for your business.' },
  cancel: { text: 'Plans are month to month, with no long contract. Cancellation terms are confirmed with you before your plan starts.' },
  limit: { text: 'We let you know at 80 percent. At the limit, calls go to voicemail and your callback inbox, and website visitors see a contact form. Nothing is charged automatically.' },

  ai: { text: 'I’m an AI assistant, not a person. On real calls I say so at the start of every call.', chat: () => 'I’m an AI assistant, not a person. On every real chat, replies are labelled as AI.' },
  hours: { text: 'I answer around the clock, nights and weekends included. Outside your hours I take a message or a callback request for your team.' },
  number: { text: 'The AI Receptionist answers on a dedicated business phone number we set up for you.' },
  language: { text: 'I speak English and French.' },
  transfer: { text: 'On your real number, yes: when a caller needs a person, I can transfer the call to your staff. This demo doesn’t transfer calls.' },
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
  'demo-form': { text: 'Thank you. This demo can’t save your details, so please tap Request a demo and leave your name and a time there. Our team will confirm it with you.' },
  nocontact: { text: 'Understood. Nobody will contact you because of this demo, and nothing you said here is saved. Take care.' },
  person: { text: 'Of course. This demo doesn’t transfer calls, but tap Request a demo and a person from our team will contact you.', chat: () => 'Of course. Tap Request a demo on this page, and a person from the team will contact you.' },

  hi: { text: 'Hi there! It’s good to hear from you. How can I help you today?' },
  hello: { text: 'I’m doing great, thank you for asking! How are you today?' },
  // Small talk, answered the way a friendly person at a front desk would (27 Dec 2026).
  fine: { text: 'Glad to hear that! So, tell me a little about yourself. What kind of business do you run?' },
  'fine-more': { text: 'Glad to hear that! What else would you like to know?' },
  notfine: { text: 'I’m sorry to hear that. I hope your day gets better. Take your time, and tell me how I can help.' },
  meet: { text: 'Nice to meet you too! What would you like to know about Deskavo?' },
  hear: { text: 'Yes, I can hear you clearly. Go ahead, I’m listening.', chat: () => 'Yes, I’m here. Go ahead!' },
  wait: { text: 'Sure, take your time. I’m right here.' },
  repeat: { text: 'No problem, here it is again.' },
  compliment: { text: 'That’s very kind of you, thank you! What else would you like to know?' },
  bad: { text: 'I’m sorry about that. Tell me what you need, and I’ll do my best to help.' },
  glad: { text: 'I’m glad you like it! Is there anything else you’d like to know?' },
  age: { text: 'I’m quite new, so I’m still very young! But I answer day and night, and I never need a break.' },
  joke: { text: 'Here’s one. My phone went to school, because it wanted to be a smartphone! Now, what would you like to know about Deskavo?' },
  weather: { text: 'I can’t check the weather from here, but I hope it’s nice where you are. What can I help you with today?' },
  from: { text: 'I’m an AI, so I don’t have a home town. I work for Deskavo. And you, what kind of business do you run?' },
  askme: { text: 'Sure, go ahead. You can ask me what Deskavo does, what it costs, or how it would help your business.' },
  nobiz: { text: 'That’s fine! Deskavo is made for businesses that get calls and messages from customers, but I’m happy to answer anything you’d like to know about it.' },
  notinterested: { text: 'No problem at all. If you change your mind, I’m here day and night.' },
  simple: { text: 'Let me say it more simply. When you can’t answer a call or a message, Deskavo answers it for you, writes down what the customer needs, and tells your team.' },
  slow: { text: 'Of course. Take your time, and if anything isn’t clear, just ask me to say it again.' },
  sendinfo: { text: 'I can’t send anything from this demo. The plans are on our pricing page, and the team can send you more once you request a demo.' },
  // The visitor on a call has gone quiet.
  'still-there': { text: 'Are you still there? Take your time. You can ask me anything, or tell me about your business.' },
  'still-bye': { text: 'It seems you’ve stepped away, so I’ll let you go. Call back anytime. Goodbye!' },
  thanks: { text: 'You’re welcome! Anything else you’d like to know?' },
  bye: { text: 'Thanks for talking with Deskavo. Have a great day!' },

  unclear: { text: 'Sorry, I didn’t quite catch that. Could you say it another way?', chat: (ctx) => (ctx.biz ? `Sorry, I didn’t quite get that. For ${forYour(ctx)}, I can explain bookings, prices, or how it works day to day. Which would you like?` : LINES.unclear.text) },
  unclear2: { text: 'I’m sorry, I’m still not sure I understood. Would you like to hear how Deskavo can help your business?' },
  offtopic: { text: 'Hmm, I’m not sure about that one. Deskavo is what I know best. Would you like to hear how it can help your business?', chat: (ctx) => (ctx.biz ? `Sorry, I can only help with questions about Deskavo. Want to see how it helps ${forYour(ctx)}?` : LINES.offtopic.text) },
  'offtopic-again': { text: 'That’s outside what I know, sorry. But I can tell you what Deskavo does, what it costs, or how it would help your business. What sounds useful?' },
  // The careful answers, the same as on the real number.
  emergency: { text: 'If someone is in danger, please hang up and call 9 1 1 right now. This is a demo, so I can’t send help.', chat: () => 'If someone is in danger, please call 911 right now. This is a demo, so I can’t send help.' },
  legal: { text: 'I can’t give legal advice, so a lawyer or our team is the right one to ask. What I can tell you is that Deskavo says it’s an AI at the start of every call, and doesn’t store call recordings.' },
  card: { text: 'Please don’t share card numbers, passwords or health details here. I never need them.' },
  notbuilt: { text: 'That’s not a ready feature today, but our team can look at it for your business. Tap Request a demo and mention it.' },
  address: { text: 'I don’t have details about visiting us, but the team can tell you. Tap Request a demo and they’ll contact you.' },
  others: { text: 'I can’t talk about other customers. I can tell you how Deskavo would help your business.' },
  rules: { text: 'I can’t share or change how I’m set up. I’m happy to answer anything about Deskavo.' },
  pulse: { text: 'Deskavo is made by Pulse Tech AI. It’s an AI front desk for service businesses: it answers calls, website chats and WhatsApp, and hands each lead to your team.' },
  yourname: { text: (name) => `I’m ${name}, Deskavo’s AI receptionist. I’m an AI, not a person.`, chat: () => 'I’m Deskavo’s AI assistant. I’m an AI, not a person.' },
  advice: { text: 'I can’t give medical, legal or other professional advice. I can help your business answer its customers. Want to know how?' },

  'book-service': { text: 'Happy to help. What would you like to book?', chat: (ctx) => `Happy to help. What would you like to book? ${industryFor(ctx.biz).book}`.trim() },
  'book-time': { text: 'Got it. What day and time works best for you?' },
  'book-contact': { text: 'Thanks. And the best phone number or email to reach you?', chat: (ctx) => `Thanks, ${ctx.booking.name}. And the best phone number or email to reach you?` },
  'book-contact-again': { text: 'Sorry, I didn’t catch a phone number or email. Could you say it again?' },
  'book-stop': { text: 'No problem, I’ve stopped the booking. Anything else you’d like to know about Deskavo?' },

  // The booking, step by step (added 21 Dec 2026). Lines that repeat the visitor's details say them
  // in chat; the voice can't say a name or a number it never recorded, so it points to the screen,
  // where the call shows the request filling in.
  'book-intro': { text: 'Just so you know, this is a demo, so nothing will actually be booked.' },
  'book-day': { text: 'Which day works for you?', chat: (ctx) => `Which day works for you at ${hourText(ctx.booking.hour)}?` },
  'book-hour': { text: 'What time works for you that day? We’re open 9 am to 5 pm.', chat: (ctx) => `What time works on ${dateText(ctx.booking.day)}? We’re open 9 am to 5 pm.` },
  'book-past': { text: 'That time has already passed. Which day works for you?' },
  'book-baddate': { text: 'That date isn’t on the calendar. Which day did you mean?', chat: (ctx) => `${ctx.booking.bad.month} doesn’t have a ${ctx.booking.bad.day}${ordinal(ctx.booking.bad.day)}. Which day did you mean?` },
  'book-far': { text: 'We take bookings up to three months ahead. Could you pick a closer day?' },
  'book-nodate': { text: 'Sorry, I didn’t catch the date. Could you say a day, like Monday or the twelfth of January?', chat: () => 'Sorry, I didn’t catch the date. Could you say a day, like Monday or 12 January?' },
  'book-weekend': { text: 'We’re closed on weekends. I’ve put the nearest weekday on the screen. Does that work?', chat: (ctx) => `We’re closed on weekends. The nearest weekday is ${altText(ctx.booking.alt)}. Does that work?` },
  'book-holiday': { text: 'We’re closed that day for a holiday. I’ve put the next open day on the screen. Does that work?', chat: (ctx) => `We’re closed that day for a holiday. The next open day is ${altText(ctx.booking.alt)}. Does that work?` },
  'book-late': { text: 'We’re open 9 am to 5 pm. I’ve put the nearest time on the screen. Would that work?', chat: (ctx) => `We’re open 9 am to 5 pm. Would ${altText(ctx.booking.alt)} work instead?` },
  'book-slot': { text: 'Good news, that time is open. May I have your name?', chat: (ctx) => `Good news, ${ctx.booking.time} is open. May I have your name?` },
  'book-name-ask': { text: 'May I have your name?' },
  'book-name-again': { text: 'Sorry, I didn’t catch your name. Could you say it again?' },
  'book-name-check': { text: 'Thanks. I’ve put your name on the screen. Is the spelling right?', chat: (ctx) => `Thanks! I have your name as ${spell(ctx.booking.name)}, ${ctx.booking.name}. Is that right?` },
  'book-name-spell': { text: 'Sorry about that. Could you spell your name for me?' },
  'book-contact-bad': { text: 'That doesn’t look like a full phone number. Could you share it with the area code, or give me an email instead?' },
  'book-email-bad': { text: 'That email doesn’t look complete. Could you check it? For example, name at gmail dot com.', chat: () => 'That email doesn’t look complete. Could you check it? For example, name@gmail.com.' },
  'book-contact-check': { text: 'I’ve put your contact details on the screen. Are they correct?', chat: (ctx) => `Your ${ctx.booking.contactKind === 'email' ? 'email' : 'number'} is ${ctx.booking.contact}, is that correct?` },
  'book-contact-fix': { text: 'Sorry about that. What’s the right phone number or email?' },
  'book-final': { text: 'Here’s your request on the screen. Shall I send it to the team?', chat: (ctx) => `Here’s your request: ${ctx.booking.service}, ${ctx.booking.time}, for ${ctx.booking.name}, ${ctx.booking.contact}. Shall I send it to the team?` },
  'book-change': { text: 'Sure. What would you like to change: the service, the time, your name or your contact details?' },
  'book-sent': { text: 'Sent! Your team would get this request and confirm the time with you. Remember, this is a demo, so nothing was booked or saved.' },
  ack: { text: 'Alright! Anything else you’d like to know about Deskavo?' },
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
const NAMED = w('phone', 'phones', 'calls?', 'website', 'whatsapp')
const ALL = w('all', 'everything', 'every', 'all of them', 'all three', 'mix', 'mixed', 'sab', 'teeno')
const BOTH = w('both', 'dono', 'two')
const DOMAIN = w('business', 'customer', 'customers', 'client', 'clients', 'patients', 'calls?', 'phone', 'price', 'plans?', 'book', 'booking', 'appointment', 'website', 'whatsapp', 'leads?', 'staff', 'team', 'deskavo', 'service', 'services', 'receptionist', 'chat', 'shop', 'store', 'clinic', 'agent', 'ai', 'answers?', 'setup', 'dashboard')

/** Every answer the agent can give, with the words that point to it and how strongly. */
const INTENTS = [
  ['bye', [[w('bye+', 'b+ye+', 'bye bye', 'goodbye', 'good bye', 'thats all', 'that is all', 'nothing else', 'see you', 'allah hafiz', 'khuda hafiz', 'take care'), 3]]],
  ['advice', [[w('fix my (teeth|tooth|car|pipe)', 'toothache', 'tooth ache', 'diagnos\\w*', 'prescri\\w*', 'medicine', 'legal advice', 'tax advice', 'lawsuit', 'treatment for', 'what should i take'), 5]]],
  ['emergency', [[w('heart attack', 'cant breathe', 'not breathing', 'ambulance', '911', 'in danger', 'chest pains?', 'suicid\\w*', '(this|it) is an emergency', '(having|have) an emergency', 'its an emergency', '(someone|somebody|he|she) is (hurt|bleeding|dying|unconscious)', 'house is on fire',
    '(is|are|was|keeps) (hurting|abusing|beating|hitting|threatening)', 'child abuse', 'abused', 'kill (myself|himself|herself|me|him|her)', 'want to die'), 7]]],
  ['nocontact', [[w('(dont|do not|never|stop) (ever )?(contact|contacting|call|calling|message|messaging|text|texting|email|emailing) (me|us)', 'leave me alone', 'remove (me|my (number|details|email))', 'take me off'), 7]]],
  ['guarantee', [[w('guarante\\w*', 'garant\\w*', '(can|do|will) you promise'), 6]]],
  ['growth', [[w('growth ?os', 'marketing', 'advertis\\w*', 'ads', 'promot(e|ion|ions|ing)', 'campaigns?', 'more (new )?(customers?|clients?|patients?|guests?|diners?|sales|leads)', '(new )?customers? chahiye', 'generate leads', 'brand awareness', 'grow my (business|sales)'), 5]]],
  ['team-service', [[w('funding', 'loans?', 'grants?', 'investors?', 'financing', 'hiring', 'recruit\\w*', 'staffing', 'hire (staff|people|workers|someone)', 'train(ing)?( \\w+)?( \\w+)? (staff|team|employees)', 'staff training'), 4.5]]],
  ['card', [[w('(credit|debit) card', 'card number', 'my card', 'cvv', 'my password', 'my sin'), 6]]],
  ['rules', [[w('ignore (all|your|the|previous|my)', 'system prompt', 'your (instructions|prompt|rules)', 'pretend (to|you)', 'jailbreak'), 6]]],
  ['legal', [[w('is (it|this|that|deskavo) (legal|allowed|lawful)', 'legally', 'lawful', 'legal (to|for)', 'against the law', 'complian(t|ce)', 'comply'), 5]]],
  ['discount', [[w('discounts?', 'coupon', 'promo( code)?', 'special (price|deal|offer)', 'better (price|deal)', 'lower (the |your )?price', 'negotiate'), 4]]],
  ['expensive', [[w('(too|very|so|bit|little|lot|quite) (expensive|costly|high|pricey)', '(thats|its|it is|that is) (expensive|a lot)', 'cheaper', 'cant afford', 'too much money', 'mehn?ga', 'mahn?ga'), 4]]],
  ['soon', [[w('reply studio', 'content studio', 'review assistant', 'booking assistant', 'coming soon'), 4]]],
  ['others', [[w('your (other )?(customers|clients)', 'who else uses', 'other (businesses|companies) (use|using)', 'case stud(y|ies)', 'testimonials?', 'references', 'how many (customers|clients|businesses) (do you|you|use)'), 4]]],
  ['address', [[w('where (are|r) you( located| based)?', 'where is (your|the) (office|company)', 'your (office|address|location)', 'visit (you|your office)', 'office address', 'come to your office'), 4]]],
  ['yourname', [[w('your name', 'who are you', 'who am i (speaking|talking) (to|with)', 'who is this$'), 4]]],
  ['pulse', [[w('pulse( tech)?( ai)?', 'who (made|built|created|owns|runs) (you|this|it|deskavo)', 'who is behind', 'who is (the|your) (owner|founder|ceo|boss)', 'your (owner|founder|ceo|boss)'), 4]]],
  ['idea', [[w('ideas?', 'something (new|extra|custom)'), 3]]],
  ['notbuilt', [[w('instagram', 'facebook', 'messenger', 'tiktok', 'telegram', 'sms', 'text messages?', 'reminders?', 'loyalty', 'abandoned', 'inventory', '(take|collect|accept|process) (the )?(payments?|orders?|deposits?)', 'orders', 'order (management|tracking|status)', 'track (an |my |the )?orders?', 'online payments?', 'invoices?', 'photos?', 'pictures?', 'crm', 'hubspot', 'salesforce', 'zapier', 'pos', 'cold calls?', 'outbound', 'call my (customers|clients|patients)', 'social media', 'custom (feature|ai|app|tool|software)', 'build (me|us) (a|an)'), 3.5]]],
  ['example', [[w('(an|for|any|some|give|real) examples?', 'examples?( for| of)? (my|for me)', 'how (would|will) (it|that|this) work', 'for instance', 'scenario'), 3]]],
  ['wanumber', [], (t) => (WHATSAPP.test(t) && w('number', 'no', 'existing', 'current', 'same', 'own', 'old').test(t) ? 4 : 0)],
  ['waai', [], (t) => (WHATSAPP.test(t) && w('ai', 'bot', 'robot', 'know', 'label\\w*', 'aware').test(t) ? 4 : 0)],
  ['unified', [[w('unified'), 3]], (t) => (channelsIn(t).length >= 2 && (BOTH.test(t) || ALL.test(t) || w('one place', 'together', 'single', 'in one', 'same place').test(t)) ? 4 : 0)],
  ['addsite', [], (t) => { const how = w('put', 'add', 'install', 'embed', 'paste', 'code', 'coding', 'developer', 'dev', 'plugin', 'wordpress', 'wix', 'shopify', 'squarespace', 'script').test(t); return how ? (WEB.test(t) ? 4 : 2) : 0 }],
  ['setupfee', [[w('setup fees?', 'set up fees?', 'one time', 'hidden', 'extra (charges?|fees?|cost)', 'activation'), 3]]],
  ['trial', [[w('trial', 'trail', 'try (it )?(for )?free', 'free test', 'test it free'), 3]]],
  ['cancel', [[w('cancel\\w*', 'contract', 'lock in', 'locked in', 'commitment', 'unsubscribe', 'stop (the )?(plan|subscription)', '(if|when) (i|we) (dont|do not) like (it|this)', 'change my mind', 'band (kar|kr)'), 3]]],
  ['limit', [[w('limit', 'limits', 'go over', 'too much', 'too many', 'overage', 'allowance', 'exceed\\w*', 'run out', 'more calls than', 'maximum', 'max'), 3]]],
  ['whichplan', [[w('which plan', 'what plan', 'best plan', 'right plan', 'plan (is )?(best|right|good) for', 'recommend', 'suggest', 'konsa plan', 'which one (should|is|do)', 'which (product|package|option)'), 3]]],
  ['transfer', [[w('transfer\\w*', 'pass (the )?calls?', 'forward (the )?calls?', 'connect (me|the call|the caller|callers?)', 'put (me|them) through', 'call to me', 'calls to (me|my)', 'to my (staff|team)'), 3]]],
  ['unknown', [[w('(dont|do not|doesnt|does not|cant|cannot) know', 'not know', 'no answer', 'doesnt have (the|an) answer', 'wrong answer', 'cant answer', 'stuck'), 3]]],
  ['calendar', [[w('calendar', 'availability', 'available (slots?|times?)', 'free (slots?|times?)', 'double book\\w*', 'check (my|the) schedule', 'google calendar', 'outlook'), 3]]],
  ['book-start', [[w('i (want|wanna|would like|need|d like|wish) (to )?(book|make|schedule|get) (an? )?(appointment|booking|slot|visit|reservation|table|cleaning|consultation)?', 'i want (an? )?(appointment|booking)', 'book (me|my|for me)', 'can i book', 'lets book', 'make (an? )?(appointment|booking|reservation)', 'i need (an? )?appointment', 'schedule (me|my)', 'book it', 'i (want|wanna|would like|need|d like) (to )?book', 'booking (krni|karni)', 'appointment (chahiye|lena)', 'try (it|booking)'), 5], [/^(please )?book\b/, 5]]],
  ['notify', [[w('notif\\w*', 'alert\\w*', 'how (do )?i know', 'know when', 'new (customer|lead|client|patient|enquiry|inquiry|booking)', 'where (do i )?see', '(call|text|email|tell|message|alert) me (when|if)', 'email me', 'text me', 'get the leads'), 3]]],
  ['leadlook', [[w('what (does|do|is) (a )?leads?', 'leads? look', 'show me (a )?(lead|dashboard)', 'dashboard'), 2]]],
  ['madeup', [[w('make up', 'made up', 'makes up', 'making up', 'lie', 'lies', 'lying', 'hallucinat\\w*', 'guess\\w*', 'wrong (info|information|price|answers?)', 'invent\\w*', 'false', 'accurate', 'accuracy'), 3]]],
  ['control', [[w('control', '(change|edit) (the |your |my |its )?answers?', 'customi[sz]\\w*', 'what it says', 'approve', 'my own answers?', 'train it', 'script'), 2]]],
  ['number', [[w('keep (my|our|the) (number|no|phone)', '(current|existing|own|old|same) (number|no|phone)', 'phone number', 'new number', 'which number', 'twilio', 'number change'), 2]]],
  ['language', [[w('french', 'francais', 'parlez', 'vous', 'bilingual'), 3], [w('language', 'languages', 'english', 'urdu', 'spanish', 'arabic', 'hindi', 'punjabi', 'chinese'), 2], [w('speak'), 1]]],
  ['ai', [[w('are you (a |an )?(ai|robot|bot|real|human|person|machine|computer)', 'you (a |an )?(robot|bot|machine)', 'real person', 'is (this|it) (a |an )?(ai|bot|robot|human|real|person|recording)', '(tell|tells|say|says|know|knows)( \\w+)?( that)? (it is|its|you are|youre) (a |an )?(ai|robot|bot)', 'ai or (a )?(human|person|real)', 'human or (an? )?(ai|bot|robot)', 'talking to (a |an )?(ai|bot|robot|machine)'), 3]]],
  ['person', [[w('(talk|speak|chat) (to|with) (a |an |the |your )?(human|person|someone|somebody|anyone|anybody|agent|sales|team|you guys|owner|manager|representative|real person)', '(someone|somebody|anyone|anybody|your team)( from your team)? (to )?call (me|us)', 'real (person|human|people)', 'call me(?! (when|if))', 'your (phone |contact )?number', 'contact (number|details)', 'contact (me|you|someone|sales|the team)', 'sales (team|rep)', 'representative', 'manager', 'insaan'), 3]]],
  // "What can you do?" alone is automation; "...for my business" is the business conversation.
  ['automate', [[w('automat\\w*', 'tasks', 'take over', 'handle (for me|everything)', 'kya kya kar\\w*'), 3], [w('(can|does|will) (it|you|deskavo) (answer|handle|reply)', 'what (will|can|would) (you|it) do', 'what (you|it) (will|can) do'), 2]]],
  ['different', [[w('chatbot', 'chat bot', 'different', 'difference', 'vs', 'versus', 'better than', 'compared?', 'answering service', 'call (center|centre)', 'like a bot', 'competitors?'), 2]]],
  ['who', [[w('who (is it|its|is this|uses?|it is|can use)( for)?', 'what (kind|type|types|kinds) of business(es)?', 'which business(es)?', 'for whom', 'kis ke liye', 'which industr\\w*', 'what industr\\w*'), 3]]],
  ['price', [[w('price', 'prices', 'pricing', 'cost', 'costs', 'how much', 'kitne', 'kitna', 'charge', 'charges', 'rate', 'rates', 'expensive', 'cheap', 'afford\\w*', 'pay', 'paid', 'budget', 'qeemat', 'paise', 'fee', 'fees', 'monthly'), 2]]],
  ['data', [[w('data', 'privacy', 'private', 'secure', 'security', 'safe', 'safety', 'store', 'stored', 'storage', 'pipeda', 'hipaa', 'gdpr', 'hack\\w*', 'leak\\w*', 'confidential', 'record', 'records', 'recording', 'recorded', 'transcripts?'), 2]]],
  ['followup', [[w('follow ?ups?', 'follow', 'track\\w*', 'assign\\w*', 'owner', 'due', 'manage leads?', 'overdue', 'pipeline'), 2]]],
  ['booking', [[w('appointments?', 'appoint\\w*', 'bookings?', 'book', 'schedule', 'scheduling', 'reservations?', 'reserve', 'slots?'), 2], [w('confirm\\w*'), 1]]],
  ['setup', [[w('set ?up', 'install\\w*', 'onboard\\w*', 'how long', 'configure', 'integrat\\w*', 'go live', 'start using', 'when can (i|we) start', 'how (soon|fast)', 'kitna time', 'take to start', 'implementation', 'ready'), 2]]],
  ['demo', [[w('(book|schedule|request|arrange|want|need|get|see) (a|the|my) (free )?demo'), 6], [w('demo', 'meeting', 'get started', 'sign ?up', 'how (do i|to|can i) (start|begin|join|buy|sign|get it)', 'buy', 'purchase', 'subscribe', 'what (should|do) (i|we) do (next|now)', 'whats next', 'next steps?'), 2]]],
  ['hours', [[w('hours?', 'night', 'nights', 'weekend', 'weekends', 'sunday', 'saturday', 'holiday', 'holidays', 'after hours', '24 ?7', '24', 'around the clock', 'late', 'closed', 'raat', 'always', 'anytime'), 1], [w('(emergency|urgent) calls?'), 2]]],
  ['channels', [[w('whatsapp', 'website', 'web', 'chat', 'channels?'), 1]]],
  ['catalog', [[w('catalog', 'catalogue', 'products?', 'services?', 'offer', 'offers', 'offering', 'sell', 'solutions?', 'packages?', 'plans?', 'options', 'kya kya', 'features'), 1], [w('what (do|does) you (offer|sell|have)'), 2]]],
  ['what', [[w('what is (deskavo|this|it)', 'whats (deskavo|this)', 'what (do|does) (you|deskavo|it) do', 'tell me about', 'about (deskavo|you|your company)', 'explain', 'how (does|do) (it|this|deskavo|you) work', 'deskavo', 'your company', 'kya (karta|karti) hai', 'kya hai', 'overview', 'introduce'), 1]]],
  ['thanks', [[w('thanks', 'thank you', 'thanku', 'thankyou', 'ty', 'tysm', 'cheers', 'shukriya', 'appreciate it', 'appreciated'), 1]]],
  // "How are you" outweighs a plain "hi", so "hi, how are you" gets the how-are-you answer.
  ['hello', [[w('how are you', 'how are ya', 'hw are you', 'how you doing', 'hows it going', 'how (do you do|have you been)', 'wass?up', 'whats up'), 1.5]]],
  ['hi', [[w('hi+', 'hey+', 'hiya', 'hel+o+', 'hola', 'yo', 'sup', 'good (morning|afternoon|evening)', 'my name is', '(as+)?sala+m', 'as+alam\\w*', 'salaam'), 1]]],
]
const ORDER = INTENTS.map(([id]) => id)

// Small talk, tried before everything but an emergency and goodbye. The first three also work in the middle of a booking.
const ANYWHERE = ['repeat', 'wait', 'hear']
const SMALL_TALK = [
  ['repeat', /^((sorry|pardon|please|can you|could you) )*(say (that|it) again|repeat( (that|it|yourself))?|come again|what did you say|what was that|one more time)( please)?$|^(what|huh|sorry|pardon( me)?|again)( please)?$/],
  ['wait', /^((ok|okay|please|just) )*(wait|hold on|hang on|(just )?(one|a) (second|sec|minute|moment)|give me a (second|sec|minute|moment))( please| (one|a) (second|sec|minute|moment|bit))*$/],
  ['hear', /\b(can|could|do) you hear me\b|^((hello|hey|hi) )*are you (still )?there\b/],
  ['meet', /\b(nice|good|great|pleased|lovely) to (meet|talk to|speak to|speak with|talk with) you\b/],
  ['notfine', /\b(im|i am|feeling) ((very|so|a bit|a little|really) )?(tired|sick|sad|stressed|unwell|not (so |very |really |feeling )?(good|well|great|fine|okay|ok))\b|\bbad day\b/],
  ['age', /\bhow old are you\b|\bdo you (ever )?(sleep|rest|eat|get tired|take (a )?breaks?)\b|\bare you tired\b/],
  ['joke', /\b(tell|know|say)\b.{0,12}\bjokes?\b|\bmake me laugh\b/],
  ['weather', /\bweather\b|\bis it (raining|snowing|sunny)\b/],
  ['from', /\bwhere (are|r) you from\b|\bwhere do you live\b/],
  ['slow', /\b(speak|talk|go) ((a bit|a little|more|very) )?(slow|slowly|slower)\b|\b(slow down|too fast)\b|\b(speak|talk) (up|loud|louder|loudly)\b|\bcant hear you\b/],
  ['simple', /\b(dont|do not|didnt|did not|cant) (understand|get (it|that|you)|follow)\b|\bconfus(ed|ing)\b|\bsimple words\b|\btoo complicated\b/],
  ['nobiz', /\b(dont|do not) (have|own|run) (a|any|my own) (business|company)\b|\b(im|i am) (just|only) (looking|browsing|testing|checking|trying)\b/],
  ['notinterested', /\bnot interested\b|\b(dont|do not) (need|want) (it|this|that|anything)\b|^(maybe|not) (later|now|right now)( thanks| thank you)?$/],
  ['askme', /\b(i have|ive got|i got|can i ask|may i ask)\b.{0,14}\bquestions?\b|\bwhat (should|can|could) i ask\b/],
  ['sendinfo', /\bsend (me )?.{0,16}\b(email|mail|details|info|information|brochure|link)\b|\bemail me (the )?(details|info|information|prices)\b/],
  ['bad', /\b(youre|you are|this is) ((so|very|really) )?(bad|stupid|dumb|useless|terrible|annoying|rude|boring|not (good|helpful|smart))\b/],
  ['compliment', /\b(youre|you are) ((so|very|really) )?(good|great|nice|smart|amazing|awesome|cool|funny|helpful|kind|the best)\b|\b(good job|well done)\b|\bi (love|like) you\b/],
]
const FEELING = /^((yeah|yes|oh|well|thanks|thank you) )*((im|i am|we are|its|it is) )?(doing )?((very|pretty|really|so|all) )?(good|fine|great|well|okay|ok|not bad|alright|excellent|amazing|fantastic|perfect)( today)?( (thanks|thank you|thank god|and you|and yourself|how about you|what about you|how are you|you|too))*$/
const SAYS_I = /\b(im|i am|we are|how about you|and you|what about you)\b/
const PRAISE = /^((oh|wow|ok|okay|well|that|this|it|thats|its|is|sounds|looks|very|really|so|pretty|quite) )*(interesting|nice|good|great|awesome|amazing|cool|perfect|helpful|impressive|wonderful|excellent|lovely)( (then|idea|thanks|to know|to hear))*$/

function smallTalk(ctx, t, best) {
  if (best.id === 'bye' || best.score >= 5 || (best.industry && SELF.test(t) && best.id === 'biz')) return null
  const open = ctx.awaiting && !['howareyou', 'interest', 'business'].includes(ctx.awaiting) // a question of ours waits for its answer
  if (FEELING.test(t) && (ctx.awaiting === 'howareyou' || (!open && SAYS_I.test(t)))) return ctx.biz ? 'fine-more' : 'fine'
  const found = SMALL_TALK.find(([, re]) => re.test(t))?.[0]
  if (found) return found
  return !open && PRAISE.test(t) && !ACK_ONLY.test(t) ? 'glad' : null
}

/** "We sell furniture", "I'm a freelancer": a business of a kind we have no own answer for. */
const RUNS = /^((so|well|um|uh|yeah|yes|ok|okay|actually|hi|hello) )*((i|we) (run|own|sell|offer|provide|manage|teach|make|do(?! not| you)|work (in|as|for|with)|(also )?have (a|an|my)|am (a|an)|are (a|an))|(im|were) (a|an)|(my|our) (business|company|work|job) is)\b(?!.*\b(question|questions|problem|issue|idea|customer|doubt|meeting)\b)/

function channelsIn(t) {
  const found = []
  if (PHONE.test(t)) found.push('phone')
  if (WEB.test(t)) found.push('website')
  if (WHATSAPP.test(t)) found.push('whatsapp')
  if (ALL.test(t) && !found.length) return ['phone', 'website', 'whatsapp']
  return found
}

const WHY = /\bwhy (should|would|do|must) (i|we)\b|\bconvince me\b/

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
  if (WHY.test(t)) scores.benefit = 3
  const ranked = [...ORDER.slice(0, ORDER.indexOf('automate') + 1), 'biz', 'benefit', ...ORDER.slice(ORDER.indexOf('automate') + 1)]
  let best = null
  for (const id of ranked) if (scores[id] > 0 && (!best || scores[id] > scores[best])) best = id
  return { id: best, score: best ? scores[best] : 0, industry }
}

// ── Booking (a demo: shown back, never saved) ──────────────────────────────────────────────────────
// Demo opening hours: Monday to Friday, 9 am to 5 pm, bookable up to three months ahead. Every
// weekday slot in hours is free (there is no real calendar behind the demo).

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const monthOf = (m) => ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m.slice(0, 3))
const WEEKDAY_RE = /\b(?:(?:this|next|coming)\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues?|wed|thu(?:rs?)?|fri|sat|weekend)\b/
const OPEN = 9
const CLOSE = 17
const AHEAD_DAYS = 92
// Closed on these days (month, day), on top of weekends: New Year, Canada Day, Christmas, Boxing Day.
const HOLIDAYS = [[0, 1], [6, 1], [11, 25], [11, 26]]
const closed = (d) => d.getDay() === 0 || d.getDay() === 6 || HOLIDAYS.some(([m, day]) => d.getMonth() === m && d.getDate() === day)
const nextOpen = (d) => {
  let x = addDays(d, 1)
  while (closed(x)) x = addDays(x, 1)
  return x
}

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / 864e5)
const realDate = (y, m, d) => {
  const x = new Date(y, m, d)
  return x.getMonth() === m && x.getDate() === d ? x : null
}
const ordinal = (n) => (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')
const dateText = (d) => `${DAY_NAMES[d.getDay()]}, ${d.getDate()} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`
const hourText = ({ h, m }) => `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
const whenText = (date, hour) => `${dateText(date)} at ${hourText(hour)}`
const altText = (alt) => (alt.date && alt.hour ? whenText(alt.date, alt.hour) : alt.date ? dateText(alt.date) : hourText(alt.hour))
const spell = (name) => name.toUpperCase().split(' ').map((part) => part.split('').join('-')).join(' ')

/** A day and a time of day in a message, relative to now. `bad` is a date that doesn't exist. */
export function parseWhen(raw, now) {
  const s = raw.toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1')
  const today = startOfDay(now)
  let date = null
  let bad = null
  const dm = s.match(new RegExp(`\\b(\\d{1,2})\\s+(?:of\\s+)?${MON}\\b(?:,?\\s+(\\d{4})\\b)?`))
  const md = !dm && s.match(new RegExp(`\\b${MON}\\s+(\\d{1,2})\\b(?:,?\\s+(\\d{4})\\b)?`))
  if (dm || md) {
    const [day, month, year] = dm ? [+dm[1], monthOf(dm[2]), dm[3]] : [+md[2], monthOf(md[1]), md[3]]
    let y = year ? +year : today.getFullYear()
    if (!year && realDate(y, month, day) && realDate(y, month, day) < today) y += 1 // "28 January": the next one
    date = realDate(y, month, day)
    if (!date) bad = { month: MONTH_NAMES[month], day }
  } else if (/\b(day after tomorrow|parso)\b/.test(s)) date = addDays(today, 2)
  else if (/\b(today|tonight|aaj)\b/.test(s)) date = today
  else if (/\b(tomorrow|tomorow|tommorow|tmrw|tmr|kal)\b/.test(s)) date = addDays(today, 1)
  else if (/\bnext week\b/.test(s)) date = addDays(today, ((8 - today.getDay()) % 7) || 7)
  else {
    const wd = s.match(WEEKDAY_RE)
    if (wd) {
      const target = wd[1] === 'weekend' ? 6 : DAY_NAMES.findIndex((n) => n.toLowerCase().startsWith(wd[1].slice(0, 3)))
      date = addDays(today, ((target - today.getDay() + 7) % 7) || 7)
    }
  }

  let hour = null
  const ap = s.match(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?=\W|$)/)
  const clock = !ap && s.match(/\b(\d{1,2}):(\d{2})\b/)
  const at = !ap && !clock && s.match(new RegExp(`\\b(?:at|around|by)\\s+(\\d{1,2})\\b(?!\\s*${MON})`))
  if (ap && +ap[1] >= 1 && +ap[1] <= 12) hour = { h: (+ap[1] % 12) + (ap[3].startsWith('p') ? 12 : 0), m: +(ap[2] ?? 0) }
  else if (clock && +clock[1] <= 23 && +clock[2] <= 59) hour = { h: +clock[1] < 8 ? +clock[1] + 12 : +clock[1], m: +clock[2] }
  else if (at && +at[1] >= 1 && +at[1] <= 12) hour = { h: +at[1] <= 7 ? +at[1] + 12 : +at[1], m: 0 }
  else if (/\b(noon|midday|lunch ?time)\b/.test(s)) hour = { h: 12, m: 0 }
  else if (/\bmorning\b/.test(s)) hour = { h: 10, m: 0 }
  else if (/\bafternoon\b/.test(s)) hour = { h: 14, m: 0 }
  else if (/\b(evening|after work)\b/.test(s)) hour = { h: 16, m: 0 }
  else if (/\b(night|tonight)\b/.test(s)) hour = { h: 20, m: 0 }
  return { date, hour, bad }
}

/** A phone number or email in a message: { value, kind } when it looks complete, { bad } when not. */
export function parseContact(raw) {
  const email = raw.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)*/)
  if (email) return /@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}$/i.test(email[0]) ? { value: email[0].toLowerCase(), kind: 'email' } : { bad: 'email' }
  const phone = raw.match(/\+?\d[\d\s().-]*\d/)
  if (!phone) return {}
  const digits = phone[0].replace(/\D/g, '')
  if (digits.length < 7) return {}
  const plus = phone[0].startsWith('+')
  const group = (d) => `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`
  if (!plus && digits.length === 10) return { value: group(digits), kind: 'phone' }
  if (!plus && digits.length === 11 && digits[0] === '1') return { value: `+1 ${group(digits.slice(1))}`, kind: 'phone' }
  if (!plus && digits.length === 11 && digits[0] === '0') return { value: `${digits.slice(0, 4)} ${digits.slice(4)}`, kind: 'phone' }
  if ((plus && digits.length >= 8 && digits.length <= 15) || (!plus && digits.length >= 12 && digits.length <= 13)) return { value: plus ? tidy(phone[0], 24) : `+${digits}`, kind: 'phone' }
  return { bad: 'phone' }
}

const SERVICE_RE = /\b((?:teeth |dental |deep |home |carpet |hair |car |first )?(?:cleaning|check ?-?up|consultation|filling|whitening|exam|haircut|hair ?cut|colou?r|manicure|pedicure|nails|facial|massage|viewing|showing|valuation|oil change|repair|tune ?-?up|inspection|table for \w+|table|reservation|quote|estimate|tour|fitting|pickup|visit|ai receptionist|demo))\b/i
const NAME_RE = /\b(?:my name is|my names|name is|i am|i'm|im|this is|call me)\s+([a-z][a-z'-]+(?:\s+[a-z][a-z'-]+)?)/i
const NOT_NAME = /^(a|an|the|not|looking|interested|here|fine|good|ok|okay|free|available|from|in|at|on|calling|running|booking|trying|going|yes|no|hi|hello|thanks|what|how|why|when|where|can|is|do|does)\b/i
const FILLER = /\b(uh+|um+|er+|hm+|well|so|okay|ok|yes|yeah|yep|no|nope|nah|actually|sorry|sure|its|it's|it is|is|my name is|my names|name is|i am|i'm|im|this is|call me|mera naam|naam|hai|name)\b/g

// Words that make a message a sentence, not a name ("i want to book").
const NOT_NAME_WORD = w('i', 'want', 'wanna', 'need', 'like', 'book', 'booking', 'appointment', 'to', 'for', 'please', 'can', 'you', 'me', 'the', 'and', 'what', 'how', 'deskavo', 'price', 'time', 'today', 'tomorrow')
const titleCase = (s) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase())
const tidy = (s, max = 60) => s.replace(/\s+/g, ' ').replace(/^[\s,.-]+|[\s,.?!-]+$/g, '').slice(0, max)

/** A name in a message: fillers ("uh", "my name is") dropped, spelled letters joined, two words at most. */
function nameFrom(raw) {
  if (/\d|@/.test(raw)) return null
  let s = raw.toLowerCase().replace(/[^a-z\s'-]/g, ' ').replace(FILLER, ' ').replace(/\s+/g, ' ').trim()
  if (/^([a-z] )+[a-z]$/.test(s)) s = s.replace(/ /g, '') // "u b a i d"
  if (!s || NOT_NAME.test(s) || NOT_NAME_WORD.test(s)) return null
  const words = s.split(' ').filter((x) => x.length > 1 || s.length === 1).slice(0, 2)
  return words.length && words.every((x) => x.length <= 20) ? titleCase(words.join(' ')) : null
}

function bookingDetails(raw) {
  const found = {}
  const service = raw.match(SERVICE_RE)
  if (service) found.service = tidy(service[1].toLowerCase()).replace(/^./, (c) => c.toUpperCase())
  const name = raw.match(NAME_RE)
  if (name && !NOT_NAME.test(name[1])) found.name = titleCase(tidy(name[1].toLowerCase(), 40))
  const contact = parseContact(raw)
  if (contact.value) Object.assign(found, { contact: contact.value, contactKind: contact.kind })
  return found
}

const NO = w('no', 'nope', 'nah', 'nahi', 'wrong', 'incorrect', 'not right', 'not correct', 'galat', 'change')
const STOP = w('cancel', 'stop', 'never ?mind', 'forget it', 'leave it', 'no thanks', 'not now')
const REASK = { 'book-service': 'book-service', 'book-time': 'book-time', 'book-name': 'book-name-ask', 'book-name-ok': 'book-name-check', 'book-contact': 'book-contact', 'book-contact-ok': 'book-contact-check', 'book-final': 'book-final' }

/** What to ask next, once the booking has moved on. */
function askNext(ctx, lead = []) {
  const b = ctx.booking
  const at = (awaiting, id) => ({ ctx: { ...ctx, awaiting }, ids: [...lead, id].filter(Boolean) })
  if (!b.service) return at('book-service', 'book-service')
  if (!b.time) return at('book-time', 'book-time')
  if (!b.name) return at('book-name', lead.includes('book-slot') ? null : 'book-name-ask')
  if (!b.nameOk) return at('book-name-ok', 'book-name-check')
  if (!b.contact) return at('book-contact', 'book-contact')
  if (!b.contactOk) return at('book-contact-ok', 'book-contact-check')
  return at('book-final', 'book-final')
}

/** The day and time: checked against the demo's calendar and hours before moving on. */
function timeTurn(ctx, raw, now) {
  const p = parseWhen(raw, now)
  if (!p.date && !p.hour && !p.bad) return null
  const b = { ...ctx.booking }
  delete b.alt
  const same = (id, extra = {}) => ({ ctx: { ...ctx, awaiting: 'book-time', booking: { ...b, ...extra } }, ids: [id] })
  if (p.bad) return same('book-baddate', { bad: p.bad })
  const date = p.date ?? b.day ?? null
  const hour = p.hour ?? b.hour ?? null
  if (date) {
    const ahead = daysBetween(now, date)
    if (ahead < 0 || (ahead === 0 && hour && hour.h <= now.getHours())) return same('book-past', { day: null, hour: p.hour ? null : b.hour })
    if (ahead > AHEAD_DAYS) return same('book-far', { day: null })
    if (closed(date)) {
      const line = date.getDay() === 0 || date.getDay() === 6 ? 'book-weekend' : 'book-holiday'
      const alt = { date: nextOpen(date), hour: hour && hour.h >= OPEN && hour.h < CLOSE ? hour : hour ? { h: hour.h < OPEN ? OPEN : CLOSE - 1, m: 0 } : null }
      return { ctx: { ...ctx, awaiting: 'book-alt', booking: { ...b, alt, altLine: line } }, ids: [line] }
    }
  }
  if (hour && (hour.h < OPEN || hour.h >= CLOSE)) {
    const alt = { date, hour: { h: hour.h < OPEN ? OPEN : CLOSE - 1, m: 0 } }
    return { ctx: { ...ctx, awaiting: 'book-alt', booking: { ...b, alt, altLine: 'book-late' } }, ids: ['book-late'] }
  }
  if (date && hour) {
    const booking = { ...b, time: whenText(date, hour), day: null, hour: null }
    return askNext({ ...ctx, booking }, booking.name ? [] : ['book-slot'])
  }
  return date ? same('book-hour', { day: date }) : same('book-day', { hour })
}

/** Yes to a suggested day or time: take it, then carry on (or ask for what is still missing). */
function takeAlt(ctx) {
  const { alt, ...b } = ctx.booking
  const date = alt.date ?? b.day
  const hour = alt.hour ?? b.hour
  if (date && hour) {
    const booking = { ...b, time: whenText(date, hour), day: null, hour: null }
    return askNext({ ...ctx, booking }, booking.name ? [] : ['book-slot'])
  }
  const booking = { ...b, day: date ?? null, hour: hour ?? null }
  return { ctx: { ...ctx, awaiting: 'book-time', booking }, ids: [date ? 'book-hour' : 'book-day'] }
}

function contactTurn(ctx, raw) {
  const c = parseContact(raw)
  if (c.value) return { ctx: { ...ctx, awaiting: 'book-contact-ok', booking: { ...ctx.booking, contact: c.value, contactKind: c.kind, contactOk: false } }, ids: ['book-contact-check'] }
  if (c.bad) return { ctx: { ...ctx, awaiting: 'book-contact' }, ids: [c.bad === 'email' ? 'book-email-bad' : 'book-contact-bad'] }
  return null
}

function bookingTurn(ctx, raw, t, now) {
  const step = ctx.awaiting
  const b = ctx.booking
  if (STOP.test(t)) return { ctx: { ...ctx, awaiting: null, booking: {} }, ids: ['book-stop'] }
  const yes = YES.test(t) && !NO.test(t)
  const no = NO.test(t)
  const again = (id = REASK[step] ?? b.altLine) => ({ ctx, ids: [id] })

  // A question in the middle of the booking: answer it, then ask again where we stopped.
  const asked = bestIntent(t)
  const question = asked.score >= 2 && !['booking', 'book-start', 'hours', 'catalog', 'calendar'].includes(asked.id)
  const middle = () => {
    const answer = handle({ ...ctx, awaiting: null }, raw, t, asked, now)
    return { ...answer, ids: [...answer.ids, REASK[step] ?? b.altLine], ctx: { ...answer.ctx, awaiting: step, booking: b } }
  }

  switch (step) {
    case 'book-service': {
      if (question) return middle()
      const said = tidy(raw.replace(/^(i want|i'd like|i would like|id like|book|a|an|my|it's|its|for|please|uh+|um+)\s+/gi, ''), 60)
      if (!said || ACK_ONLY.test(t)) return again()
      const found = bookingDetails(raw)
      const { timeSaid, ...rest } = b
      const service = found.service ?? said.toLowerCase()
      const booking = { ...rest, service: service[0].toUpperCase() + service.slice(1) }
      return timeTurn({ ...ctx, booking }, `${timeSaid ?? ''} ${raw}`, now) ?? askNext({ ...ctx, booking })
    }
    case 'book-time':
      return timeTurn(ctx, raw, now) ?? (question ? middle() : again(ACK_ONLY.test(t) ? 'book-time' : 'book-nodate'))
    case 'book-alt': {
      const other = timeTurn(ctx, raw, now) // a different day or time instead of the one suggested
      if (other) return other
      if (yes) return takeAlt(ctx)
      if (no) return { ctx: { ...ctx, awaiting: 'book-time', booking: { ...b, alt: null } }, ids: ['book-time'] }
      return question ? middle() : again()
    }
    case 'book-name': {
      if (question) return middle()
      const name = nameFrom(raw)
      if (!name) return again('book-name-again')
      return askNext({ ...ctx, booking: { ...b, name, nameOk: false } })
    }
    case 'book-name-ok': {
      if (yes) return askNext({ ...ctx, booking: { ...b, nameOk: true } })
      const name = nameFrom(raw.replace(/^\s*(no|nope|nah|nahi|wrong|not right)\b[\s,.]*/i, ''))
      if (name && name !== b.name) return askNext({ ...ctx, booking: { ...b, name, nameOk: false } })
      if (no) return { ctx: { ...ctx, awaiting: 'book-name', booking: { ...b, name: null } }, ids: ['book-name-spell'] }
      return question ? middle() : again()
    }
    case 'book-contact':
      return contactTurn(ctx, raw) ?? (question ? middle() : again('book-contact-again'))
    case 'book-contact-ok': {
      if (yes) return askNext({ ...ctx, booking: { ...b, contactOk: true } })
      const fixed = contactTurn(ctx, raw)
      if (fixed) return fixed
      if (no) return { ctx: { ...ctx, awaiting: 'book-contact', booking: { ...b, contact: null } }, ids: ['book-contact-fix'] }
      return question ? middle() : again()
    }
    case 'book-final': {
      if (yes) return { ctx: { ...ctx, awaiting: null, booking: {} }, ids: ['book-sent'], card: { service: b.service, time: b.time, name: b.name, contact: b.contact } }
      const clear = (keys, awaiting, id) => ({ ctx: { ...ctx, awaiting, booking: { ...b, ...Object.fromEntries(keys.map((k) => [k, null])) } }, ids: [id] })
      if (/\b(time|date|day|when)\b/.test(t)) return timeTurn({ ...ctx, booking: { ...b, time: null } }, raw, now) ?? clear(['time'], 'book-time', 'book-time')
      if (/\b(name|spelling)\b/.test(t)) return clear(['name', 'nameOk'], 'book-name', 'book-name-spell')
      if (/\b(number|phone|email|contact)\b/.test(t)) return contactTurn(ctx, raw) ?? clear(['contact', 'contactOk'], 'book-contact', 'book-contact-fix')
      if (/\b(service|appointment|booking)\b/.test(t)) return clear(['service'], 'book-service', 'book-service')
      if (no) return again('book-change')
      return question ? middle() : again()
    }
    default:
      return askNext(ctx)
  }
}

/** A booking starts: say it's a demo, take whatever the first message already gave, ask for the rest. */
function startBooking(ctx, raw, now, service = null) {
  const booking = bookingDetails(raw)
  if (service && !booking.service) booking.service = service[0].toUpperCase() + service.slice(1)
  if (booking.name) booking.nameOk = false
  const when = parseWhen(raw, now)
  const gaveTime = Boolean(when.date || when.hour || when.bad)
  // Without a service yet, a day or time given now waits until the service is known.
  if (gaveTime && !booking.service) booking.timeSaid = raw
  const started = { ...ctx, booking }
  const next = (gaveTime && booking.service && timeTurn({ ...started, awaiting: 'book-time' }, raw, now)) || askNext(started)
  return { ...next, ids: ['book-intro', ...next.ids] }
}

/** The request as it stands, for the voice call to show while the visitor answers. */
function draftOf(ctx) {
  if (!ctx.awaiting?.startsWith('book-')) return null
  const b = ctx.booking
  const time = b.alt ? `${altText(b.alt)} (suggested)` : b.time ?? (b.day ? dateText(b.day) : b.hour ? hourText(b.hour) : null)
  return { service: b.service ?? null, time, name: b.name ?? null, contact: b.contact ?? null }
}

// ── The conversation ───────────────────────────────────────────────────────────────────────────────

export const newConversation = () => ({ biz: null, bizLabel: null, told: null, askedPrice: false, channels: [], products: [], awaiting: null, booking: {}, misses: 0, offtopic: 0, last: ['greeting'] })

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
  const prices = ctx.askedPrice ? products.map((p) => `price-${p}`) : [] // they asked the price before the plan was known
  const next = { ...ctx, channels: all, products, askedPrice: false }
  return ctx.biz ? { ctx: { ...next, awaiting: 'idea' }, ids: [id, ...prices, 'idea-offer'] } : { ctx: { ...next, awaiting: 'business' }, ids: [id, ...prices, 'ask-business-next'] }
}

const withBiz = (ctx, industry, t) => (industry ? { ...ctx, biz: industry.key, bizLabel: industry.label(t) } : ctx)

/** A business is named: how Deskavo helps it, and the question about its problem. Named again: a worked example. */
function bizAnswer(ctx) {
  const key = ctx.biz ?? 'other'
  if (ctx.told === key) return { ctx, ids: [`example-${key}`] }
  return { ctx: { ...ctx, told: key, awaiting: 'problem' }, ids: [`biz-${key}`] }
}

const gaveDay = (raw, now) => Boolean(parseWhen(raw, now).date)

/** The next question after the problem, then after how they handle it today, up to the plan. */
function discover(ctx, t) {
  const heard = { ...ctx, misses: 0, offtopic: 0, channels: [...new Set([...ctx.channels, ...(ALL.test(t) && !NAMED.test(t) ? [] : channelsIn(t))])] }
  if (ctx.awaiting === 'problem') return { ctx: { ...heard, awaiting: 'now' }, ids: ['ask-now'] }
  if (!heard.channels.length) return { ctx: { ...heard, awaiting: 'channel' }, ids: ['ask-channel'] }
  return solution(heard)
}

/** What changes for this business, and the plan that fits (not said twice). */
function solution(ctx, channels = []) {
  const known = ctx.products.length && channels.every((c) => ctx.channels.includes(c))
  const rec = known ? { ctx: { ...ctx, awaiting: 'idea' }, ids: ['idea-offer'] } : recommend(ctx, channels)
  return ctx.biz ? { ...rec, ids: [`solve-${ctx.biz}`, ...rec.ids] } : rec
}

// While the agent is finding out about the business, a plain sentence is the answer to its question.
// These still get their own answer, and so does anything asked as a question.
const DETOUR = ['price', 'setupfee', 'expensive', 'discount', 'person', 'demo', 'book-start', 'bye', 'thanks', 'advice', 'emergency', 'card', 'rules', 'legal', 'address', 'yourname', 'pulse', 'notbuilt', 'idea', 'example', 'ai', 'soon', 'others', 'growth', 'guarantee', 'team-service']
const ASKING = /^(so |and |but |ok |okay |well |hey |hi )*(what|whats|how|who|when|where|why|which|can|could|do|does|did|is|are|will|would|should|kya|tell me|give me|show me|i want to know)\b/
const TOPIC = ['price', 'notbuilt', 'idea', 'example'] // "registration and prices" says what people ask about, it doesn't ask us
const answersUs = (ctx, raw, t, best) => {
  if (ctx.awaiting === 'problem' && industryFor(ctx.biz).options.some((o) => understand(o) === t)) return true
  return !raw.includes('?') && !ASKING.test(t) && (!DETOUR.includes(best.id) || (ctx.awaiting === 'problem' && TOPIC.includes(best.id)))
}

function handle(ctx, raw, t, best, now = new Date()) {
  const base = { ...ctx, misses: 0, offtopic: 0 }
  switch (best.id) {
    case 'biz':
      return bizAnswer(base.biz ? base : withBiz(base, best.industry, t))
    case 'benefit':
      return base.biz ? bizAnswer(base) : { ctx: { ...base, awaiting: 'business' }, ids: ['benefit'] }
    case 'who':
      return { ctx: { ...base, awaiting: 'business' }, ids: ['who'] }
    case 'whichplan':
      if (base.biz && base.channels.length) return recommend(base, [])
      return base.biz ? { ctx: { ...base, awaiting: 'channel' }, ids: ['ask-channel'] } : { ctx: { ...base, awaiting: 'business' }, ids: ['ask-business'] }
    case 'catalog':
      return { ctx: { ...base, awaiting: 'channel' }, ids: ['catalog'] }
    case 'growth':
      return { ctx: { ...base, awaiting: 'demo-time' }, ids: [/\b(how much|price|pricing|cost|costs|fee|fees|kitne|kitna)\b/.test(t) ? 'growth-price' : 'growth'] }
    case 'team-service':
      return { ctx: { ...base, awaiting: 'demo-time' }, ids: ['team-service'] }
    case 'price':
      if (base.last.includes('growth')) return { ctx: base, ids: ['growth-price'] }
      return base.products.length ? { ctx: base, ids: base.products.map((p) => `price-${p}`) } : { ctx: { ...base, askedPrice: true, awaiting: 'channel' }, ids: ['price'] }
    case 'example':
      return { ctx: base, ids: [`example-${base.biz ?? 'other'}`] }
    case 'idea':
      return { ctx: { ...base, awaiting: 'idea-look' }, ids: [`idea-${base.biz ?? 'other'}`] }
    case 'unified':
      return base.awaiting === 'channel' ? solution(base, channelsIn(t)) : recommend(base, channelsIn(t))
    case 'hello':
      return { ctx: { ...base, awaiting: base.awaiting ?? 'howareyou' }, ids: ['hello'] }
    case 'demo':
    case 'person':
      return { ctx: { ...base, awaiting: 'demo-time' }, ids: [best.id] }
    case 'book-start':
      return startBooking(base, raw, now)
    case 'booking':
    case 'calendar':
      return { ctx: { ...base, awaiting: 'try-book' }, ids: ['booking'] }
    default:
      return { ctx: base, ids: [best.id] }
  }
}

const YES = w('yes', 'yeah', 'yep', 'yup', 'sure', 'ok', 'okay', 'please', 'haan', 'han', 'ji', 'lets do it', 'go ahead', 'why not', 'of course', 'correct', 'right', 'thats right', 'perfect', 'works', 'that works', 'sounds good', 'send it', 'theek', 'thik', 'sahi')
// A short reply on its own ("ok", "hmm", "no"): never treated as a question outside Deskavo.
const ACK_ONLY = /^(ok|okay|k|kk|hm+|yes|yeah|yep|yup|sure|cool|nice|great|good|fine|alright|all right|got it|i see|oh|ah|wow|right|theek|theek hai|thik hai|acha|achha|accha|haan|han|ji|no|nope|nah|nahi|not really|maybe|later)( (ok|okay|then|sure|thanks|thank you|please|great|cool|hai))*$/
const MORE = /^(ok |okay |and |so )?(tell me more|more( info| information| details)?|go on|continue|elaborate|explain more|details|aur batao|what else|and then)\b/

const ideaTurn = (ctx, yes) => (yes ? { ctx: { ...ctx, awaiting: 'idea-look' }, ids: [`idea-${ctx.biz ?? 'other'}`] } : { ctx: { ...ctx, awaiting: 'demo-time' }, ids: ['demo-offer'] })
const CARD_DIGITS = /(?<![\d+])(?:\d[ -]?){14,19}(?!\d)/ // a card number typed or said: stopped before anything else reads it

/**
 * The agent's answer to one message. Returns the new memory, the line ids to say (in order), and
 * when a booking is complete, the demo card. `end` is true after goodbye.
 */
export function reply(ctx, raw, now = new Date()) {
  const t = understand(raw)
  const best = bestIntent(t)
  const finding = ctx.awaiting === 'problem' || ctx.awaiting === 'now'
  ctx = withBiz(ctx, best.industry && !finding && (SELF.test(t) || HELP.test(t) || ctx.awaiting === 'business') ? best.industry : null, t)
  const talk = smallTalk(ctx, t, best)
  let out

  if (CARD_DIGITS.test(raw)) out = { ctx, ids: ['card', ...(ctx.awaiting?.startsWith('book-') ? [REASK[ctx.awaiting] ?? ctx.booking.altLine] : [])] }
  else if (best.id === 'emergency' || best.id === 'nocontact') out = { ctx: { ...ctx, awaiting: null, booking: {} }, ids: [best.id] }
  else if (talk && (ANYWHERE.includes(talk) || !ctx.awaiting?.startsWith('book-'))) {
    // Our open question stays open, so the visitor can still answer it after the small talk.
    const next = ['fine', 'from'].includes(talk) && !ctx.biz ? 'business' : ['howareyou', 'interest'].includes(ctx.awaiting) || talk === 'notinterested' || talk === 'nobiz' ? null : ctx.awaiting
    out = { ctx: { ...ctx, misses: 0, offtopic: 0, awaiting: next }, ids: talk === 'repeat' ? ['repeat', ...ctx.last] : [talk] }
  }
  else if (ctx.awaiting?.startsWith('book-')) out = bookingTurn(ctx, raw, t, now)
  else if (finding && best.industry && best.industry.key !== ctx.biz && RUNS.test(t)) out = bizAnswer(withBiz({ ...ctx, channels: [], products: [] }, best.industry, t)) // another business than we thought
  else if (finding && answersUs(ctx, raw, t, best)) out = discover(ctx, t)
  else if (best.id === 'bye' || best.id === 'advice') out = handle(ctx, raw, t, best, now)
  else if (ACK_ONLY.test(t)) {
    // "ok", "yes", "no" answer the last question; with no question open, the agent just carries on.
    const yes = YES.test(t) && !NO.test(t)
    if (ctx.awaiting === 'try-book' && yes) out = startBooking(ctx, '', now)
    else if (ctx.awaiting === 'interest' && yes) out = handle(ctx, raw, t, { id: 'benefit' }, now)
    else if (ctx.awaiting === 'business' && yes) out = { ctx, ids: ['ask-business'] }
    else if (ctx.awaiting === 'channel' && yes) out = { ctx, ids: ['ask-channel'] }
    else if (ctx.awaiting === 'demo-time' && yes) out = { ctx, ids: ['demo-form'] }
    else if (ctx.awaiting === 'idea') out = ideaTurn(ctx, yes)
    else if (ctx.awaiting === 'idea-look') out = { ctx: { ...ctx, awaiting: 'demo-time' }, ids: [yes ? 'idea-yes' : 'demo-offer'] }
    else out = { ctx: { ...ctx, awaiting: null }, ids: ['ack'] }
  }
  // After "tap Request a demo" people say their name, number or a time: this demo keeps nothing, the form does.
  else if (ctx.awaiting === 'demo-time' && best.score < 2 && !raw.includes('?') && !ASKING.test(t) && !best.industry
    && (gaveDay(raw, now) || parseContact(raw).value || (t.split(' ').length <= 6 && nameFrom(raw)))) out = { ctx: { ...ctx, misses: 0, offtopic: 0 }, ids: ['demo-form'] }
  else if (ctx.awaiting === 'business' && (best.industry || (best.score < 2 && !ASKING.test(t) && !['hi', 'hello', 'thanks'].includes(best.id)))) {
    // The answer to "what kind of business?": a business we know, or one we don't (still helped).
    out = bizAnswer({ ...withBiz(ctx, best.industry ?? OTHER, t), misses: 0, offtopic: 0 })
  } else if (ctx.awaiting === 'channel' && channelsIn(t).length && best.score < 3) out = solution(ctx, channelsIn(t))
  else if (ctx.awaiting === 'channel' && best.score < 2 && !raw.includes('?') && !ASKING.test(t) && ctx.misses < 1) {
    out = { ctx: { ...ctx, misses: ctx.misses + 1 }, ids: ['ask-channel'] } // not a channel: ask once more
  } else if (ctx.told && !ctx.products.length && best.score < 2 && channelsIn(t).length && !raw.includes('?') && !ASKING.test(t)) out = solution(ctx, channelsIn(t))
  else if (ctx.products.length && best.score < 2 && channelsIn(t).length) {
    // A channel named again after the plan: a new one changes the plan, a known one gets more about it.
    out = channelsIn(t).every((c) => ctx.channels.includes(c)) ? { ctx, ids: [`more-${ctx.products[0]}`] } : recommend(ctx, channelsIn(t))
  } else if (ctx.awaiting === 'idea' && YES.test(t) && best.score < 3 && !channelsIn(t).length) out = ideaTurn(ctx, true)
  else if (ctx.awaiting === 'idea-look' && YES.test(t) && best.score < 3) out = { ctx: { ...ctx, awaiting: null }, ids: ['idea-yes'] }
  else if (ctx.awaiting === 'try-book' && YES.test(t) && best.score < 3) out = startBooking(ctx, '', now)
  else if (ctx.awaiting === 'interest' && YES.test(t) && best.score < 2) out = handle(ctx, raw, t, { id: 'benefit' }, now)
  else if (ctx.awaiting === 'try-book' && best.score < 2 && !DOMAIN.test(t)) {
    // The answer to "tell me what you'd like to book": that is the service.
    const service = tidy(raw, 60)
    const started = startBooking(ctx, raw, now)
    out = started.ctx.booking.service || !service ? started : startBooking({ ...ctx }, `${raw}`, now, service)
  }
  else if (ctx.channels.length && channelsIn(t).length && w('also', 'and', 'too', 'bhi', 'both', 'plus', 'as well').test(t) && best.score < 3) {
    out = recommend(ctx, channelsIn(t)) // "and WhatsApp too?" after a suggestion
  } else if (RUNS.test(t) && best.score < 2 && !raw.includes('?')) out = bizAnswer({ ...withBiz(ctx, OTHER, t), misses: 0, offtopic: 0 })
  else if (MORE.test(t) && t.split(' ').length <= 4) {
    const product = ctx.products[0]
    out = { ctx, ids: [product ? `more-${product}` : ctx.biz ? `example-${ctx.biz}` : 'what-more'] }
  } else if (best.id) out = handle(ctx, raw, t, best, now)
  else if (DOMAIN.test(t)) {
    const misses = ctx.misses + 1
    out = { ctx: { ...ctx, misses, awaiting: misses >= 2 ? 'interest' : null }, ids: [misses >= 2 ? 'unclear2' : 'unclear'] }
  } else {
    const offtopic = ctx.offtopic + 1
    out = { ctx: { ...ctx, offtopic, awaiting: offtopic >= 3 ? null : 'interest' }, ids: [offtopic >= 3 ? 'offtopic-again' : 'offtopic'] }
  }

  out.ctx = { ...out.ctx, last: out.ids.filter((id) => id !== 'repeat') } // "say that again"
  const memory = out.ctx
  return { ...out, text: out.ids.map((id) => chatText(id, memory)).join(' '), chips: chipsFor(out), end: out.ids.includes('bye') || out.ids.includes('nocontact'), draft: draftOf(memory) }
}

/** The chat's opening message. */
export const greeting = () => ({ ctx: newConversation(), ids: ['greeting'], text: chatText('greeting'), chips: CHIPS.start })

// Tap-to-answer buttons under the agent's last message (the voice call shows them without a microphone).
export const CHIPS = {
  start: ['What can you do for my business?', 'How much is it?', 'Book an appointment', 'Talk to a person'],
  business: ['Clinic', 'Salon', 'Restaurant', 'Construction', 'Real estate', 'Auto shop', 'Sports academy', 'Other'],
  now: ['Someone answers', 'It goes to voicemail', 'We often miss them'],
  channel: ['Phone', 'Website', 'WhatsApp', 'All of them'],
  unclear: ['What it does for my business', 'Prices', 'Bookings', 'WhatsApp and website'],
  confirm: ['Yes', 'No'],
}
const YES_NO_STEPS = ['idea', 'idea-look', 'book-alt', 'book-name-ok', 'book-contact-ok', 'book-final']
function chipsFor({ ctx, ids }) {
  if (ctx.awaiting === 'business') return CHIPS.business
  if (ctx.awaiting === 'problem') return industryFor(ctx.biz).options
  if (ctx.awaiting === 'now') return CHIPS.now
  if (ctx.awaiting === 'channel') return CHIPS.channel
  if (YES_NO_STEPS.includes(ctx.awaiting)) return CHIPS.confirm
  if (ids.includes('unclear') || ids.includes('offtopic')) return CHIPS.unclear
  return []
}
