import { PLANS, formatCad, setupText, SOLUTIONS } from '@pulse/shared'

// The plan advisor (docs/agent.md, step 4). A few short questions, then the plan that fits, with its
// price and limits read from PLANS (the pricing page's list), never written here. No AI: the same
// answers always give the same recommendation.
//
//   wantsAdvice(text)                  -> true for "Which plan is right for me?"
//   advise(text, advisor, locale)      -> { reply, advisor } or null when the message is not an answer
//                                         to the advisor's question (the visitor asked something else)
//
// advisor (saved with the chat between turns): { step: 'channels' | 'calls' | 'chats', channels, calls, chats }

const plan = (code) => PLANS.find((p) => p.code === code)
const pageFor = (code) => {
  const s = SOLUTIONS.find((x) => x.planCode === code)
  return s ? `/solutions/${s.slug}` : '/pricing'
}

const WANTS = /\b(which|what) (plan|package|option|product)s?\b.{0,40}\b(right|best|fit|fits|suit|suits|need|should|for me|for us|for my|for our)\b|\b(recommend|suggest)\b.{0,20}\b(plan|package|something)\b|\bhelp me (choose|pick|decide)\b|\b(not sure|unsure) which (plan|package)\b|\b(quel|quelle) (forfait|offre)\b.{0,40}\b(pour moi|pour nous|me convient|choisir|adapt)|\b(conseiller|recommander) un forfait\b/i

export const wantsAdvice = (text) => WANTS.test(text)

const CHANNELS = [
  ['phone', /\b(phones?|calls?|calling|telephone|voice|receptionist|t[ée]l[ée]phone|appels?)\b/i],
  ['website', /\b(web ?site|site|web|chat|chats|online form|forms?|site web|clavardage)\b/i],
  ['whatsapp', /\bwhats ?app\b/i],
]
const OTHER = /\b(reviews?|google reviews?|booking page|social|instagram|facebook|posts?|content|avis|réseaux)\b/i
const NOT_SURE = /\b(not sure|no idea|don'?t know|dunno|unsure|no clue|je ne sais pas|aucune idée|pas sûr)\b/i
const NONE = /^\s*(none|zero|no|nope|aucun|aucune|non)\b/i
const QUESTION = /\?\s*$|^\s*(what|how|why|when|where|who|is|are|do|does|can|could|will|qu|comment|pourquoi|combien|est-ce)\b/i

const t = (locale, en, fr) => (locale === 'fr' ? fr : en)

function parseNumber(text) {
  if (NONE.test(text)) return 0
  const m = text.replace(/(\d),(\d{3})/g, '$1$2').match(/\d+/)
  return m ? Number(m[0]) : null
}

function ask(step, locale) {
  const text = {
    channels: t(locale, 'Happy to help you choose. Where do your customers reach you most: phone calls, your website, or WhatsApp? You can name more than one.', 'Avec plaisir. Où vos clients vous joignent-ils le plus : par téléphone, sur votre site web ou sur WhatsApp ? Vous pouvez en nommer plusieurs.'),
    calls: t(locale, 'About how many minutes of phone calls do you get a month? A rough number is fine, or say "not sure".', 'Environ combien de minutes d’appels recevez-vous par mois ? Un chiffre approximatif suffit, ou dites « je ne sais pas ».'),
    chats: t(locale, 'About how many website chats or form messages a month? A rough number is fine, or say "not sure".', 'Environ combien de conversations ou de messages de formulaire sur votre site par mois ? Un chiffre approximatif suffit, ou dites « je ne sais pas ».'),
  }[step]
  return { kind: 'advisor_question', text, action: null, link: null, sources: [], by: 'advisor' }
}

const nextStep = (a) => (a.channels.includes('phone') && a.calls === undefined ? 'calls' : a.channels.includes('website') && a.chats === undefined ? 'chats' : null)

const priceOf = (p, locale) => `${formatCad(p.monthlyCents)}/${t(locale, 'month', 'mois')}, ${setupText(p)}`

/** The plan(s) for the visitor's answers, and the reply that explains them. */
export function recommend({ channels, calls = null, chats = null }, locale = 'en') {
  const phone = channels.includes('phone')
  const web = channels.includes('website')
  const whatsapp = channels.includes('whatsapp')
  const main = phone && web ? 'phone_web_lead_desk' : phone ? 'ai_receptionist' : web ? 'website_lead_desk' : whatsapp ? 'whatsapp_lead_desk_care' : null
  const codes = [main, ...(whatsapp && main !== 'whatsapp_lead_desk_care' ? ['whatsapp_lead_desk_care'] : [])].filter(Boolean)
  const p = plan(main)
  const lines = []
  const covers = [phone && t(locale, 'your phone calls', 'vos appels'), web && t(locale, 'your website chat', 'le clavardage de votre site'), !phone && !web && whatsapp && t(locale, 'your WhatsApp messages', 'vos messages WhatsApp')].filter(Boolean).join(t(locale, ' and ', ' et '))
  lines.push(t(locale, `Based on what you told me, the ${p.name} fits: it handles ${covers}. ${priceOf(p, locale)}. Included: ${p.limitsText}.`, `D’après vos réponses, le forfait ${p.name} convient : il s’occupe de ${covers}. ${priceOf(p, locale)}. Inclus (en anglais) : ${p.limitsText}.`))
  if (main === 'phone_web_lead_desk') {
    const apart = plan('ai_receptionist').monthlyCents + plan('website_lead_desk').monthlyCents
    lines.push(t(locale, `That is less than the AI Receptionist and the Website Lead Desk taken separately (${formatCad(apart)}/month together).`, `C’est moins que l’AI Receptionist et le Website Lead Desk pris séparément (${formatCad(apart)}/mois ensemble).`))
  }
  const over = []
  if (calls && p.allowances.voiceMinutes && calls > p.allowances.voiceMinutes) over.push(t(locale, `about ${calls} call minutes, more than the ${p.allowances.voiceMinutes} included`, `environ ${calls} minutes d’appels, plus que les ${p.allowances.voiceMinutes} incluses`))
  if (chats && p.allowances.chatSessions && chats > p.allowances.chatSessions) over.push(t(locale, `about ${chats} chats, more than the ${p.allowances.chatSessions} included`, `environ ${chats} conversations, plus que les ${p.allowances.chatSessions} incluses`))
  if (over.length) lines.push(t(locale, `You mentioned ${over.join(' and ')}. The team will go through the options with you in the demo.`, `Vous avez mentionné ${over.join(' et ')}. L’équipe verra les options avec vous pendant la démo.`))
  if (codes.includes('whatsapp_lead_desk_care') && main !== 'whatsapp_lead_desk_care') {
    const w = plan('whatsapp_lead_desk_care')
    lines.push(t(locale, `For WhatsApp, the ${w.name} can be added: ${priceOf(w, locale)}.`, `Pour WhatsApp, le ${w.name} peut s’ajouter : ${priceOf(w, locale)}.`))
  }
  lines.push(t(locale, 'Request a free demo to see it working for your business.', 'Demandez une démo gratuite pour le voir fonctionner pour votre entreprise.'))
  return {
    reply: { kind: 'recommendation', text: lines.join(' '), action: 'demo', link: { href: pageFor(main), title: p.name }, sources: codes.map((c) => `plan:${c}`), by: 'advisor' },
    recommendation: { planCodes: codes, channels, calls, chats },
  }
}

function otherNeeds(locale) {
  const soon = PLANS.filter((p) => p.comingSoon).map((p) => p.name).join(', ')
  return {
    kind: 'recommendation',
    text: t(locale, `Today Deskavo handles phone calls, website chat and WhatsApp. These plans are coming soon and cannot be ordered yet: ${soon}. Request a demo and the team will talk through what fits your business.`, `Aujourd’hui, Deskavo s’occupe des appels, du clavardage sur votre site et de WhatsApp. Ces forfaits arrivent bientôt et ne peuvent pas encore être commandés : ${soon}. Demandez une démo et l’équipe verra avec vous ce qui convient.`),
    action: 'demo',
    link: { href: '/pricing', title: t(locale, 'Plans and prices', 'Forfaits et prix') },
    sources: [],
    by: 'advisor',
  }
}

/** One advisor turn. Returns null when the message is not an answer (the advisor then stops). */
export function advise(text, advisor, locale = 'en') {
  const starting = !advisor
  const a = advisor ? { ...advisor } : { step: 'channels', channels: [] }

  if (a.step === 'channels') {
    const found = CHANNELS.filter(([, re]) => re.test(text)).map(([name]) => name)
    if (!found.length) {
      if (OTHER.test(text)) return { reply: otherNeeds(locale), advisor: null }
      if (starting) return { reply: ask('channels', locale), advisor: a }
      return null // not an answer: the visitor asked something else
    }
    a.channels = found
  } else {
    const n = NOT_SURE.test(text) ? null : parseNumber(text)
    if (n === null && !NOT_SURE.test(text)) {
      if (QUESTION.test(text)) return null
      return { reply: ask(a.step, locale), advisor: a } // ask again
    }
    a[a.step] = n
  }

  const step = nextStep(a)
  if (step) return { reply: ask(step, locale), advisor: { ...a, step } }
  const { reply, recommendation } = recommend({ channels: a.channels, calls: a.calls ?? null, chats: a.chats ?? null }, locale)
  return { reply, advisor: null, recommendation }
}
