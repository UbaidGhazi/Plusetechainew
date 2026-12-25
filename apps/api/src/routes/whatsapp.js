import { createHash } from 'node:crypto'
import {
  COMPLAINT_NEXT_ACTION,
  USAGE_WARN_RATIO,
  WA_CONVERSATION_GAP_HOURS,
  WA_MAX_AI_REPLIES,
  WA_TAKEOVER_MINUTES,
  WA_VOICE_MAX_SECONDS,
  cycleFor,
  fieldErrors,
  nextBusinessDay,
  todayIn,
  whatsappEventSchema,
} from '@pulse/shared'
import { ATTEMPT_HEADER, SIGNATURE_HEADER, verifySignature } from '@pulse/whatsapp'
import { sendError } from '../errors.js'
import { logActivity, logOncePerCycle } from '../activity.js'
import { addNote, digits, joinLead, lockCustomer, sameCustomer } from '../customerLeads.js'
import { enqueueNotifications, staffOf } from '../notifications.js'
import { createRulesAgent } from '../whatsapp/rulesAgent.js'

// WhatsApp agent (plan Section 12). The gateway (apps/whatsapp) posts signed events here and gets
// back the replies to send. This route owns every decision:
//
//   signature -> duplicate? -> which business owns the number -> plan and monthly limit
//   -> the customer's open conversation (a new one after 24 h of quiet counts once)
//   -> staff took over? stay quiet -> the agent's turn -> save the replies
//   -> collect and update the lead in the lead tracker (channel "whatsapp")
//
// Leads: the first message makes a lead for the business, with the customer's WhatsApp number,
// their WhatsApp name (or the name they give) and the request; staff get the usual new-lead alert.
// Later messages update that lead (name, request, next action), never make a second one for the
// same conversation. The lead tracker is where staff work it, as with phone and web leads.
//
// Limits: conversations per billing cycle (channel cap, else account allowance, else plan
// allowance `waConversations`; none set = unlimited). One 80% warning per cycle. At the cap the
// agent stops answering: the customer gets one "the team will reply" message and the lead is still
// saved. At most WA_MAX_AI_REPLIES AI replies per conversation, then staff take over.

const HOUR = 3_600_000
const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

export default async function whatsappRoutes(app, { secret, agent = createRulesAgent(), transcriber = null, notifier, rateLimit, siteAgent = null, siteBusinessId = null, siteUrl = 'https://deskavo.ca', now = () => Date.now() }) {
  const { db } = app
  const clock = () => new Date(now())

  // Signatures cover the exact bytes sent, so keep the raw body (this plugin's routes only).
  // Voice notes come as base64, so the body can be larger than other events.
  app.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: 5_000_000 }, (request, body, done) => {
    request.rawBody = body
    try {
      done(null, body ? JSON.parse(body) : {})
    } catch {
      const err = new Error('bad json')
      err.statusCode = 400
      done(err)
    }
  })

  /** The WhatsApp channel on a number, with its business, account and plan. Locked for the turn. */
  async function channelFor(q, number) {
    const { rows } = await q.query(
      `select c.id, c.state, c.monthly_limit, b.id as business_id, b.name, b.tenant_id, b.time_zone,
              coalesce(s.billing_day, t.billing_day) as billing_day, t.status as tenant_status,
              coalesce(p.allowances, '{}') || t.allowances as allowances
         from channels c join businesses b on b.id = c.business_id join tenants t on t.id = b.tenant_id
         left join subscriptions s on s.business_id = b.id
         left join plans p on p.code = s.plan_code and p.version = s.plan_version
        where c.kind = 'whatsapp' and c.phone_number = $1
        for update of c`,
      [number],
    )
    return rows[0] ?? null
  }

  const entryFor = (ch, action, level, details) => ({
    tenantId: ch.tenant_id, businessId: ch.business_id, action, entityType: 'channel', entityId: ch.id, level, details,
  })

  /** Conversations used this cycle against the limit; logs the 80% and cap warnings once. */
  async function usageOf(q, ch) {
    const cycle = cycleFor(todayIn(ch.time_zone, clock()), ch.billing_day)
    const limit = ch.monthly_limit ?? ch.allowances?.waConversations ?? null
    const { rows } = await q.query(
      `select count(*)::int as used from usage_events
        where business_id = $1 and kind = 'wa_conversation'
          and (occurred_at at time zone $2)::date between $3 and $4`,
      [ch.business_id, ch.time_zone, cycle.start, cycle.end],
    )
    return { used: rows[0].used, limit, cycle }
  }

  async function warnUsage(q, ch, { used, limit, cycle }) {
    if (limit == null || limit <= 0) return
    const details = { kind: 'wa_conversation', used, limit, cycleStart: cycle.start, cycleEnd: cycle.end }
    if (used >= limit * USAGE_WARN_RATIO) await logOncePerCycle(q, entryFor(ch, 'usage.warning', 'warning', details))
    if (used >= limit) await logOncePerCycle(q, entryFor(ch, 'usage.cap_reached', 'warning', details))
  }

  /** The customer's open conversation, or a new one (counted against the plan when under the limit). */
  async function conversationFor(q, ch, customer, name) {
    const { rows } = await q.query(
      `select * from wa_conversations
        where channel_id = $1 and customer_phone = $2 and last_message_at > $3
        order by last_message_at desc limit 1`,
      [ch.id, customer, new Date(now() - WA_CONVERSATION_GAP_HOURS * HOUR)],
    )
    if (rows[0]) {
      const usage = await usageOf(q, ch)
      return { conversation: rows[0], limited: !!rows[0].state?.limited, usage }
    }
    const usage = await usageOf(q, ch)
    const limited = usage.limit != null && usage.used >= usage.limit
    // The previous conversation's lead carries on, so one customer does not fill the tracker.
    const previous = await q.query(
      `select lead_id from wa_conversations c join leads l on l.id = c.lead_id
        where c.channel_id = $1 and c.customer_phone = $2 and l.status not in ('closed')
        order by c.last_message_at desc limit 1`,
      [ch.id, customer],
    )
    const created = await q.query(
      `insert into wa_conversations (business_id, channel_id, customer_phone, customer_name, state, lead_id, started_at, last_message_at)
       values ($1, $2, $3, $4, $5, $6, $7, $7) returning *`,
      [ch.business_id, ch.id, customer, name ? clip(name, 100) : null, JSON.stringify(limited ? { limited: true } : {}), previous.rows[0]?.lead_id ?? null, clock()],
    )
    const conversation = created.rows[0]
    if (!limited) {
      await q.query(
        `insert into usage_events (business_id, channel_kind, kind, quantity, occurred_at, provider_event_id, session_id)
         values ($1, 'whatsapp', 'wa_conversation', 1, $2, $3, $3)`,
        [ch.business_id, clock(), `wa:${conversation.id}`],
      )
      usage.used += 1
    }
    await warnUsage(q, ch, usage)
    return { conversation, limited, usage }
  }

  const saveMessage = (q, conversationId, { direction, sender, kind = 'text', body = null, source = null }) =>
    q.query(
      `insert into wa_messages (conversation_id, direction, sender, kind, body, source, created_at) values ($1, $2, $3, $4, $5, $6, $7)`,
      [conversationId, direction, sender, kind, body == null ? null : clip(body, 4000), source, clock()],
    )

  /**
   * Deskavo's own number: a customer who already has an open lead (from a call, the website or a form)
   * carries on with that one. Returns its id, or null to go on with the conversation's own lead.
   */
  async function joinKnownLead(q, ch, conversation, customer, change, after) {
    await lockCustomer(q, ch.business_id, digits(customer))
    const own = conversation.lead_id
      ? (await q.query('select id, ref, channel, status, owner_id, request from leads where id = $1 for update', [conversation.lead_id])).rows[0]
      : null
    if (own && !change.requestKind) return own.channel === 'whatsapp' ? null : own.id // chat lines stay in the chat, not on another channel's request
    const text = change.request?.trim() || change.append?.trim()
    if (!text) return null
    const contact = { name: change.name ? clip(change.name.trim(), 100) : null, phone: `+${customer}`, email: change.email ?? null }
    let known
    if (own && own.channel !== 'whatsapp') {
      known = (await q.query('select id, ref, contact_name, contact_phone, contact_email, request, next_action, true as open from leads where id = $1', [own.id])).rows[0]
      if (known.request.includes(text)) return own.id
    } else {
      known = await sameCustomer(q, { businessId: ch.business_id, phones: [customer, change.phone], email: change.email ?? null, except: own?.id ?? null })
      if (!known?.open) return null
      // Their WhatsApp lead is already being worked on: both stay, and point to each other.
      if (own && (own.status !== 'new' || own.owner_id)) {
        const mention = `This customer has another open lead: ${known.ref}.`
        const { rows } = await q.query('select 1 from notes where lead_id = $1 and body = $2', [own.id, mention])
        if (!rows.length) await addNote(q, own.id, mention)
        return null
      }
    }
    const replaces = ['demo_request', 'appointment'].includes(change.requestKind) && known.next_action !== COMPLAINT_NEXT_ACTION
    await joinLead(q, known, {
      contact, request: clip(text, 1000), nextAction: clip(change.nextAction ?? 'Reply on WhatsApp', 200),
      due: nextBusinessDay(todayIn(ch.time_zone, clock())), replaces, how: 'wrote on WhatsApp',
    })
    const log = (action, entityId, details) => logActivity(q, { tenantId: ch.tenant_id, businessId: ch.business_id, action, entityType: 'lead', entityId, details })
    await log('lead.called_again', known.id, { channel: 'whatsapp', conversationId: conversation.id })
    if (own && own.id !== known.id) {
      // This chat's own lead, made before the customer gave their email: nothing is lost, one stays open.
      await addNote(q, known.id, `From WhatsApp lead ${own.ref}:\n${own.request}`)
      await addNote(q, own.id, `The same customer as ${known.ref}, which carries on. This lead was closed.`)
      await q.query(`update leads set status = 'closed', updated_at = now(), version = version + 1 where id = $1`, [own.id])
      await log('lead.status_changed', own.id, { from: own.status, to: 'closed' })
    }
    if (!own) {
      await enqueueNotifications(q, { userIds: await staffOf(q, ch.business_id), kind: 'lead.new', leadId: known.id, businessId: ch.business_id })
      after.push(() => notifier?.kick())
    }
    return known.id
  }

  /** Create or update the conversation's lead from what the agent collected. Returns the lead id. */
  async function applyLead(q, ch, conversation, customer, pushName, change, after) {
    if (ch.business_id === siteBusinessId) {
      const joined = await joinKnownLead(q, ch, conversation, customer, change, after)
      if (joined) return joined
    }
    const name = change.name ? clip(change.name.trim(), 100) : null
    if (!conversation.lead_id) {
      const request = change.request?.trim() || change.append?.trim()
      if (!request) return null
      const today = todayIn(ch.time_zone, clock())
      const { rows } = await q.query(
        `insert into leads (business_id, channel, contact_name, contact_phone, request, status, next_action, due_date)
         values ($1, 'whatsapp', $2, $3, $4, 'new', $5, $6) returning id, ref`,
        [ch.business_id, name ?? (pushName ? clip(pushName, 100) : `WhatsApp +${customer}`), `+${customer}`, clip(request, 1000), clip(change.nextAction ?? 'Reply on WhatsApp', 200), nextBusinessDay(today)],
      )
      const lead = rows[0]
      await logActivity(q, {
        tenantId: ch.tenant_id, businessId: ch.business_id, action: 'lead.created', entityType: 'lead', entityId: lead.id,
        details: { channel: 'whatsapp', conversationId: conversation.id },
      })
      await enqueueNotifications(q, { userIds: await staffOf(q, ch.business_id), kind: 'lead.new', leadId: lead.id, businessId: ch.business_id })
      after.push(() => notifier?.kick())
      return lead.id
    }

    const { rows } = await q.query('select id, contact_name, contact_email, request, next_action, status from leads where id = $1 for update', [conversation.lead_id])
    const lead = rows[0]
    if (!lead) return null
    const fields = {}
    if (name && name !== lead.contact_name) fields.contact_name = name
    if (change.request && !lead.request.includes(change.request.trim())) fields.request = clip(`${lead.request}\n${change.request.trim()}`, 1000)
    else if (change.append && !lead.request.includes(change.append.trim())) fields.request = clip(`${lead.request}\n${change.append.trim()}`, 1000)
    if (change.email && !lead.contact_email) fields.contact_email = change.email
    if (change.nextAction && change.nextAction !== lead.next_action) fields.next_action = clip(change.nextAction, 200)
    const names = Object.keys(fields)
    if (!names.length) return lead.id
    await q.query(
      `update leads set ${names.map((f, i) => `${f} = $${i + 2}`).join(', ')}, updated_at = now(), version = version + 1 where id = $1`,
      [lead.id, ...names.map((f) => fields[f])],
    )
    // Field names only, never the values (no personal data in logs).
    const FIELD = { contact_name: 'name', contact_email: 'email', request: 'request', next_action: 'nextAction' }
    await logActivity(q, {
      tenantId: ch.tenant_id, businessId: ch.business_id, action: 'whatsapp.lead_updated', entityType: 'lead', entityId: lead.id,
      details: { fields: names.map((f) => FIELD[f]) },
    })
    return lead.id
  }

  async function onMessage(q, ch, event, after) {
    const { conversation, limited } = await conversationFor(q, ch, event.from, event.name)
    // The chat so far (latest 10 messages with text), for the agent's context.
    const { rows: earlier } = await q.query(
      `select sender, body from wa_messages where conversation_id = $1 and body is not null order by id desc limit 10`,
      [conversation.id],
    )
    const history = earlier.reverse().map((m) => ({ from: m.sender, text: m.body }))
    for (const p of event.parts) {
      // A voice note is kept as its transcript (the words only).
      await saveMessage(q, conversation.id, { direction: 'in', sender: 'customer', kind: p.kind, body: p.kind === 'other' ? null : (p.text ?? null) })
    }
    const paused = conversation.paused_until && new Date(conversation.paused_until) > clock()

    let turn
    const site = event.site // Deskavo's own number: the website agent already answered (askSiteAgent)
    if (site && !paused && !limited && ch.state === 'on') {
      turn = {
        replies: [site.text],
        source: site.request ? 'booking' : 'answer',
        language: site.locale ?? conversation.language,
        state: { ...(conversation.state ?? {}), ...site.state },
        lead: leadFromSite(site),
        aiReply: true,
      }
    } else if (paused) {
      // Staff are answering this chat themselves: keep the lead up to date, say nothing.
      const text = event.parts.filter((p) => p.text?.trim()).map((p) => p.text).join('\n')
      turn = { replies: [], source: 'paused', language: conversation.language, state: conversation.state, lead: text ? { append: text } : {}, aiReply: false }
    } else {
      const overCap = conversation.ai_replies >= WA_MAX_AI_REPLIES
      const input = {
        business: { id: ch.business_id, name: ch.name, timeZone: ch.time_zone },
        conversation: { id: conversation.id, state: conversation.state, language: conversation.language, aiReplies: conversation.ai_replies, leadId: conversation.lead_id },
        parts: event.parts,
        history,
        pushName: event.name ?? null,
        // Fallback: staff answer this number; the assistant only says the team will reply.
        limited: limited || overCap || ch.state === 'fallback',
      }
      try {
        turn = await agent.turn(input, { q })
      } catch (err) {
        after.push(() => app.log.warn({ err }, 'whatsapp agent failed; rules-only answer used'))
        turn = await createRulesAgent().turn(input)
      }
    }

    const leadId = await applyLead(q, ch, conversation, event.from, event.name, turn.lead ?? {}, after)
    const state = await handOff(q, ch, conversation, turn, leadId, after)
    // The customer asked for a person: stay quiet while the team picks it up.
    if (turn.pause) await q.query('update wa_conversations set paused_until = $2 where id = $1', [conversation.id, new Date(now() + WA_TAKEOVER_MINUTES * 60_000)])
    for (const text of turn.replies) await saveMessage(q, conversation.id, { direction: 'out', sender: 'agent', body: text, source: turn.source })
    await q.query(
      `update wa_conversations
          set state = $2, language = $3, ai_replies = ai_replies + $4, lead_id = coalesce($5, lead_id),
              customer_name = coalesce($6, customer_name), last_message_at = $7
        where id = $1`,
      [conversation.id, JSON.stringify(state ?? {}), turn.language ?? conversation.language, turn.aiReply ? turn.replies.length : 0, leadId, turn.lead?.name ?? null, clock()],
    )
    return { actions: turn.replies.map((text) => ({ type: 'send', text })) }
  }

  // ---------- Deskavo's own WhatsApp number: the website agent answers ----------
  // On the number of Deskavo's own business (INQUIRY_BUSINESS_ID) customers get the same agent as the
  // chat on deskavo.ca: answers about Deskavo, plans and prices, and books a demo or an appointment.
  // Each WhatsApp customer is one lead; a demo request goes onto that lead, not a new one. If they
  // already have an open lead from a call or the website, it is that one (joinKnownLead).
  // Runs before the event's transaction (it writes its own chat rows); the event id is its message
  // id, so a repeated event gets the stored answer.

  const REQUEST_NEXT = { demo_request: 'Book the demo', appointment: 'Book the appointment', handoff: 'Reply to their question' }
  const REQUEST_LABEL = { demo_request: 'Demo request', appointment: 'Appointment request', handoff: 'Asked for a person' }

  function leadFromSite(site) {
    const lead = { append: site.said }
    const r = site.request
    if (!r) return lead
    const p = r.payload ?? {}
    const details = [
      p.email && `email ${p.email}`, p.phone && `phone ${p.phone}`, p.businessName && `business ${p.businessName}`, p.preferredTime && `prefers ${p.preferredTime}`,
    ].filter(Boolean).join(', ')
    return { ...lead, requestKind: r.kind, email: p.email ?? undefined, phone: p.phone ?? undefined, name: p.name ?? undefined, request: `${REQUEST_LABEL[r.kind] ?? 'Request'}${details ? `: ${details}` : ''}`, nextAction: REQUEST_NEXT[r.kind] ?? 'Reply on WhatsApp' }
  }

  // The demo offer is a line in the website chat; in WhatsApp it comes at most every third reply.
  const OFFER_EVERY = 3
  const BUTTON_WORDS = [
    [/^\s*(book\s+(a\s+)?)?(free\s+)?demo[\s.!]*$/i, 'I would like to book a demo'],
    [/^\s*(book\s+(an\s+)?)?appointment[\s.!]*$/i, 'I would like to book an appointment'],
  ]

  /** What the customer gets once a demo or appointment request is sent: every detail, one per line. */
  function requestSummary(request, customer) {
    const p = request.payload ?? {}
    const title = { demo_request: 'Your demo request', appointment: 'Your appointment request', handoff: 'Your request' }[request.kind] ?? 'Your request'
    const rows = [
      ['Name', p.name],
      ['Email', p.email],
      ['Mobile', p.phone ?? `+${customer}`],
      ['WhatsApp', `+${customer}`],
      ['Business', p.businessName],
      ['Preferred day and time', p.preferredTime],
      ['Status', request.kind === 'handoff' ? 'With the team' : 'Waiting for the team to confirm the time'],
    ].filter(([, v]) => v)
    return [`*${title}*`, ...rows.map(([k, v]) => `• *${k}:* ${v}`), 'Reply here if anything needs changing.'].join('\n')
  }

  /** The website agent's reply as one WhatsApp message: text, a link, and (sometimes) the demo offer. */
  function siteReplyText(reply, withOffer) {
    const lines = [reply.text]
    if (reply.link?.href) lines.push(`${reply.link.title}: ${new URL(reply.link.href, siteUrl).href}`)
    if (reply.offer && withOffer) lines.push('', `${reply.offer.text} Reply "demo" or "appointment".`)
    return lines.join('\n').trim()
  }

  /** The website agent keys messages by UUID: the same event id always gives the same one. */
  const uuidFrom = (id) => {
    const h = createHash('sha256').update(`wa:${id}`).digest('hex')
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
  }

  async function askSiteAgent(event) {
    if (!siteAgent || !siteBusinessId || event.type !== 'message') return
    const said = event.parts.filter((p) => p.text?.trim()).map((p) => p.text.trim()).join('\n')
    if (!said) return
    try {
      const ch = await channelFor(db, event.channelNumber)
      if (!ch || ch.business_id !== siteBusinessId || ch.state !== 'on') return
      const { rows } = await db.query(
        `select state, paused_until from wa_conversations where channel_id = $1 and customer_phone = $2 order by last_message_at desc limit 1`,
        [ch.id, event.from],
      )
      if (rows[0]?.paused_until && new Date(rows[0].paused_until) > clock()) return
      const saved = rows[0]?.state ?? {}
      let chatId = saved.siteChatId
      // "demo" or "appointment" answers the offer, like the website chat's buttons.
      const text = BUTTON_WORDS.find(([re]) => re.test(said))?.[1] ?? said.slice(0, 1000)
      const ask = () => siteAgent.reply({ chatId, messageId: uuidFrom(event.id), text, keepRequests: true })
      let result = chatId ? await ask() : { status: 'gone' }
      if (result.status === 'gone') {
        // A new chat (the last one closed after 30 quiet minutes) keeps what the customer told us.
        chatId = await siteAgent.startChat({ locale: 'en', state: saved.siteMemory ? { memory: saved.siteMemory } : {} })
        result = await ask()
      }
      if (!['ok', 'repeat'].includes(result.status) || !result.reply?.text) return
      const turns = (saved.siteTurns ?? 0) + 1
      const offerDue = turns - (saved.siteOfferAt ?? -OFFER_EVERY) >= OFFER_EVERY
      const offered = Boolean(result.reply.offer) && offerDue
      event.site = {
        chatId, said, request: result.requests?.[0] ?? null,
        text: [siteReplyText(result.reply, offered), ...(result.requests?.[0] ? ['', requestSummary(result.requests[0], event.from)] : [])].join('\n'),
        state: { siteChatId: chatId, siteTurns: turns, siteOfferAt: offered ? turns : saved.siteOfferAt, ...(result.memory ? { siteMemory: result.memory } : {}) },
      }
    } catch (err) {
app.log.warn({ err: err?.message }, 'whatsapp: website agent failed; the WhatsApp agent answers')
    }
  }

  async function onStaffMessage(q, ch, event) {
    const { rows } = await q.query(
      `select id, lead_id, paused_until from wa_conversations where channel_id = $1 and customer_phone = $2
        order by last_message_at desc limit 1 for update`,
      [ch.id, event.to],
    )
    const c = rows[0]
    if (!c) return { actions: [] }
    await q.query('update wa_conversations set paused_until = $2, last_message_at = $3 where id = $1', [c.id, new Date(now() + WA_TAKEOVER_MINUTES * 60_000), clock()])
    await saveMessage(q, c.id, { direction: 'out', sender: 'staff' })
    // On the lead's history once per take-over, not per message.
    const wasPaused = c.paused_until && new Date(c.paused_until) > clock()
    if (c.lead_id && !wasPaused) {
      await logActivity(q, {
        tenantId: ch.tenant_id, businessId: ch.business_id, action: 'whatsapp.staff_replied', entityType: 'lead', entityId: c.lead_id,
        details: { minutes: WA_TAKEOVER_MINUTES },
      })
    }
    return { actions: [] }
  }

  // Turns that need a person. Staff hear about each at most once an hour per conversation.
  const HANDOFF_SOURCES = new Set(['handoff', 'booking', 'person', 'limit'])
  const ALERT_GAP_MS = 60 * 60_000

  async function handOff(q, ch, conversation, turn, leadId, after) {
    if (!leadId || !HANDOFF_SOURCES.has(turn.source) || !turn.replies.length) return turn.state
    const state = { ...(turn.state ?? {}) }
    if (state.alertedAt && clock() - new Date(state.alertedAt) < ALERT_GAP_MS) return state
    state.alertedAt = clock().toISOString()
    await logActivity(q, {
      tenantId: ch.tenant_id, businessId: ch.business_id, action: 'whatsapp.handoff', entityType: 'lead', entityId: leadId,
      details: { reason: turn.source },
    })
    // A new lead already sent the usual "new lead" alert.
    if (conversation.lead_id) {
      await enqueueNotifications(q, { userIds: await staffOf(q, ch.business_id), kind: 'lead.waiting', leadId, businessId: ch.business_id })
      after.push(() => notifier?.kick())
    }
    return state
  }

  async function onConnection(q, ch, event) {
    if (event.status === 'connected') app.waLinkCodes?.clear(ch.id)
    await q.query('update channels set link_status = $2, link_seen_at = $3, updated_at = now() where id = $1', [ch.id, event.status, clock()])
    if (event.status === 'needs_relink') await logActivity(q, entryFor(ch, 'whatsapp.needs_relink', 'warning', {}))
    return { actions: [] }
  }

  /**
   * Voice notes become words before the database work starts (a transcript takes seconds, and the
   * transaction should not wait on it). Each voice part gets `text` (what was said), `language`, or
   * `voice: 'too_long' | 'unclear' | 'unheard'`. The audio is dropped here and never stored.
   */
  async function hearVoiceNotes(event) {
    if (event.type !== 'message') return
    const voices = event.parts.filter((p) => p.kind === 'voice')
    if (!voices.length) return
    const seen = await db.query('select 1 from wa_events where id = $1', [event.id])
    for (const p of voices) {
      const audio = p.audio
      delete p.audio
      delete p.text // only our own transcript counts as what was said
      if (seen.rows[0]) continue // a repeat: the stored answer is sent again, no need to listen
      if ((p.seconds ?? 0) > WA_VOICE_MAX_SECONDS) p.voice = 'too_long'
      else if (!transcriber || !audio) p.voice = 'unheard'
      else {
        try {
          const heard = await transcriber.transcribe({ mime: p.mime || 'audio/ogg', data: audio })
          if (heard.text) {
            p.text = heard.text.slice(0, 4000)
            if (heard.language !== 'other') p.language = heard.language
          } else p.voice = 'unclear'
        } catch (err) {
          app.log.warn({ err: err?.message }, 'whatsapp voice note not transcribed')
          p.voice = 'unheard'
        }
      }
    }
  }

  app.post('/api/whatsapp/events', { config: { access: 'visitor', crossSite: true, rateLimit } }, async (request, reply) => {
    if (!secret) {
      return reply.code(503).send({ error: { code: 'whatsapp_not_configured', message: 'The WhatsApp agent is not set up here.' } })
    }
    const check = verifySignature(secret, request.rawBody ?? '', request.headers[SIGNATURE_HEADER], { now: now() })
    if (check !== 'ok') return sendError(reply, 401)
    const parsed = whatsappEventSchema.safeParse(request.body ?? {})
    if (!parsed.success) return sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
    const event = parsed.data
    await hearVoiceNotes(event)
    await askSiteAgent(event)
    const attempt = Math.max(1, Math.min(Number(request.headers[ATTEMPT_HEADER]) || 1, 100))

    const after = []
    const unknownNumber = new Error('unknown number')
    const result = await db
      .transaction(async (tx) => {
        const fresh = await tx.query(
          'insert into wa_events (id, type, attempts) values ($1, $2, $3) on conflict (id) do nothing returning id',
          [event.id, event.type, attempt],
        )
        if (!fresh.rows[0]) {
          // A repeat of an event already handled: same answer, nothing counted or sent twice.
          const { rows } = await tx.query('update wa_events set attempts = attempts + 1 where id = $1 returning response', [event.id])
          return { status: 200, body: { ...(rows[0].response ?? { actions: [] }), duplicate: true } }
        }
        const ch = await channelFor(tx, event.channelNumber)
        if (!ch) throw unknownNumber // roll back, so the event id is not kept for a number we don't know
        let body
        if (event.type === 'connection') body = await onConnection(tx, ch, event)
        else if (event.type === 'qr') {
          app.waLinkCodes?.set(ch.id, event.qr) // memory only: shown to the owner, never stored
          body = { actions: [] }
        }
        else if (ch.tenant_status !== 'active' || ch.state === 'off') body = { actions: [] }
        else if (event.type === 'staff_message') body = await onStaffMessage(tx, ch, event)
        else body = await onMessage(tx, ch, event, after)
        await tx.query('update wa_events set response = $2 where id = $1', [event.id, JSON.stringify(body)])
        return { status: 200, body }
      })
      .catch((err) => {
        if (err === unknownNumber) return { status: 404 }
        throw err
      })
    if (result.status !== 200) return sendError(reply, result.status)
    for (const task of after) Promise.resolve().then(task).catch((err) => app.log.error({ err }, 'whatsapp follow-up failed'))
    return result.body
  })
}
