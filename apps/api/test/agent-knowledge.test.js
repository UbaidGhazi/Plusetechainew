import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS, DEV_AUTH } from '@pulse/db'
import { PLANS, SOLUTIONS, formatCad, siteKnowledgeItems } from '@pulse/shared'
import { FAQ, TRUST, INDUSTRIES } from '@pulse/shared/siteCopy/landing.js'
import { PRODUCTS } from '@pulse/shared/siteCopy/solutions.js'
import { buildApp } from '../src/app.js'
import { totp } from '../src/auth/totp.js'
import { createKnowledge, deskavoKnowledgeItems, ensureLocalSiteKnowledge, splitText, KnowledgeError } from '../src/agent/knowledge.js'
import { LocalEmbeddings } from '../src/agent/models.js'

// Website agent, step 2: Deskavo's knowledge as passages, approved before use, searched per business.

let db
let app
let knowledge
const PULSE = IDS.businesses.pulse
const MAPLE = IDS.businesses.maple

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  app = buildApp({ db, inquiryBusinessId: PULSE, autoDeliver: false, authRateLimit: { max: 1000, timeWindow: '1 minute' } })
  await app.ready()
  knowledge = createKnowledge({ db, embeddings: new LocalEmbeddings() })
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})

const top = async (query, businessId = PULSE) => (await knowledge.search({ businessId, query }))[0]?.source

describe("Deskavo's knowledge items", () => {
  it('quote every plan price from the pricing list, link the right page and mark coming-soon plans', () => {
    const items = siteKnowledgeItems()
    for (const p of PLANS) {
      const item = items.find((i) => i.source === `plan:${p.code}`)
      expect(item.text).toContain(`${formatCad(p.monthlyCents)}/month`)
      expect(item.text.includes('Coming soon')).toBe(Boolean(p.comingSoon))
      expect(item.url).toMatch(/^\/(solutions\/|pricing)/)
    }
    expect(items.find((i) => i.source === 'plan:ai_receptionist').url).toBe('/solutions/ai-receptionist')
  })

  it('cover every public page, in the pages’ own words (the same files the website shows)', () => {
    const items = siteKnowledgeItems()
    const by = (source) => items.find((i) => i.source === source)
    // The landing page: its FAQ, privacy, support and billing, industries, how it works.
    FAQ.items.forEach((f, i) => expect(by(`faq:site:${i + 1}`).title).toBe(f.q))
    for (const g of TRUST.groups) for (const point of g.points) expect(by(`policy:${g.id}`).text).toContain(point)
    for (const ind of INDUSTRIES.items) expect(by('page:industries').text).toContain(ind.name)
    for (const s of ['page:home', 'page:how', 'page:agents', 'page:dashboard', 'page:why', 'page:demos', 'page:compare', 'page:limits']) expect(by(s), s).toBeTruthy()
    // Every product page: what it does and never does, how it works, setup and its questions.
    for (const s of SOLUTIONS) {
      for (const part of ['does', 'how', 'setup']) expect(by(`product:${s.slug}:${part}`), `${s.slug} ${part}`).toBeTruthy()
      for (const line of PRODUCTS[s.slug].never) expect(by(`product:${s.slug}:does`).text).toContain(line.replace(/\{\w+\}/g, '').slice(0, 20))
      expect(items.filter((i) => i.source.startsWith(`product:${s.slug}:faq:`))).toHaveLength(PRODUCTS[s.slug].faqs.length)
    }
    // Placeholders are filled from the plans, as on the pages, and every link stays on the site.
    for (const i of items) {
      expect(i.text, i.source).not.toMatch(/\{\w+\}/)
      if (i.url) expect(i.url, i.source).toMatch(/^\/[a-z0-9/#-]*$/)
    }
  })

  it('never contain the private founding offer', () => {
    expect(JSON.stringify(deskavoKnowledgeItems())).not.toMatch(/C\$\s?50(?![0-9])|founding/i)
  })

  it('split long text at sentence ends', () => {
    const parts = splitText('One sentence here. '.repeat(100), 200)
    expect(parts.length).toBeGreaterThan(5)
    expect(parts.every((p) => p.length <= 200 && p.endsWith('.'))).toBe(true)
  })
})

describe('draft, approve, search', () => {
  it('a draft is never searched; once approved, it is', async () => {
    const { version } = await knowledge.draft({ businessId: PULSE, items: deskavoKnowledgeItems() })
    expect(await knowledge.search({ businessId: PULSE, query: 'How much is the receptionist?' })).toEqual([])
    await knowledge.publish({ businessId: PULSE, version })
    expect(await top('How much is the receptionist?')).toBe('plan:ai_receptionist')
  })

  it.each([
    ['How much is the receptionist?', 'plan:ai_receptionist'],
    ['What is the monthly price of the AI receptionist', 'plan:ai_receptionist'],
    ['how much does website lead desk cost', 'plan:website_lead_desk'],
    ['price of the unified lead desk, phone and web together', 'plan:phone_web_lead_desk'],
    ['WhatsApp Lead Desk price', 'plan:whatsapp_lead_desk_care'],
    ['Is the WhatsApp desk a chatbot?', 'faq:6'],
    ['what happens in the demo call', 'faq:11'],
    ['Can I manage more than one location?', 'faq:12'],
  ])('"%s" finds %s first', async (query, source) => {
    expect(await top(query)).toBe(source)
  })

  it('finds the right plan for a price question about each of the 8 plans, asked two ways', async () => {
    for (const p of PLANS) {
      expect(await top(`How much is ${p.name}?`), p.name).toBe(`plan:${p.code}`)
      expect(await top(`${p.name.toLowerCase()} monthly cost`), p.name).toBe(`plan:${p.code}`)
    }
  })

  it('every result carries the passage, its page and how it was found', async () => {
    const [best] = await knowledge.search({ businessId: PULSE, query: 'How much is the receptionist?' })
    expect(best).toMatchObject({ kind: 'plan', title: 'AI Receptionist', url: '/solutions/ai-receptionist', wordMatch: true })
    expect(best.body).toContain(formatCad(PLANS.find((p) => p.code === 'ai_receptionist').monthlyCents))
    expect(best.distance).toBeLessThan(1)
  })

  it('never returns another business’s passages', async () => {
    const { version } = await knowledge.draft({ businessId: MAPLE, items: [{ source: 'faq:open-house', kind: 'faq', title: 'Open house', text: 'Maple Grove holds an open house every Saturday for the receptionist listing.' }] })
    await knowledge.publish({ businessId: MAPLE, version })
    const pulse = await knowledge.search({ businessId: PULSE, query: 'open house Saturday receptionist', limit: 50 })
    expect(pulse.some((r) => r.source === 'faq:open-house')).toBe(false)
    const maple = await knowledge.search({ businessId: MAPLE, query: 'How much is the receptionist?', limit: 50 })
    expect(maple.map((r) => r.source)).toEqual(['faq:open-house'])
  })

  it('an edited answer works as soon as it is approved: no retraining, and the old version is retired', async () => {
    const extra = [{ question: 'Do you work with veterinary clinics?', answer: 'Yes. Veterinary clinics use the AI Receptionist and the website chat like any service business.' }]
    const { version } = await knowledge.draft({ businessId: PULSE, items: deskavoKnowledgeItems(extra) })
    expect(await top('veterinary clinics')).not.toBe('custom:1')
    await knowledge.publish({ businessId: PULSE, version })
    expect(await top('Do you work with vets? veterinary clinics')).toBe('custom:1')
    const versions = await knowledge.versions(PULSE)
    expect(versions.filter((v) => v.status === 'published').map((v) => v.version)).toEqual([version])
    expect(versions.find((v) => v.version === version - 1).status).toBe('retired')
  })

  it('refuses text the agent must never know, and approving anything but a draft', async () => {
    const offer = { source: 'faq:x', kind: 'faq', title: 'Deal', text: 'Founding clients pay less.' }
    await expect(knowledge.draft({ businessId: PULSE, items: [offer] })).rejects.toMatchObject({ code: 'refused' })
    await expect(knowledge.draft({ businessId: PULSE, items: [{ ...offer, text: 'The API key is abc.' }] })).rejects.toBeInstanceOf(KnowledgeError)
    const live = await knowledge.published(PULSE)
    await expect(knowledge.publish({ businessId: PULSE, version: live.version })).rejects.toMatchObject({ code: 'not_draft' })
    await expect(knowledge.publish({ businessId: PULSE, version: 999 })).rejects.toMatchObject({ code: 'not_found' })
  })

  it('if the AI switch changes, word search keeps answering until the knowledge is re-approved', async () => {
    const other = new LocalEmbeddings()
    other.name = 'gemini' // as if SITE_AGENT_AI changed after the knowledge was approved
    const switched = createKnowledge({ db, embeddings: other })
    const [best] = await switched.search({ businessId: PULSE, query: 'How much is the receptionist?' })
    expect(best).toMatchObject({ source: 'plan:ai_receptionist', distance: null, wordMatch: true })
  })

  it('local dev publishes the site’s facts once, and leaves existing knowledge alone', async () => {
    const fresh = await createDb({ url: '' })
    await migrate(fresh)
    await seed(fresh)
    const k = createKnowledge({ db: fresh, embeddings: new LocalEmbeddings() })
    expect(await ensureLocalSiteKnowledge(k, PULSE)).toEqual({ version: 1 })
    expect(await ensureLocalSiteKnowledge(k, PULSE)).toBeNull()
    // Switching the AI on (other search vectors) makes the knowledge again with the new vectors.
    const other = new LocalEmbeddings()
    other.name = 'gemini'
    const switched = createKnowledge({ db: fresh, embeddings: other })
    expect(await ensureLocalSiteKnowledge(switched, PULSE)).toEqual({ version: 2 })
    expect((await switched.published(PULSE)).embeddingModel).toBe('gemini')
    expect(await ensureLocalSiteKnowledge(switched, PULSE)).toBeNull()
    await fresh.close()
  }, 60_000)
})

describe('admin endpoints', () => {
  const login = async (email) => {
    let res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEV_AUTH.password } })
    if (res.json().mfaRequired) {
      const challenge = res.cookies.find((c) => c.name === 'pulse_mfa').value
      res = await app.inject({ method: 'POST', url: '/api/auth/mfa', payload: { code: totp(DEV_AUTH.totpSecret) }, headers: { cookie: `pulse_mfa=${challenge}` } })
    }
    const cookie = `pulse_session=${res.cookies.find((c) => c.name === 'pulse_session').value}`
    const csrf = (await app.inject({ method: 'GET', url: '/api/auth/csrf', headers: { cookie } })).json().token
    return (method, url, payload) => app.inject({ method, url, payload, headers: { cookie, ...(method === 'GET' ? {} : { 'x-csrf-token': csrf }) } })
  }

  it('are for admins only', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/admin/agent/knowledge' })).statusCode).toBe(401)
    const sales = await login('sales@pulse.test')
    expect((await sales('GET', '/api/admin/agent/knowledge')).statusCode).toBe(403)
    expect((await sales('POST', '/api/admin/agent/knowledge/drafts', {})).statusCode).toBe(403)
    const owner = await login('staff@maplegrove.test')
    expect((await owner('GET', '/api/admin/agent/search?q=price')).statusCode).toBe(403)
  })

  it('make a draft with extra answers, show it, approve it, log it, and search it', async () => {
    const admin = await login('admin@pulse.test')
    const made = await admin('POST', '/api/admin/agent/knowledge/drafts', { extra: [{ question: 'Do you support Quebec businesses?', answer: 'Yes. The agent and the dashboards work in English and French.', url: '/pricing' }] })
    expect(made.statusCode).toBe(201)
    const { version } = made.json()

    const list = (await admin('GET', '/api/admin/agent/knowledge')).json()
    expect(list.draft).toMatchObject({ version, status: 'draft' })
    expect(list.draft.items.some((i) => i.source === 'custom:1' && i.url === '/pricing')).toBe(true)
    expect(list.live.status).toBe('published')

    expect((await admin('POST', `/api/admin/agent/knowledge/${version}/publish`)).json()).toEqual({ version })
    expect((await admin('POST', `/api/admin/agent/knowledge/${version}/publish`)).statusCode).toBe(409)
    const { rows } = await db.query(`select actor_id, details from activity_log where action = 'agent.knowledge_published' order by id desc limit 1`)
    expect(rows[0]).toEqual({ actor_id: IDS.users.admin, details: { version } })

    const search = (await admin('GET', `/api/admin/agent/search?q=${encodeURIComponent('Quebec businesses French')}`)).json()
    expect(search.results[0].source).toBe('custom:1')
  })

  it('refuse bad input with a readable message', async () => {
    const admin = await login('admin@pulse.test')
    const offer = await admin('POST', '/api/admin/agent/knowledge/drafts', { extra: [{ question: 'Any founding deal?', answer: 'Founding clients get C$50 off.' }] })
    expect(offer.statusCode).toBe(422)
    expect(offer.json().error.message).toMatch(/must never know/)
    expect((await admin('POST', '/api/admin/agent/knowledge/drafts', { extra: [{ question: 'Q?', answer: 'An answer.', url: 'https://elsewhere.example' }] })).statusCode).toBe(422)
    expect((await admin('POST', '/api/admin/agent/knowledge/abc/publish')).statusCode).toBe(404)
    expect((await admin('GET', '/api/admin/agent/search?q=')).statusCode).toBe(422)
  })
})

describe('local development keeps the knowledge in step with the pages', () => {
  it('publishes the pages once, does nothing while they match, and keeps answers an admin added', async () => {
    const MAPLE_FIRST = await ensureLocalSiteKnowledge(knowledge, MAPLE)
    expect(MAPLE_FIRST).toMatchObject({ version: expect.any(Number) })
    expect(await ensureLocalSiteKnowledge(knowledge, MAPLE)).toBeNull()

    // An older live version (as if the pages changed since), with one answer an admin added.
    const older = deskavoKnowledgeItems([{ question: 'Do you work with realtors?', answer: 'Yes, realtors use the Website Lead Desk.' }]).filter((i) => !i.source.startsWith('product:'))
    const { version } = await knowledge.draft({ businessId: MAPLE, items: older })
    await knowledge.publish({ businessId: MAPLE, version })

    const updated = await ensureLocalSiteKnowledge(knowledge, MAPLE)
    expect(updated.version).toBe(version + 1)
    const sources = new Set((await knowledge.passages(MAPLE, updated.version)).map((p) => p.source))
    expect(sources.has('product:ai-receptionist:does')).toBe(true)
    expect(sources.has('custom:1')).toBe(true)
    expect(await ensureLocalSiteKnowledge(knowledge, MAPLE)).toBeNull()
  })
})
