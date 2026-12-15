import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS } from '@pulse/db'
import { PLANS, formatCad } from '@pulse/shared'
import { createKnowledge, deskavoKnowledgeItems } from '../src/agent/knowledge.js'
import { LocalEmbeddings, createFakeChatModel } from '../src/agent/models.js'
import { createSiteAgent } from '../src/agent/agent.js'
import { recommend, wantsAdvice } from '../src/agent/advisor.js'

// Website agent, step 4: the plan advisor. Prices and limits must come from PLANS.

const plan = (code) => PLANS.find((p) => p.code === code)
let db
let knowledge

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  knowledge = createKnowledge({ db, embeddings: new LocalEmbeddings() })
  const { version } = await knowledge.draft({ businessId: IDS.businesses.pulse, items: deskavoKnowledgeItems() })
  await knowledge.publish({ businessId: IDS.businesses.pulse, version })
}, 60_000)
afterAll(() => db?.close())

async function chat(models = { chat: null }) {
  const agent = createSiteAgent({ db, knowledge, models, businessId: IDS.businesses.pulse })
  const chatId = await agent.startChat()
  const send = async (text) => {
    const r = await agent.reply({ chatId, messageId: crypto.randomUUID(), text })
    expect(r.status).toBe('ok')
    return r.reply
  }
  const saved = async () => (await db.query('select state from agent_chats where id = $1', [chatId])).rows[0].state
  return { send, saved }
}

describe('when the advisor starts', () => {
  it.each(['Which plan is right for me?', 'What plan should I get for my business?', 'Can you recommend a plan?', 'Help me choose', 'Quel forfait me convient ?'])('"%s"', (q) => {
    expect(wantsAdvice(q)).toBe(true)
  })
  it.each(['Which plan is the cheapest?', 'How much is the AI receptionist?', 'What is Deskavo?'])('not for "%s"', (q) => {
    expect(wantsAdvice(q)).toBe(false)
  })
})

describe('recommendations, with prices from the pricing list', () => {
  it.each([
    [['phone'], 'ai_receptionist'],
    [['website'], 'website_lead_desk'],
    [['whatsapp'], 'whatsapp_lead_desk_care'],
    [['phone', 'website'], 'phone_web_lead_desk'],
  ])('%j -> %s', (channels, code) => {
    const { reply, recommendation } = recommend({ channels })
    const p = plan(code)
    expect(recommendation.planCodes).toEqual([code])
    expect(reply.text).toContain(p.name)
    expect(reply.text).toContain(`${formatCad(p.monthlyCents)}/month`)
    expect(reply.text).toContain(p.limitsText)
    expect(reply).toMatchObject({ kind: 'recommendation', action: 'demo', sources: [`plan:${code}`] })
  })

  it('phone and website: says what the two plans cost apart, computed from the list', () => {
    const apart = plan('ai_receptionist').monthlyCents + plan('website_lead_desk').monthlyCents
    expect(recommend({ channels: ['phone', 'website'] }).reply.text).toContain(`${formatCad(apart)}/month together`)
  })

  it('WhatsApp with phone adds the WhatsApp Lead Desk', () => {
    const { reply, recommendation } = recommend({ channels: ['phone', 'whatsapp'] })
    expect(recommendation.planCodes).toEqual(['ai_receptionist', 'whatsapp_lead_desk_care'])
    expect(reply.text).toContain('C$500 full setup')
  })

  it('more use than included: says so and sends it to the team, without inventing a price', () => {
    const { reply } = recommend({ channels: ['phone'], calls: 450 })
    expect(reply.text).toContain('about 450 call minutes, more than the 200 included')
    expect(reply.text).toContain('options with you in the demo')
    expect(recommend({ channels: ['phone'], calls: 120 }).reply.text).not.toContain('more than')
  })

  it('never recommends a plan that is coming soon, and never mentions the founding offer', () => {
    const soon = PLANS.filter((p) => p.comingSoon).map((p) => p.code)
    for (const channels of [['phone'], ['website'], ['whatsapp'], ['phone', 'website', 'whatsapp']]) {
      const { reply, recommendation } = recommend({ channels })
      expect(recommendation.planCodes.some((c) => soon.includes(c))).toBe(false)
      expect(reply.text).not.toMatch(/founding|C\$50(?!\d)/i)
    }
  })
})

describe('the conversation', () => {
  it('asks, asks the numbers that matter, recommends, and saves the recommendation for the demo request', async () => {
    const { send, saved } = await chat()
    expect(await send('Which plan is right for me?')).toMatchObject({ kind: 'advisor_question' })
    expect((await send('Mostly phone calls, and some website chats')).text).toMatch(/minutes of phone calls/)
    expect((await send('about 300')).text).toMatch(/website chats/)
    const r = await send('not sure')
    expect(r).toMatchObject({ kind: 'recommendation', sources: ['plan:phone_web_lead_desk'], link: { href: '/pricing' } })
    expect(r.text).toContain('about 300 call minutes, more than the 200 included')
    const state = await saved()
    expect(state.advisor).toBeNull()
    expect(state.recommendation).toEqual({ planCodes: ['phone_web_lead_desk'], channels: ['phone', 'website'], calls: 300, chats: null })
  })

  it('skips questions the visitor already answered', async () => {
    const { send } = await chat()
    const r = await send('Which plan is best for us? We only use WhatsApp.')
    expect(r).toMatchObject({ kind: 'recommendation', sources: ['plan:whatsapp_lead_desk_care'], link: { href: '/solutions/whatsapp-lead-desk' } })
  })

  it('asks again when the answer is not a number', async () => {
    const { send } = await chat()
    await send('Help me choose a plan for phone calls')
    expect((await send('lots')).kind).toBe('advisor_question')
    expect((await send('around 1,200 minutes')).text).toContain('about 1200 call minutes')
  })

  it('a different question ends the advisor and is answered', async () => {
    const { send, saved } = await chat()
    await send('Which plan is right for me?')
    const r = await send('Is my customer data safe?')
    expect(r.sources).toEqual(['faq:7'])
    expect((await saved()).advisor).toBeNull()
  })

  it('asking for a person ends the advisor', async () => {
    const { send, saved } = await chat()
    await send('Which plan is right for me?')
    expect((await send('I want to talk to a real person')).kind).toBe('contact_question')
    expect((await saved()).advisor).toBeNull()
  })

  it('needs Deskavo does not cover yet: names the coming-soon plans and offers a demo', async () => {
    const { send } = await chat()
    await send('Which plan is right for me?')
    const r = await send('Mostly Google reviews')
    expect(r).toMatchObject({ kind: 'recommendation', action: null, offer: { buttons: [{ label: 'Book a demo' }, { label: 'Book an appointment' }] } })
    expect(r.text).toContain('Review Assistant')
    expect(r.text).toContain('cannot be ordered yet')
  })

  it('works in French', async () => {
    const { send } = await chat()
    expect((await send('Quel forfait me convient ?')).text).toMatch(/^Avec plaisir/)
    const r = await send('Surtout sur WhatsApp')
    expect(r.text).toMatch(/^D’après vos réponses, le forfait WhatsApp Lead Desk/)
  })

  it('never calls the AI', async () => {
    const model = createFakeChatModel(() => {
      throw new Error('the advisor must not call the AI')
    })
    const { send } = await chat({ chat: model })
    await send('Which plan is right for me?')
    await send('phone')
    expect((await send('100')).kind).toBe('recommendation')
    expect(model.calls).toHaveLength(0)
  })
})
