// The WhatsApp agent's rules-only mode (plan Section 12). No AI: it takes the customer's request and
// name for the team and says a person will reply. It is what runs when AI is off or fails, and at
// the monthly limit, so a customer always gets an answer and the business always gets the lead.
// The LangGraph agent (step 5) has the same turn() shape and falls back to this.
//
// turn(input) -> {
//   replies:  text messages to send, in order (may be empty)
//   source:   how it answered, kept on each reply: 'collect', 'handoff', 'limit', 'paused', 'media'
//   language: 'en' | 'fr'
//   state:    the conversation's memory for next time
//   lead:     what to save on the lead: { name, request, append, nextAction } (all optional)
//   aiReply:  true when the reply counts against the AI reply cap (never here)
// }

const TEXT = {
  en: {
    ask_name: 'Thanks for your message! I’ll pass it to the team. What name should they use?',
    thanks: (name) => `Thanks${name ? `, ${name}` : ''}. The team will reply here as soon as they can.`,
    added: 'Got it, I’ve added that for the team.',
    limit: 'Thanks for your message. The team will reply here as soon as they can.',
    media: 'Thanks! I can only read text and voice notes. Could you type your question?',
    voice_later: 'Sorry, I can’t listen to voice notes right now. Could you type your question?',
    voice_long: 'Thanks! That voice note is a bit long for me. Could you send a shorter one (under 2 minutes) or type your question?',
    voice_unclear: 'Sorry, I couldn’t make out that voice note. Could you say it again or type your question?',
  },
  fr: {
    ask_name: 'Merci pour votre message ! Je le transmets à l’équipe. À quel nom ?',
    thanks: (name) => `Merci${name ? `, ${name}` : ''}. L’équipe vous répondra ici dès que possible.`,
    added: 'C’est noté, je l’ai ajouté pour l’équipe.',
    limit: 'Merci pour votre message. L’équipe vous répondra ici dès que possible.',
    media: 'Merci ! Je ne lis que le texte et les messages vocaux. Pouvez-vous écrire votre question ?',
    voice_later: 'Désolé, je ne peux pas écouter les messages vocaux pour le moment. Pouvez-vous écrire votre question ?',
    voice_long: 'Merci ! Ce message vocal est un peu long pour moi. Pouvez-vous en envoyer un plus court (moins de 2 minutes) ou écrire votre question ?',
    voice_unclear: 'Désolé, je n’ai pas bien compris ce message vocal. Pouvez-vous le répéter ou écrire votre question ?',
  },
}

const FRENCH = /\b(bonjour|bonsoir|salut|merci|oui|non|je|vous|est-ce|pourquoi|combien|quand|rendez-vous|s'il|svp|madame|monsieur|nettoyage|prix|demain|aujourd'hui)\b/i

/** A light guess for the rules-only mode: French words win, otherwise English. */
export const guessLanguage = (text, fallback = 'en') => (!text ? fallback : FRENCH.test(text) ? 'fr' : 'en')

/** A name from a short reply like "Dana", "I'm Dana Lee", "c'est Dana". */
export function nameFrom(text) {
  const t = String(text ?? '')
    .trim()
    .replace(/^(hi|hello|hey|bonjour|salut)[,!.\s]+/i, '')
    .replace(/^(my name is|my name's|i am|i'm|it's|this is|je m'appelle|je suis|c'est|moi c'est)\s+/i, '')
    .replace(/[.!?]+$/, '')
    .trim()
  if (!t || t.length > 60 || t.split(/\s+/).length > 4 || /\d|@/.test(t)) return null
  return t.replace(/(^|[\s-])(\p{L})/gu, (_, sep, c) => sep + c.toUpperCase())
}

export function createRulesAgent() {
  return {
    mode: 'rules',
    async turn({ conversation, parts, pushName, limited }) {
      const state = { ...(conversation.state ?? {}) }
      const typed = parts.filter((p) => p.text?.trim()).map((p) => p.text.trim()) // typed or transcribed
      const text = typed.join('\n')
      const language = parts.find((p) => p.language)?.language ?? guessLanguage(text, conversation.language ?? 'en')
      const t = TEXT[language]
      const reply = (replies, source, lead = {}) => ({ replies, source, language, state, lead, aiReply: false })

      if (limited) {
        if (state.limitNoticed) return reply([], 'limit', text ? { append: text } : {})
        state.limitNoticed = true
        return reply([t.limit], 'limit', text ? { request: text, append: text, nextAction: 'Reply on WhatsApp' } : { nextAction: 'Reply on WhatsApp' })
      }
      if (!text) {
        const voice = parts.find((p) => p.kind === 'voice')
        const said = voice?.voice === 'too_long' ? t.voice_long : voice?.voice === 'unclear' ? t.voice_unclear : voice ? t.voice_later : t.media
        return reply([said], 'media')
      }

      if (state.step === 'ask_name') {
        const name = nameFrom(text)
        state.step = 'done'
        if (name) return reply([t.thanks(name)], 'collect', { name })
        return reply([t.thanks(null)], 'collect', { append: text })
      }
      if (state.step === 'done') return reply([t.added], 'collect', { append: text })

      // First message: it is the request. Ask for a name unless WhatsApp already gave one.
      if (pushName) {
        state.step = 'done'
        return reply([t.thanks(pushName.split(/\s+/)[0])], 'handoff', { name: pushName, request: text, nextAction: 'Reply on WhatsApp' })
      }
      state.step = 'ask_name'
      return reply([t.ask_name], 'handoff', { request: text, nextAction: 'Reply on WhatsApp' })
    },
  }
}
