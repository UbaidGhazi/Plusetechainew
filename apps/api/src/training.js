// How Deskavo's agents sell, and what they know about each kind of business (the CEO's training notes,
// Dec 2026). One place for all three: the phone receptionist (voice/receptionist.js), and the chat on
// the website and on Deskavo's WhatsApp number (agent/graph.js). A change here reaches all of them.
//
// today: only what the live plans do (packages/shared PLANS and the approved website knowledge).
// ideas: things Deskavo has not built. The agent may raise them as ideas for the team to look at,
//        never as something Deskavo does. When one is built, move it to "today".

export const INDUSTRIES = Object.freeze([
  {
    name: 'Construction and trades',
    key: 'construction',
    words: /\b(construction|contract(?:or|ing)s?|contractors|home builders?|plumb(?:er|ers|ing)|electricians?|roof(?:er|ers|ing)|hvac|landscap(?:er|ers|ing)|renovations?|handym[ae]n|trades(?:man|men|people)?|plombiers?|électriciens?)\b/i,
    ask: 'Are you mainly losing new quote requests, or calls from existing customers?',
    today: 'answers calls while the crew is on site, takes the job details and a callback number, and gives your team one list of enquiries to follow up',
    ideas: 'project photos over WhatsApp, a structured job brief for estimators, site-visit scheduling, following up on outstanding quotes',
  },
  {
    name: 'Restaurants and nightlife',
    key: 'restaurants',
    words: /\b(restaurants?|caf[eé]s?|coffee shops?|nightclubs?|pubs?|pizzerias?|diners?|bistros?|catering)\b/i,
    ask: 'Are you looking for more dining reservations, event bookings, or private parties?',
    today: 'answers calls and website questions in busy hours, and takes reservation and group requests for your staff to confirm',
    ideas: 'event promotion, reservation reminders, campaigns to bring back past customers who agreed to be contacted',
  },
  {
    name: 'Football and sports academies',
    key: 'academies',
    words: /\b(academy|academies|(?:football|soccer|sports?|tennis|swim(?:ming)?) (?:clubs?|schools?)|académies?|clubs? (?:de foot(?:ball)?|sportifs?))\b/i,
    ask: 'What do parents ask about most: programmes, registration, or trials?',
    today: 'answers common programme questions from your approved answers, and passes registration and trial enquiries to your staff',
    ideas: 'parent self-service, attendance insights, player development reports, renewal reminders, trial tracking',
  },
  {
    name: 'Healthcare and clinics',
    key: 'clinics',
    words: /\b(clinics?|dental|dentists?|doctors?|physio(?:therapy|therapists?)?|chiropract(?:or|ors|ic)|medical (?:office|practice)s?|health ?care|optometrists?|cliniques?|dentistes?)\b/i,
    ask: 'Is it mostly appointment requests, or general questions?',
    today: 'answers general questions and takes appointment requests for your staff to confirm; clinical questions always go to qualified staff',
    ideas: 'appointment reminders, new-patient intake forms',
  },
  {
    name: 'Real estate',
    key: 'real-estate',
    words: /\b(real estate|realtors?|realty|brokerages?|property management|immobili(?:er|ère))\b/i,
    ask: 'Do most of your enquiries come by phone, from your website, or on WhatsApp?',
    today: "captures property enquiries with the person's details, and gives each one an owner and a due time in the Deskavo inbox",
    ideas: 'lead nurturing, matching buyers to properties, viewing scheduling, connecting to your own CRM',
  },
  {
    name: 'Retail and online shops',
    key: 'retail',
    words: /\b(retail(?:er|ers)?|(?:online|clothing|shoe|gift|grocery) (?:shops?|stores?)|e-?commerce|boutiques?)\b/i,
    ask: 'What do customers ask about most: products, orders, or opening hours?',
    today: 'answers product questions from your approved answers, and passes order questions to your team',
    ideas: 'abandoned-cart recovery, product recommendations from your stock, looking up orders',
  },
])

export const industriesForCall = () =>
  INDUSTRIES.map((i) => `- ${i.name}. Good first question: "${i.ask}" Deskavo today: ${i.today}. Ideas for our team to look at, not built: ${i.ideas}.`).join('\n')

/** Any business that is not on the list. */
const ANY_BUSINESS = {
  key: 'any',
  name: 'your business',
  ask: 'Where are you losing customers or time today: missed calls, website questions, or WhatsApp messages?',
  today: 'captures website, phone and WhatsApp inquiries in one place, and gives your team one list of leads to follow up',
  ideas: null,
}

// How a sale goes. The phone agent's prompt and the chat agent's prompt both use these exact lines.
export const SELLING = Object.freeze({
  role: 'You are a business consultant, not an order taker: sell the business result first, the technology second.',
  learn: 'Learn what the business does, then where it is losing customers, money or time, then how the team handles it now: one of these per reply, skipping what they have already told you.',
  noPromises: 'Never promise numbers or results, and never say they will "never miss", "always catch" or "get every" call or lead: say "fewer missed" or "helps you".',
  notBuilt: 'say plainly it is not a ready feature today, that our team can look at it',
  neverSay: 'Never say we do it, can build it, when, or for how much.',
  expensive: 'do not argue and never offer a discount. Say what the plan covers, mention a smaller live plan if one fits, and offer the free demo.',
})
/** Promises no agent may make, checked in the chat's answers. */
export const OVERPROMISE = /\b(never miss|always catch|(?:get|catch|capture) every (?:call|lead|customer|inquiry|enquiry))\b/i

/** The kind of business a message names, or null. */
export const industryIn = (text) => INDUSTRIES.find((i) => i.words.test(text)) ?? null

const OTHER_BUSINESS = /\b(business|company|shop|store|bakery|salon|spa|agency|firm|garage|studio|school|hotel|entreprise|magasin)\b/i
const OWNER = /\b(?:i|we)(?:'m|'re| am| are)?\s+(?:run|own|manage|operate|have|in|a|an)\b(?!.{0,40}\byour\b)|\b(?:my|our) (?:\w+ ){0,2}(?:business|company|shop|store|clinic|restaurant|academy|salon|agency)\b|\b(?:j'ai|je g[èe]re|nous avons|nous sommes)\b/i
const PROBLEM = /\b(?:i|we|my|our)\b.{0,40}\b(?:miss|missing|misses|lose|losing|loses|can't (?:answer|keep up)|too busy)\b.{0,40}\b(?:calls?|leads?|customers?|clients?|messages?|bookings?|reservations?|jobs?|sales?|in?quir(?:y|ies)|enquir(?:y|ies)|phones?)\b/i
const HOW_HELP = /\b(?:can|could|how (?:can|could|do|does|would)) (?:you|deskavo|it|this) help\b/i
const ASKING = /\?\s*$|^\s*(?:tell me|show me|explain|what|how|why|when|where|who|which|is|are|do|does|did|can|could|will|would|should|quel|quelle|comment|pourquoi|combien|est-ce)\b/i

// "prices please", "demo": asking for something, with no question mark.
const TOPIC = /\b(prices?|pricing|costs?|plans?|packages?|fees?|set ?up|demo|features?|support|security|privacy|refunds?|cancel|integrat\w*|contracts?)\b/i
export const isQuestion = (text) => ASKING.test(text) || (TOPIC.test(text) && text.trim().split(/\s+/).length <= 5)

/** True when the visitor tells us about their own business or its problem, rather than asking a question. */
export function tellsAboutBusiness(text) {
  const t = text.replace(/[’‘]/g, "'").trim()
  const industry = industryIn(t)
  if (HOW_HELP.test(t)) return Boolean(industry || OTHER_BUSINESS.test(t))
  if (ASKING.test(t)) return false
  if (PROBLEM.test(t)) return true
  if (industry && t.split(/\s+/).length <= 4) return true // "a dental clinic", answering our question
  return OWNER.test(t) && Boolean(industry || OTHER_BUSINESS.test(t))
}

/** True when a text brings up one of the "not built" ideas for this kind of business. */
export function mentionsIdeas(key, text) {
  const i = INDUSTRIES.find((x) => x.key === key)
  if (!i) return false
  const known = `${i.name} ${i.ask} ${i.today}`.toLowerCase()
  const own = i.ideas.toLowerCase().match(/[a-z]{6,}/g).filter((w) => !known.includes(w))
  return own.some((w) => text.toLowerCase().includes(w))
}

/** True when a question asks for one of those ideas by name ("do you send appointment reminders?"): every main word of it. */
export function asksForIdea(key, text) {
  const t = text.toLowerCase()
  return (INDUSTRIES.find((x) => x.key === key)?.ideas.toLowerCase().split(', ') ?? []).some((idea) => {
    const main = idea.match(/[a-z]{5,}/g) ?? []
    return main.length > 1 && main.every((w) => t.includes(w.slice(0, 5)))
  })
}
export const NOT_BUILT = 'That is not a ready feature today, but our team can look at it. A free demo is a good place to talk it through.'

/**
 * The training on one kind of business (its key, or 'any') as a passage the chat agent can cite.
 * asked: the first question was already asked, so the next step is the demo.
 */
export function trainingPassage(key, asked = false) {
  const i = INDUSTRIES.find((x) => x.key === key) ?? ANY_BUSINESS
  return {
    source: `training:${i.key}`,
    kind: 'about',
    title: i === ANY_BUSINESS ? 'Your business' : i.name,
    body: `Deskavo today: ${i.today}. Good first question: "${i.ask}"${i.ideas ? ` Not built, only ideas our team could look at: ${i.ideas}.` : ''}`,
    // What the agent says itself when no AI writes the reply.
    say: asked ? 'Thanks, that helps. In a free demo our team can show you how this would work for your business and which plan fits it.' : `For ${i === ANY_BUSINESS ? i.name : i.name[0].toLowerCase() + i.name.slice(1)}, Deskavo ${i.today}. ${i.ask}`,
    url: null,
    wordMatch: true,
  }
}
