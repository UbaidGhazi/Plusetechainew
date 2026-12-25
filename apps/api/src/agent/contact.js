import { checkSpokenWhen, checkWhen, inquiryFormSchema } from '@pulse/shared'
import { closedThen } from '../hours.js'

// Demo requests, appointments and "talk to a person" in the chat (docs/agent.md, step 5). The agent
// asks, one at a time: name, an email or phone number, for an appointment (and a demo on WhatsApp) the day and time that suit
// the visitor, the business name (optional), then consent. Only after a
// clear yes is the request put in the outbox (agent/outbox.js), which makes the lead. A no, or
// "cancel", drops the details from the chat state.
//
//   startContact(kind, locale)          -> { reply, contact }   kind: 'demo_request' | 'appointment' | 'handoff'
//   continueContact(text, contact, l, { now, timeZone, hours })
//                                       -> { reply, contact, request? } or null when the message is
//                                          a question instead of an answer (the contact is dropped)
//
// contact (saved with the chat): { kind, step: 'name' | 'reach' | 'when' | 'business' | 'consent', name, email, phone, preferredTime, businessName }
//
// An appointment is a request: the visitor's preferred time goes on the lead, and the team confirms
// the time with them. The chat never says a time is booked. The day and time are checked against
// the calendar first (@pulse/shared checkWhen): no 30 February, no past dates, no 25 pm,
// and against the team's hours (hours.js), like on the phone.

const t = (locale, en, fr) => (locale === 'fr' ? fr : en)
const ask = (text) => ({ kind: 'contact_question', text, action: null, link: null, sources: [], by: 'contact' })

const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/
const PHONE = /\+?\d[\d().\s-]{6,18}\d/
const YES = /^\s*(yes|yeah|yep|sure|ok(ay)?|of course|please do|i agree|agreed|oui|d'accord|bien sûr|j'accepte)\b/i
const NO = /^\s*(no|nope|no thanks|don't|do not|non|pas question)\b/i
const CANCEL = /\b(cancel|stop|never ?mind|forget it|not now|annuler|laisse tomber|pas maintenant)\b/i
const SKIP = /^\s*(skip|none|n\/?a|no business|-|passer|aucune?)\s*[.!]?\s*$/i
const QUESTION = /\?\s*$/
const TIME_WORDS = /\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b|\b(today|tomorrow|tonight|morning|afternoon|evening|noon|week|weekend|weekday|asap|anytime|any ?time|whenever|flexible|soon|am|pm|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|aujourd'hui|demain|matin|après-midi|soir|semaine|n'importe quand)\b|\d/i

/** The French words for a day or hour in the form checkSpokenWhen reads: "demain 15 h" -> "tomorrow 15:00". */
const plainWhen = (text) =>
  text.replace(/après-demain/gi, 'day after tomorrow').replace(/\bdemain\b/gi, 'tomorrow').replace(/\b(\d{1,2})\s*h\s*(\d{2})?(?!\p{L})/giu, (_, h, m) => `${h}:${m ?? '00'}`)

/** Why the team cannot do that day and time ({ en, fr }), or null. */
function closedOn(text, { now, timeZone, hours }) {
  if (/\bweek-?ends?\b|\bfins? de semaine\b/i.test(text)) return closedThen({ weekday: 'sat', minutes: null }, hours) && closedThen({ weekday: 'sun', minutes: null }, hours)
  const spoken = checkSpokenWhen(plainWhen(text), { now, timeZone })
  return spoken.ok ? closedThen(spoken, hours) : spoken
}

/** A "yes" to the reply before, which offered a demo. */
export const isYes = (text) => YES.test(text) && text.trim().length <= 40

/** askWhen: also ask the day and time for a demo (WhatsApp). closed: said when a person is asked for outside the team's hours. */
export function startContact(kind, locale = 'en', { askWhen = false, closed = '' } = {}) {
  const text =
    kind === 'handoff'
      ? t(locale, `Of course. ${closed}A person from the team will get back to you. What is your name?`, `Bien sûr. ${closed}Une personne de l’équipe vous répondra. Quel est votre nom ?`)
      : kind === 'appointment'
        ? t(locale, 'Happy to set up an appointment with the team. What is your name?', 'Avec plaisir, organisons un rendez-vous avec l’équipe. Quel est votre nom ?')
        : t(locale, 'Great, let’s set up a free 30-minute demo. What is your name?', 'Parfait, organisons une démo gratuite de 30 minutes. Quel est votre nom ?')
  return { reply: ask(text), contact: { kind, step: 'name', ...(askWhen ? { askWhen: true } : {}) } }
}

const cancelled = (locale) => ({
  reply: {
    kind: 'contact_cancelled',
    text: t(locale, 'No problem, nothing was sent. You can request a demo any time.', 'Pas de problème, rien n’a été envoyé. Vous pouvez demander une démo à tout moment.'),
    action: null,
    link: null,
    sources: [],
    by: 'contact',
  },
  contact: null,
})

export function continueContact(text, contact, locale = 'en', { now = new Date(), timeZone = 'America/Toronto', hours = null } = {}) {
  const c = { ...contact }
  if (CANCEL.test(text)) return cancelled(locale)

  if (c.step === 'name') {
    if (QUESTION.test(text)) return null
    const name = text.trim().replace(/^(my name is|i am|i'm|it's|this is|je m'appelle|je suis|c'est)\s+/i, '').replace(/[.!]+$/, '')
    if (name.length < 2 || name.length > 100) return { reply: ask(t(locale, 'Please tell me your name.', 'Quel est votre nom ?')), contact: c }
    c.name = name
    c.step = 'reach'
    return { reply: ask(t(locale, `Thanks, ${name}. What email or phone number should the team use?`, `Merci, ${name}. Quel courriel ou numéro de téléphone l’équipe doit-elle utiliser ?`)), contact: c }
  }

  if (c.step === 'reach') {
    const email = text.match(EMAIL)?.[0]?.replace(/[.,;]+$/, '')
    const phone = text.replace(EMAIL, ' ').match(PHONE)?.[0]?.trim()
    if (!email && !phone) {
      if (QUESTION.test(text)) return null
      return { reply: ask(t(locale, 'Please enter an email address or a phone number.', 'Entrez un courriel ou un numéro de téléphone.')), contact: c }
    }
    const check = inquiryFormSchema.safeParse({ name: c.name, email, phone, request: 'demo', consent: true })
    if (!check.success) {
      return { reply: ask(t(locale, 'That doesn’t look right. Please check the email address or phone number.', 'Cela ne semble pas correct. Vérifiez le courriel ou le numéro de téléphone.')), contact: c }
    }
    c.email = check.data.email ?? null
    c.phone = check.data.phone ?? null
    if (c.kind === 'appointment' || (c.kind === 'demo_request' && c.askWhen)) {
      c.step = 'when'
      return { reply: ask(t(locale, 'What day and time suit you best? For example: Tuesday 3 pm, or 14 January at 10 am. The team will confirm the time with you.', 'Quel jour et quelle heure vous conviennent le mieux ? Par exemple : mardi 15 h, ou le 14 janvier à 10 h. L’équipe vous confirmera l’heure.')), contact: c }
    }
    c.step = 'business'
    return { reply: ask(t(locale, 'What is the name of your business? (Or say "skip".)', 'Quel est le nom de votre entreprise ? (Ou dites « passer ».)')), contact: c }
  }

  if (c.step === 'when') {
    const when = text.trim().replace(/[.!]+$/, '')
    if (!TIME_WORDS.test(when) || when.length > 120) {
      if (QUESTION.test(text)) return null
      return { reply: ask(t(locale, 'Please tell me a day and time that suit you, for example: Tuesday afternoon.', 'Indiquez un jour et une heure qui vous conviennent, par exemple : mardi après-midi.')), contact: c }
    }
    const checked = checkWhen(when, { now, timeZone })
    if (!checked.ok) return { reply: ask(t(locale, checked.en, checked.fr)), contact: c }
    const closed = closedOn(when, { now, timeZone, hours })
    if (closed) return { reply: ask(t(locale, `${closed.en} What other day and time suit you?`, `${closed.fr} Quel autre jour et quelle autre heure vous conviennent ?`)), contact: c }
    c.preferredTime = locale === 'fr' && checked.labelFr ? checked.labelFr : checked.label
    c.step = 'business'
    return { reply: ask(t(locale, `Thanks, I have noted ${c.preferredTime}. The team will confirm it with you. What is the name of your business? (Or say "skip".)`, `Merci, j’ai noté : ${c.preferredTime}. L’équipe vous le confirmera. Quel est le nom de votre entreprise ? (Ou dites « passer ».)`)), contact: c }
  }

  if (c.step === 'business') {
    if (QUESTION.test(text)) return null
    c.businessName = SKIP.test(text) ? null : text.trim().slice(0, 120)
    c.step = 'consent'
    const how = [c.email, c.phone].filter(Boolean).join(t(locale, ' or ', ' ou '))
    return {
      reply: {
        ...ask(t(locale, `May the Deskavo team contact you at ${how} about this request? (yes or no)`, `L’équipe Deskavo peut-elle vous contacter au ${how} au sujet de cette demande ? (oui ou non)`)),
        kind: 'contact_consent',
      },
      contact: c,
    }
  }

  // consent
  if (YES.test(text)) {
    const request = { kind: c.kind, name: c.name, email: c.email, phone: c.phone, businessName: c.businessName ?? null, ...(c.preferredTime ? { preferredTime: c.preferredTime } : {}) }
    const text =
      c.kind === 'appointment'
        ? t(locale, `Thank you, ${c.name}. Your appointment request (${c.preferredTime}) is with the team. A person will confirm the time with you.`, `Merci, ${c.name}. Votre demande de rendez-vous (${c.preferredTime}) est transmise à l’équipe. Une personne vous confirmera l’heure.`)
        : c.kind === 'demo_request' && c.preferredTime
          ? t(locale, `Thank you, ${c.name}. Your demo request (${c.preferredTime}) is with the team. A person will confirm the time with you.`, `Merci, ${c.name}. Votre demande de démo (${c.preferredTime}) est transmise à l’équipe. Une personne vous confirmera l’heure.`)
          : t(locale, `Thank you, ${c.name}. Your request is with the team, and a person will get back to you.`, `Merci, ${c.name}. Votre demande est transmise à l’équipe, et une personne vous répondra.`)
    return {
      reply: {
        kind: 'contact_sent',
        text,
        action: null,
        link: null,
        sources: [],
        by: 'contact',
      },
      contact: null,
      request,
    }
  }
  if (NO.test(text)) return cancelled(locale)
  if (QUESTION.test(text)) return null
  return { reply: { ...ask(t(locale, 'Please answer yes or no.', 'Répondez oui ou non.')), kind: 'contact_consent' }, contact: c }
}
