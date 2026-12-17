// What the live Deskavo assistant (on Deskavo's own public pages) knows. Prices and limits are read
// from PLANS, so they never drift from the pricing page. The rest repeats the site's own wording
// (landing, solutions and pricing pages): keep it in step when that wording changes, and never add
// the private founding-client offer, discounts or anything the site does not say.
import { PLANS, SOLUTIONS, formatCad, setupText } from './plans.js'
import { SITE_ASSISTANT } from './demo.js'
import * as LANDING from './siteCopy/landing.js'
import { PRODUCTS } from './siteCopy/solutions.js'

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

/** The one line about a plan that both the assistant and the website agent use. */
function planLine(p) {
  const f = PLAN_FACTS[p.code] ?? {}
  const soon = p.comingSoon ? ' Coming soon: it cannot be ordered yet.' : ''
  return `${p.name}: ${formatCad(p.monthlyCents)}/month, ${setupText(p)}. Included: ${p.limitsText}. ${f.does ?? ''} At the monthly limit: ${f.atLimit ?? 'the team is told.'}${soon}`
}

/**
 * Deskavo's knowledge as separate items for the website agent's search (docs/agent.md, step 2):
 * { source, kind, title, text, url }. source is a stable key, so an item keeps its identity when its
 * wording changes. Prices come from PLANS, like the pricing page. url is the page to show with it.
 */
export function siteKnowledgeItems() {
  const solution = Object.fromEntries(SOLUTIONS.map((s) => [s.planCode, `/solutions/${s.slug}`]))
  const plans = PLANS.map((p) => ({ source: `plan:${p.code}`, kind: 'plan', title: p.name, text: planLine(p), url: solution[p.code] ?? '/pricing' }))
  const overview = {
    source: 'pricing:overview',
    kind: 'plan',
    title: 'Plans and prices',
    text: `Deskavo's plans (prices in CAD, before tax): ${PLANS.map((p) => `${p.name} ${formatCad(p.monthlyCents)}/month${p.comingSoon ? ' (coming soon)' : ''}`).join('; ')}.`,
    url: '/pricing',
  }
  const general = GENERAL.map((text, i) => ({ source: `about:${i + 1}`, kind: 'about', title: 'About Deskavo', text, url: '/subscriptions' }))
  const faqs = SITE_ASSISTANT.faqs.map((f, i) => ({ source: `faq:${i + 1}`, kind: 'faq', title: f.question, text: `${f.question} ${f.answer}`, url: null }))
  return [overview, ...plans, ...general, ...faqs, ...pageItems()]
}

// ---------- The website's own pages, word for word (siteCopy/*.js, the same text the pages show) ----------

const planBy = Object.fromEntries(PLANS.map((p) => [p.code, p]))
const listText = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '')
const sentence = (s) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`)

/** Fills {placeholders} in the solutions wording from a plan, as the product pages do. */
function fillFor(plan) {
  const values = { ...plan.allowances, setup: setupText(plan), atLimit: LANDING.AT_LIMIT[plan.code] }
  return (text) => text.replace(/\{(\w+)\}/g, (_, key) => {
    const value = values[key] ?? ''
    return typeof value === 'number' ? value.toLocaleString('en-CA') : value
  })
}

/**
 * Every public page as passages: the landing page sections, the product pages, the pricing
 * comparison and both FAQs. Sources are stable keys (page:*, product:*, policy:*, faq:site:*).
 */
function pageItems() {
  const L = LANDING
  const item = (source, kind, title, text, url) => ({ source, kind, title, text: text.replace(/\s+/g, ' ').trim(), url })
  const live = listText(PLANS.filter((p) => !p.comingSoon).map((p) => p.name))
  const soon = listText(PLANS.filter((p) => p.comingSoon).map((p) => p.name))

  const items = [
    item('page:home', 'page', 'What Deskavo does', `${L.HERO.eyebrow}. ${L.HERO.headline} ${L.HERO.offer} ${L.AGENTS_INTRO.headline} ${L.AGENTS_INTRO.sub} ${L.PROMISE.text} ${L.PROMISE.fade} ${L.PROMISE.for}.`, '/subscriptions'),
    item('page:how', 'page', 'How Deskavo works, step by step', `${L.HOW.headline} ${L.HOW.sub} ${L.HOW.steps.map((s, i) => `Step ${i + 1}, ${s.title}: ${sentence(s.text)} (${s.agents.map((c) => planBy[c]?.name).filter(Boolean).join(', ')})`).join(' ')}`, '/subscriptions#how'),
    item('page:agents', 'page', 'Deskavo’s eight assistants', `${L.AGENTS_INTRO.headline} ${L.AGENTS.map((a) => `${planBy[a.code].name}${planBy[a.code].comingSoon ? ' (coming soon)' : ' (available now)'}: ${a.lead} ${a.text}`).join(' ')}`, '/subscriptions#agents'),
    item('page:dashboard', 'page', 'One dashboard for every business', `${L.BUSINESSES_INTRO.headline} ${L.BUSINESSES_INTRO.sub} ${L.GROWTH.headline} ${L.GROWTH.sub} ${L.GROWTH.stats.map((s) => `${s.value} ${s.label}`).join('; ')}.`, '/subscriptions#businesses'),
    item('page:why', 'page', 'Why choose Deskavo', `${L.WHY_INTRO.lead} ${L.WHY_INTRO.headline}. ${L.WHY_POINTS.map((w) => `${w.lead} ${w.text}`).join(' ')}`, '/subscriptions#why'),
    item('page:industries', 'page', 'Industries Deskavo works with', `${L.INDUSTRIES.headline} ${L.INDUSTRIES.sub} ${L.INDUSTRIES.items.map((i) => `${i.name}: ${i.use.toLowerCase()}`).join('; ')}. ${L.INDUSTRIES.note}`, '/subscriptions#industries'),
    item('page:demos', 'page', 'Try the demos', `${L.DEMOS.headline} ${L.DEMOS.sub} ${Object.entries(L.DEMOS.items).map(([slug, t]) => `${SOLUTIONS.find((s) => s.slug === slug) ? planBy[SOLUTIONS.find((s) => s.slug === slug).planCode].name : slug} demo: ${t}`).join(' ')} ${L.DEMO_CTA.text}`, '/demos'),
    item('page:compare', 'plan', 'Which plan does what', `${L.COMPARE.text} ${L.COMPARE.features.map(([what, codes]) => `${what}: ${listText(codes.map((c) => planBy[c].name))}`).join('. ')}. In every plan: ${L.COMPARE.every.toLowerCase()}. Available now: ${live}. Coming soon: ${soon}. ${L.PRICING_CTA.title} ${L.PRICING_CTA.text}`, '/pricing'),
    item('page:limits', 'plan', 'Usage limits and what happens at the limit', `${L.LIMITS_INTRO.text} ${PLANS.map((pl) => `${pl.name}: ${L.AT_LIMIT[pl.code]}`).join(' ')}`, '/pricing'),
    ...L.TRUST.groups.map((g) => item(`policy:${g.id}`, 'policy', g.title, `${g.points.join(' ')}${g.id === 'your-data' ? ` ${L.FOOTER.privacy}` : ''}${g.id === 'support' ? ` ${L.FOOTER.contact}` : ''}`, `/trust#${g.id}`)),
    item('page:demo-request', 'page', 'Request a demo', `${L.FORM_COPY.title}: ${L.FORM_COPY.text} ${L.DEMO_CTA.text}`, '/demo'),
    ...L.FAQ.items.map((f, i) => item(`faq:site:${i + 1}`, 'faq', f.q, `${f.q} ${f.a.replace('{live}', live)}`, '/subscriptions#faq')),
  ]

  for (const s of SOLUTIONS) {
    const plan = planBy[s.planCode]
    const page = PRODUCTS[s.slug]
    if (!plan || !page) continue
    const fill = fillFor(plan)
    const url = `/solutions/${s.slug}`
    items.push(
      item(`product:${s.slug}:does`, 'page', `${plan.name}: what it does and never does`, `${plan.name}. ${page.lead} What it does: ${page.does.map(fill).join('; ')}. What it never does: ${page.never.map(fill).join('; ')}.`, url),
      item(`product:${s.slug}:how`, 'page', `${plan.name}: how it works`, page.how.map((h, i) => `${i + 1}. ${h.title}: ${sentence(fill(h.text))}`).join(' '), url),
      item(`product:${s.slug}:setup`, 'page', `${plan.name}: setup, integration and training`, `${plan.name} setup: ${setupText(plan)}. We set it up with you. You approve every word before it goes live. ${page.services.map((x) => `${x.title}: ${sentence(fill(x.text))}`).join(' ')}`, url),
      ...page.faqs.map((f, i) => item(`product:${s.slug}:faq:${i + 1}`, 'faq', `${plan.name}: ${fill(f.q)}`, `${plan.name}: ${fill(f.q)} ${fill(f.a)}`, url)),
    )
  }
  return items
}

/** The knowledge block for the assistant's instructions: stable text, so it can be cached. */
export function siteKnowledgeText() {
  const plans = PLANS.map((p) => `- ${planLine(p)}`)
  const faqs = SITE_ASSISTANT.faqs.map((f) => `- Q: ${f.question} A: ${f.answer}`)
  return [`About Deskavo:\n${GENERAL.map((g) => `- ${g}`).join('\n')}`, `Plans (prices in CAD, before tax):\n${plans.join('\n')}`, `Approved answers:\n${faqs.join('\n')}`].join('\n\n')
}
