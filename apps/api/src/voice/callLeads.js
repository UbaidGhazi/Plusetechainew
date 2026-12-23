import { createHash } from 'node:crypto'
import { nextBusinessDay, todayIn } from '@pulse/shared'
import { enqueueNotifications, staffOf } from '../notifications.js'

// One customer, one open lead (23 Dec 2026). A call saves its lead here, during the call (actions.js)
// and after it (summary.js):
//
// - The same call asking again (a new demo time) updates its own lead.
// - The same customer on another call, or already known from the website or WhatsApp, updates their
//   open lead. The lead keeps its owner, status and name. What it said before moves to a note, so
//   nothing is lost. The team is told again.
// - When their last lead is booked or closed, a new lead starts, with a note that points to it.
//
// The same customer: the same email, or the same phone number (the one they gave, or else the one
// they called from; only the last 10 digits count, so +1 or not does not matter). The caller is
// never told that we know them: a phone number does not prove who is calling. Browser test calls
// never touch a real lead.

/** A stable UUID for a text key (name-based, like UUID v5): the lead's idempotency key column is a uuid. */
export function keyUuid(key) {
  const h = createHash('sha1').update(`deskavo-voice:${key}`).digest('hex')
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16)
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`
}

const NEXT_ACTION = { demo_request: 'Book the demo', callback: 'Call back', no_details: 'Call back', missed: 'Call back' }
const MAIL_KIND = { demo_request: 'phone_demo', callback: 'phone_message', no_details: 'phone_callback', missed: 'phone_callback' }
const UNKNOWN = 'Caller' // the name of a lead whose caller left no details
const MAX_NOTE = 2000
const digits = (phone) => {
  const d = String(phone ?? '').replace(/\D/g, '').slice(-10)
  return d.length >= 7 ? d : null
}
const DIGITS_SQL = (column) => `right(regexp_replace(${column}, '\\D', '', 'g'), 10)`

/** The leads this call made or updated: [{ id, request, kind, inNote }]. inNote: its words went to a note, not the request. */
export async function leadsOfCall(db, call, kinds = ['demo_request', 'callback']) {
  const keys = kinds.map((k) => keyUuid(`${call.callSid}:${k}`))
  const { rows } = await db.query(
    `select id, request, next_action, idempotency_key::text as key, false as in_note from leads where idempotency_key = any($1::uuid[])
     union all
     select l.id, l.request, l.next_action, a.details->>'key', coalesce((a.details->>'inNote')::boolean, false)
       from activity_log a join leads l on l.id = a.entity_id
      where a.business_id = $2 and a.action = 'lead.called_again' and a.created_at > now() - interval '1 day' and a.details->>'key' = any($3::text[])`,
    [keys, call.businessId, keys],
  )
  return rows.map((r) => ({ id: r.id, request: r.request, nextAction: r.next_action, kind: kinds[keys.indexOf(r.key)], inNote: r.in_note }))
}

export async function addNote(tx, leadId, body) {
  await tx.query('insert into notes (lead_id, body) values ($1, $2)', [leadId, body.slice(0, MAX_NOTE)])
}

/** The newest lead of the same customer, open ones first; null for a new customer or a test call. */
async function sameCustomer(tx, { call, contact }) {
  if (call.test) return null
  const phone = digits(contact.phone ?? call.from)
  const fromThisCall = (await leadsOfCall(tx, call, Object.keys(NEXT_ACTION))).map((l) => l.id)
  const { rows: [lead] } = await tx.query(
    `select l.id, l.ref, l.contact_name, l.contact_phone, l.contact_email, l.request, l.next_action, l.status not in ('booked', 'closed') as open
       from leads l
      where l.business_id = $1 and l.request not like '%Browser test call.%'
        and (l.id = any($2::uuid[])
          or ${DIGITS_SQL('l.contact_phone')} = $3
          or lower(l.contact_email) = lower($4)
          or exists (select 1 from receptionist_calls c where c.lead_id = l.id and not c.test and ${DIGITS_SQL('c.caller_phone')} = $3))
      order by open desc, l.created_at desc limit 1`,
    [call.businessId, fromThisCall, phone, contact.email ?? null],
  )
  return lead ?? null
}

/**
 * Saves what a call left, in one transaction. contact: { name, phone, email }.
 * Returns { id, created, again }: again is true when it went on a lead from another call or channel.
 */
export async function saveCallLead(tx, { call, kind, contact, request }, { leadMailer = null } = {}) {
  const key = keyUuid(`${call.callSid}:${kind}`)
  // Two calls from one number at the same moment take turns, so they cannot both start a lead.
  await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`${call.businessId}:${digits(contact.phone ?? call.from) ?? contact.email ?? call.callSid}`])

  const mine = (await leadsOfCall(tx, call, [kind])).at(-1)
  if (mine && !mine.inNote && mine.nextAction === NEXT_ACTION[kind]) {
    await tx.query(
      `update leads set contact_name = case when $2::text is null or idempotency_key is distinct from $6 then contact_name else $2 end,
              contact_phone = coalesce($3, contact_phone), contact_email = coalesce($4, contact_email), request = $5, version = version + 1, updated_at = now()
        where id = $1`,
      [mine.id, contact.name ?? null, contact.phone ?? null, contact.email ?? null, request, key],
    )
    return { id: mine.id, created: false, again: false }
  }

  const { rows: [b] } = await tx.query('select tenant_id, time_zone from businesses where id = $1', [call.businessId])
  const due = nextBusinessDay(todayIn(b.time_zone))
  const log = (action, leadId, details) =>
    tx.query(`insert into activity_log (tenant_id, business_id, action, entity_type, entity_id, details) values ($1, $2, $3, 'lead', $4, $5)`, [
      b.tenant_id, call.businessId, action, leadId, JSON.stringify({ channel: 'phone', source: 'voice_agent', kind, ...details }),
    ])
  const tellTeam = async (leadId, again) => {
    await enqueueNotifications(tx, { userIds: await staffOf(tx, call.businessId), kind: 'lead.new', leadId, businessId: call.businessId })
    // Emailed to LEAD_ALERT_EMAIL once the call ends, so the email has the call summary too.
    if (!call.test) await leadMailer?.enqueue(tx, { leadId, businessId: call.businessId, kind: MAIL_KIND[kind], again })
  }

  const known = await sameCustomer(tx, { call, contact })
  if (known?.open) {
    // A demo request, or the first real details of an unknown caller, becomes the lead's request.
    // Anything else is one more message on a request that stands.
    const replaces = kind === 'demo_request' || (kind === 'callback' && known.contact_name === UNKNOWN)
    const differs = [
      contact.name && contact.name !== UNKNOWN && known.contact_name !== UNKNOWN && contact.name.toLowerCase() !== known.contact_name.toLowerCase() ? `Name given this time: ${contact.name}` : null,
      contact.phone && known.contact_phone && digits(contact.phone) !== digits(known.contact_phone) ? `Number given this time: ${contact.phone}` : null,
      contact.email && known.contact_email && contact.email.toLowerCase() !== known.contact_email.toLowerCase() ? `Email given this time: ${contact.email}` : null,
    ].filter(Boolean)
    await addNote(tx, known.id, [
      replaces ? `The customer called again and the request was updated. Before this call it was:\n${known.request}` : `The customer called again.\n${request}`,
      ...differs,
    ].join('\n'))
    await tx.query(
      `update leads set contact_name = case when contact_name = '${UNKNOWN}' then coalesce($2, contact_name) else contact_name end,
              contact_phone = coalesce(contact_phone, $3), contact_email = coalesce(contact_email, $4),
              request = case when $5 then $6 else request end, next_action = case when $5 then $7 else next_action end,
              due_date = least(due_date, $8::date), version = version + 1, updated_at = now()
        where id = $1`,
      [known.id, contact.name ?? null, contact.phone ?? null, contact.email ?? null, replaces, request, NEXT_ACTION[kind], due],
    )
    await log('lead.called_again', known.id, { key, inNote: !replaces })
    await tellTeam(known.id, true)
    return { id: known.id, created: false, again: true }
  }

  const { rows: [lead] } = await tx.query(
    `insert into leads (business_id, channel, contact_name, contact_email, contact_phone, request, status, next_action, due_date, idempotency_key)
     values ($1, 'phone', $2, $3, $4, $5, 'new', $6, $7, $8) returning id`,
    [call.businessId, contact.name ?? UNKNOWN, contact.email ?? null, contact.phone ?? null, request, NEXT_ACTION[kind], due, key],
  )
  if (known) await addNote(tx, lead.id, `This customer has an earlier lead: ${known.ref}.`)
  await log('lead.created', lead.id, { test: Boolean(call.test) })
  await tellTeam(lead.id, false)
  return { id: lead.id, created: true, again: false }
}
