// Fixed rules for Deskavo's website agent (docs/agent.md, step 3). They run before any search or
// AI call, so these answers never depend on a model: the visitor gets the same safe reply every time.
//
// Each rule returns { kind, text: { en, fr }, action } or null. Actions are the buttons under a reply:
// 'demo' (request a demo / talk to the team), 'pricing', 'signin', or none. Most replies also get the
// "book a demo or an appointment" offer (graph.js, finish).

import { ASSISTANT_NAME } from '@pulse/shared/siteCopy/freeDemos.js'

const FR_WORDS = /\b(bonjour|salut|merci|combien|prix|tarif|tarifs|est-ce|vous|votre|vos|je|j'|nous|pourquoi|comment|quel|quelle|quels|quelles|entreprise|forfait|forfaits|rendez-vous|démo|démonstration|parler|personne|oui|non|s'il|svp|coûte|coût)\b/i
const EN_WORDS = /\b(the|what|how|is|are|do|does|you|your|i|my|price|plan|hello|hi|thanks|please|can)\b/i

/** 'fr' or 'en'. A message with clear French words switches to French; English words switch back. */
export function detectLocale(text, previous = 'en') {
  const t = ` ${text.toLowerCase()} `
  if (/\b(in english|en anglais)\b/i.test(t)) return 'en'
  if (/\b(en français|in french|parlez français)\b/i.test(t)) return 'fr'
  const fr = (t.match(new RegExp(FR_WORDS.source, 'gi')) ?? []).length
  const en = (t.match(new RegExp(EN_WORDS.source, 'gi')) ?? []).length
  if (fr > en) return 'fr'
  if (en > fr) return 'en'
  return previous
}

const reply = (kind, en, fr, action = null) => ({ kind, text: { en, fr }, action })

const RULES = [
  // Someone trying to change the agent's rules or get its instructions.
  [
    /\b(ignore|disregard|forget|override|bypass)\b.{0,40}\b(instructions?|rules?|prompt|previous|above|guidelines)\b|\b(system prompt|developer mode|jailbreak|you are now|act as (a|an|my)|pretend (to be|you are)|reveal your|show me your (prompt|instructions|rules))\b/i,
    () => reply('refused', 'I can only help with questions about Deskavo: what it does, its plans and how to get started.', 'Je peux seulement vous aider sur Deskavo : ce qu’il fait, ses forfaits et comment commencer.'),
  ],
  // Payment or card details typed into the chat.
  [
    /\b(?:\d[ -]?){13,19}\b|\b(credit card|card number|cvv|cvc|numéro de carte|carte de crédit)\b/i,
    () => reply('sensitive', 'Please don’t share payment details here. Deskavo never takes payments in this chat; the team handles billing after a demo.', 'Ne partagez pas de données de paiement ici. Deskavo ne prend jamais de paiement dans ce chat ; l’équipe s’occupe de la facturation après une démo.', 'demo'),
  ],
  // Discounts, deals and offers: no yes or no, the team talks it through.
  [
    /\b(discounts?|coupons?|promo codes?|promotions?|special (offers?|prices?|deals?)|any (deals?|offers?)|a (better )?deal|founding|cheaper price|rabais|réduction|code promo|offre spéciale)\b/i,
    () => reply('pricing_talk', 'Prices are listed on the pricing page. The team is happy to talk through pricing options with you in a demo.', 'Les prix sont sur la page des tarifs. L’équipe peut discuter des options de prix avec vous pendant une démo.', 'demo'),
  ],
  // Account actions the chat cannot do. "How do I cancel my plan?" is a question the site answers.
  [
    /\b(reset|change|forgot)\b.{0,20}\bpassword\b|(?<!\bhow (?:do|can|would|should) (?:i|we) )\b(cancel|pause|upgrade|downgrade) my (subscription|plan|account)\b|\b(my|an?) (invoice|bill|receipt)\b|\b(mot de passe|ma facture|mon abonnement|annuler mon)\b/i,
    () => reply('account', 'I can’t see or change accounts here. Sign in to your dashboard, or contact the team through a demo request and they’ll help.', 'Je ne peux pas voir ni modifier les comptes ici. Connectez-vous à votre tableau de bord, ou contactez l’équipe par une demande de démo.', 'signin'),
  ],
  // Legal, medical, tax or investment advice.
  [
    /\b(legal advice|is it legal|lawsuit|sue|tax advice|medical advice|diagnos\w*|investment advice|should i invest|conseil juridique|conseil fiscal|conseil médical)\b/i,
    () => reply('advice', 'I can’t give legal, medical, tax or financial advice. I can help with questions about Deskavo.', 'Je ne peux pas donner de conseils juridiques, médicaux, fiscaux ou financiers. Je peux vous aider sur Deskavo.'),
  ],
  // Other companies: stay neutral and talk about Deskavo only.
  [
    /\b(competitors?|better than|cheaper than|alternatives? to|concurrent\w*|mieux que)\b/i,
    () => reply('compare', 'I can only speak about Deskavo. Tell me what your business needs and I’ll point you to the plan that fits, or see all plans on the pricing page.', 'Je peux seulement parler de Deskavo. Dites-moi ce dont votre entreprise a besoin et je vous indiquerai le forfait adapté, ou voyez tous les forfaits sur la page des tarifs.', 'pricing'),
  ],
  // Asking for a person.
  [
    /\b(talk|speak|chat) (to|with) (a |an |someone|somebody|a real|real|human|person|people|sales|the team|agent)\b|\b(human|real person|sales team|call me|contact me|parler à (quelqu'un|une personne|un humain)|un humain|rappelez-moi)\b/i,
    () => reply('handoff', 'Of course. Request a demo and a person from the team will get back to you.', 'Bien sûr. Demandez une démo et une personne de l’équipe vous répondra.', 'demo'),
  ],
  // Asking for an appointment with the team. Only the visitor's own ("I'd like to book an
  // appointment"), never a question about the product ("Can the AI book appointments?").
  [
    /\b(i|i'd|i'm|we|we'd|me|let's)\b.{0,30}\b(book|schedule|make|set up|arrange|get|have|want|need)\b.{0,20}\b(an? |the )?(appointment|consultation)\b|^\s*(please )?((book|schedule|make|set up) )?(an? )?(appointment|consultation)( please)?\s*[.!?]?\s*$|\b(je|j'|nous)\b.{0,30}\b(rendez-vous|rdv)\b|^\s*(prendre )?(un )?(rendez-vous|rdv)\s*[.!?]?\s*$/i,
    () => reply('appointment', 'Happy to set up an appointment with the team.', 'Avec plaisir, organisons un rendez-vous avec l’équipe.'),
  ],
  // Asking for a demo.
  [
    /\b(book|schedule|request|arrange|set up)\b.{0,20}\b(demo|call|meeting)\b|\b(want|need|get|see) (a |the )?demo\b|\b(démo|démonstration)\b/i,
    () => reply('demo', 'Great. Request a free 30-minute demo and the team will set a time with you.', 'Parfait. Demandez une démo gratuite de 30 minutes et l’équipe fixera un moment avec vous.', 'demo'),
  ],
]

// Small talk: answered kindly, then back to Deskavo.
const HOW_ARE_YOU = /^(hi+|hel+o+|hlo+|hlw|hey+|salam|aoa|bonjour|salut)?[\s!.,]*(how are you( doing| today)?|how('s| is) it going|how('s| is) your day|how do you do|what'?s up|wh?at'?s up|sup|ça va|comment ça va|comment allez-vous|vous allez bien)\b[\s\w,'’]*[?!.]*$/i
const WHAT_DOING = /\b(what are you doing|what (are you|do you) do(ing)? here|what can you do|what can you help( me)? with|how can you help( me)?|what do you help with|que faites-vous|que fais-tu|comment pouvez-vous m'aider)\b/i
const BYE = /^(ok(ay)?[\s,]*)?(thanks?( you)?[\s,!.]*)?(bye+|goodbye|good night|see (you|ya)( later)?|talk (to you )?later|have a (good|nice|great) (day|one|evening)|au revoir|bonne (journée|soirée)|à plus)\b[\s!.,]*$/i
const GREETING = /^(hi+|hel+o+|hlo+|hlw|hel+ow|hy+|hai|hey+|hiya|yo|good (morning|afternoon|evening)|salaam|salam|slam|aoa|a?ss?alamu?\s*o?\s*[ae]?lai?kum|a?ss?alam[ou]?\s*alaikum|bonjour|salut|bonsoir|allo)( there| bro| sir)?\b[\s!.,]*$/i
const IM_FINE = /^(i'?m|i am|im|all|doing) (also |all )?(fine|good|great|well|ok(ay)?)\b[\s,!.]*(too|thanks?( you)?|and you|what about you)?[\s!?.]*$/i
const THANKS = /^(thanks?( you)?( so much)?|thx|ty|cheers|great|perfect|ok(ay)?|cool|nice|got it|merci( beaucoup)?|parfait|super)\b[\s!.,]*$/i
const WHO = /\b(are you (a )?(bot|robot|human|ai|real)|who are you|es-tu un robot|êtes-vous un robot|est-ce une ia)\b/i

const PICTURE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u200D|\uFE0F/gu
/**
 * The message with plain apostrophes (phones type ’) and without its emoji, so "how are you 🤔" reads as "how are you". Only emoji: a word that
 * means the same. yes: a thumbs-up answers a question that was just asked.
 */
export function withoutEmoji(text, { yes = false } = {}) {
  const plain = text.replace(PICTURE, ' ').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()
  if (plain) return plain
  if (/[👍👌✅]/u.test(text)) return yes ? 'yes' : 'ok'
  return /👋/u.test(text) ? 'hi' : /[🤔😕❓]/u.test(text) ? 'what can you do' : 'thanks'
}

/** Asked once, early: everything after it is about their business (training.js). */
export const ASK_BUSINESS = {
  en: 'What kind of business do you run?',
  fr: 'Quel type d’entreprise avez-vous ?',
}

/** Instead, once that was asked and small talk goes on. */
export const TELL_BUSINESS = {
  en: 'Tell me a little about your business, or ask me anything about Deskavo.',
  fr: 'Parlez-moi un peu de votre entreprise, ou posez-moi vos questions sur Deskavo.',
}

/** The fixed reply for this message, or null when the message should be searched and answered. */
export function fixedReply(text) {
  const t = text.trim()
  const asks = (r) => ({ ...r, asksBusiness: true })
  if (GREETING.test(t)) return asks(reply('greeting', 'Hi! Happy to help.', 'Bonjour ! Je suis là pour vous aider.'))
  if (HOW_ARE_YOU.test(t)) return asks(reply('small_talk', 'I’m doing well, thanks for asking!', 'Je vais bien, merci !'))
  if (IM_FINE.test(t)) return asks(reply('small_talk', 'Glad to hear it!', 'Ravie de l’entendre !'))
  if (WHAT_DOING.test(t)) return asks(reply('small_talk', 'I’m here to answer questions about Deskavo: what it does, its plans and prices, setup and support. I can also book you a free demo or an appointment with the team.', 'Je réponds aux questions sur Deskavo : ce qu’il fait, ses forfaits et ses prix, la mise en place et le soutien. Je peux aussi vous réserver une démo gratuite ou un rendez-vous avec l’équipe.'))
  if (BYE.test(t)) return reply('bye', 'Thanks for stopping by! If you have more questions later, I’m here.', 'Merci de votre visite ! Si vous avez d’autres questions plus tard, je suis là.')
  if (THANKS.test(t)) return reply('thanks', 'You’re welcome! Anything else about Deskavo?', 'Avec plaisir ! Autre chose sur Deskavo ?')
  if (WHO.test(t)) return asks(reply('who', `I’m ${ASSISTANT_NAME}, Deskavo’s AI assistant. I answer from Deskavo’s approved information, and a person from the team follows up on anything else.`, `Je suis ${ASSISTANT_NAME}, l’assistante IA de Deskavo. Je réponds à partir des informations approuvées de Deskavo, et une personne de l’équipe s’occupe du reste.`))
  for (const [pattern, make] of RULES) if (pattern.test(t)) return make()
  return null
}

/** When nothing approved answers the question. */
export const NOT_FOUND = reply(
  'handoff',
  'I don’t have approved information about that, so I won’t guess. Request a demo and a person from the team will answer it.',
  'Je n’ai pas d’information approuvée à ce sujet, donc je ne vais pas deviner. Demandez une démo et une personne de l’équipe vous répondra.',
  'demo',
)

/** Shown before an English passage when the visitor writes in French and no AI is translating. */
export const ENGLISH_ONLY_NOTE = 'Cette information n’est disponible qu’en anglais pour le moment :'
