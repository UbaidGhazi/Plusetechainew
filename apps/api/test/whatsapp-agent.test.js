import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS } from '@pulse/db'
import { LocalEmbeddings, createFakeChatModel } from '../src/agent/models.js'
import { createWaKnowledge, keywords } from '../src/whatsapp/knowledge.js'
import { createWhatsAppAgent, pricesIn, SYSTEM_PROMPT } from '../src/whatsapp/agent.js'

// Plan Section 12, steps 4-5: the WhatsApp agent's turns, with a pretend chat model standing in for
// Gemini. Facts come only from approved FAQs; code checks every AI answer; bookings and prices it
// cannot answer become requests on the lead. No AI service is called.

const B = IDS.businesses
let db
let knowledge

const business = { id: null, name: 'Harbour Cleaning B' }
const say = (text, { state = {}, language = 'en', pushName = null, limited = false } = {}) => ({
  business,
  conversation: { id: 'c1', state, language, aiReplies: 0, leadId: null },
  parts: [{ id: 'p1', kind: 'text', text }],
  history: [],
  pushName,
  limited,
})
const aiSays = (fields) => ({
  intent: 'question', language: 'en', answered: true, faqIds: [], reply: '…', needsPerson: false,
  lead: { name: null, request: null, preferredTime: null },
  ...fields,
})

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  business.id = B.harbourB
  // A newer approved FAQ set with a price, so price checks have something to check against.
  const { rows } = await db.query(`insert into faq_sets (business_id, version, approver_name) values ($1, 2, 'Harbour office manager') returning id`, [B.harbourB])
  await db.query(
    `insert into faqs (faq_set_id, position, question, answer) values
       ($1, 1, 'What are your hours?', 'We are open Monday to Friday, 9 am to 5 pm.'),
       ($1, 2, 'How much is a deep clean?', 'A deep clean of a one-bedroom home is $180.'),
       ($1, 3, 'Do you clean ovens?', 'Yes, oven cleaning is part of every deep clean.')`,
    [rows[0].id],
  )
  knowledge = createWaKnowledge({ embeddings: new LocalEmbeddings() })
}, 60_000)
afterAll(async () => {
  await db?.close()
})

const agentWith = (respond) => {
  const chat = respond ? createFakeChatModel(respond) : null
  return { agent: createWhatsAppAgent({ knowledge, chat }), chat }
}

describe('knowledge', () => {
  it('reads only the live FAQ set, and finds close wording without AI', async () => {
    const faqs = await knowledge.faqs(db, B.harbourB)
    expect(faqs.map((f) => f.ref)).toEqual(['F1', 'F2', 'F3'])
    const [best] = await knowledge.search(db, B.harbourB, 'what are your hours?')
    expect(best).toMatchObject({ ref: 'F1', confident: true })
    // Unrelated questions are never "confident" just because they share small words.
    const [none] = await knowledge.search(db, B.harbourB, 'Are you on Main Street?')
    expect(none.confident).toBe(false)
    expect(keywords('Est-ce que vous êtes ouverts ?')).toBe('êtes ouverts')
  })
})

describe('with AI (a pretend model)', () => {
  it('answers the same FAQ asked three ways, citing it, with no lead', async () => {
    const { agent, chat } = agentWith(() => aiSays({ faqIds: ['F1'], reply: 'We’re open Monday to Friday, 9 am to 5 pm.' }))
    for (const q of ['What are your hours?', 'When are you open?', 'can i come by on a weekday afternoon']) {
      const out = await agent.turn(say(q), { q: db })
      expect(out).toMatchObject({ replies: ['We’re open Monday to Friday, 9 am to 5 pm.'], source: 'faq', aiReply: true, lead: {} })
    }
    // The model got the approved FAQs and the customer's words as data.
    const input = chat.calls[0].input
    expect(input.approvedFaqs.map((f) => f.id)).toEqual(expect.arrayContaining(['F1', 'F2', 'F3']))
    expect(input.message).toBe('What are your hours?')
    expect(chat.calls[0].system).toBe(SYSTEM_PROMPT)
  })

  it('passes an unknown question to staff, in its own words, and starts the lead', async () => {
    const { agent } = agentWith(() => aiSays({ answered: false, needsPerson: true, reply: 'Sure, we do carpets for $50!' }))
    const out = await agent.turn(say('Do you clean carpets?'), { q: db })
    expect(out.replies).toEqual(['Good question. I’ll pass it to the team and they’ll reply here. What name should they use?'])
    expect(out.lead).toMatchObject({ request: 'Do you clean carpets?', nextAction: 'Reply on WhatsApp' })
    expect(out.state.step).toBe('ask_name')
  })

  it('gives a price only when an approved FAQ it cites says it', async () => {
    const ok = agentWith(() => aiSays({ intent: 'price', faqIds: ['F2'], reply: 'A deep clean of a one-bedroom home is $180.' }))
    expect((await ok.agent.turn(say('How much for a deep clean?'), { q: db })).replies).toEqual(['A deep clean of a one-bedroom home is $180.'])

    const made = agentWith(() => aiSays({ intent: 'price', faqIds: ['F2'], reply: 'A two-bedroom is $260.' }))
    const out = await made.agent.turn(say('And a two-bedroom?', { pushName: 'Ola' }), { q: db })
    expect(out.replies).toEqual(['Good question. I’ll pass it to the team and they’ll reply here.'])
    expect(out.lead).toMatchObject({ request: 'And a two-bedroom?', name: 'Ola' })
    expect(pricesIn('from $ 180.00 or 75 dollars')).toEqual(['180', '75'])
  })

  it('never confirms a booking: it becomes a request with a preferred time', async () => {
    const { agent } = agentWith(() => aiSays({ intent: 'booking', answered: false, reply: 'You’re booked for Friday at 3 pm!' }))
    let out = await agent.turn(say('Can I book a clean this Friday?', { pushName: 'Rui Costa' }), { q: db })
    expect(out.replies).toEqual(['I can’t confirm times myself, but I’ll send your request to the team and they’ll confirm with you. What day and time would suit you?'])
    expect(out.lead).toMatchObject({ request: 'Can I book a clean this Friday?', nextAction: 'Confirm a time on WhatsApp', name: 'Rui Costa' })
    out = await agent.turn(say('Friday after 2', { state: out.state, pushName: 'Rui Costa' }), { q: db })
    expect(out.replies).toEqual(['Thanks, Rui! The team will reply here as soon as they can.'])
    expect(out.lead).toEqual({ append: 'Preferred time: Friday after 2' })
  })

  it('keeps the customer’s own words on the lead, and does not repeat itself on follow-ups', async () => {
    const { agent } = agentWith(() => aiSays({ intent: 'booking', answered: false, reply: 'Sure!', lead: { name: null, request: 'deep clean', preferredTime: 'Friday 3pm' } }))
    let out = await agent.turn(say('Can you come Friday at 3pm?', { pushName: 'Alex' }), { q: db })
    expect(out.lead).toEqual({ request: 'Can you come Friday at 3pm?', nextAction: 'Confirm a time on WhatsApp', name: 'Alex' })
    out = await agent.turn(say('Friday 3pm works', { state: out.state, pushName: 'Alex' }), { q: db })
    expect(out.replies).toEqual(['Got it, I’ve added that for the team.'])
    expect(out.lead).toEqual({ append: 'Friday 3pm works' })
  })

  it('refuses answers that cite FAQs it was not given', async () => {
    const { agent } = agentWith(() => aiSays({ faqIds: ['F9'], reply: 'We have free parking.' }))
    const out = await agent.turn(say('Is there parking?', { pushName: 'Ana' }), { q: db })
    expect(out.replies).toEqual(['Good question. I’ll pass it to the team and they’ll reply here.'])
  })

  it('answers in French when the customer writes French', async () => {
    const { agent } = agentWith(() => aiSays({ language: 'fr', faqIds: ['F3'], reply: 'Oui, le nettoyage du four fait partie de chaque grand ménage.' }))
    const out = await agent.turn(say('Est-ce que vous nettoyez les fours ?'), { q: db })
    expect(out).toMatchObject({ language: 'fr', replies: ['Oui, le nettoyage du four fait partie de chaque grand ménage.'] })
  })

  it('falls back to rules-only when the AI service fails', async () => {
    const { agent } = agentWith(() => {
      throw new Error('gemini 503')
    })
    const out = await agent.turn(say('Do you clean ovens?', { pushName: 'Lee' }), { q: db })
    expect(out.aiReply).toBe(false)
    expect(out.replies).toHaveLength(1)
    expect(out.lead.request).toBe('Do you clean ovens?')
  })

  it('handles greetings and emoji itself, without calling the model', async () => {
    const { agent, chat } = agentWith(() => aiSays({}))
    expect((await agent.turn(say('👍🙂'), { q: db })).replies).toEqual(['Hi! How can I help you today?'])
    expect((await agent.turn(say('Bonjour'), { q: db, language: 'fr' })).replies).toEqual(['Bonjour ! Comment puis-je vous aider ?'])
    expect((await agent.turn(say('thanks!'), { q: db })).replies).toEqual(['You’re welcome! Anything else I can help with?'])
    expect(chat.calls).toHaveLength(0)
  })

  it('reads at most 2000 characters of a long message', async () => {
    const { agent, chat } = agentWith(() => aiSays({ faqIds: ['F1'], reply: 'We are open Monday to Friday, 9 am to 5 pm.' }))
    await agent.turn(say('hours '.repeat(1000)), { q: db })
    expect(chat.calls[0].input.message.length).toBeLessThanOrEqual(2000)
  })
})

describe('without AI (rules only)', () => {
  it('answers from an FAQ when the wording is close, and hands off otherwise', async () => {
    const { agent } = agentWith(null)
    expect((await agent.turn(say('What are your hours?'), { q: db })).replies).toEqual(['We are open Monday to Friday, 9 am to 5 pm.'])
    const out = await agent.turn(say('Are you on Main Street?', { pushName: 'Kim' }), { q: db })
    expect(out.source).toBe('handoff')
    expect(out.lead.request).toBe('Are you on Main Street?')
  })

  it('collects a booking request: name, then time', async () => {
    const { agent } = agentWith(null)
    let out = await agent.turn(say('Can I book a deep clean next week?'), { q: db })
    expect(out.replies).toEqual(['I can’t confirm times myself, but I’ll send your request to the team and they’ll confirm with you. What name should they use?'])
    out = await agent.turn(say('Sam Ortiz', { state: out.state }), { q: db })
    expect(out.replies).toEqual(['Thanks, Sam! What day and time would suit you?'])
    expect(out.lead).toEqual({ name: 'Sam Ortiz' })
    out = await agent.turn(say('Tuesday morning', { state: out.state }), { q: db })
    expect(out.lead).toEqual({ append: 'Preferred time: Tuesday morning' })
    expect(out.state.step).toBe('done')
  })
})
