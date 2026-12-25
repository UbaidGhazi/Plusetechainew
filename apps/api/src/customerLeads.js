// One customer, one open lead, whichever of Deskavo's agents they reach: a phone call
// (voice/callLeads.js), the website chat (agent/outbox.js) or Deskavo's WhatsApp number
// (routes/whatsapp.js).
//
// The same customer: the same email, or the same phone number (only the last 10 digits count, so
// +1 or not does not matter). The customer is never told that we know them: a phone number or an
// email typed in a chat does not prove who they are.

const MAX_NOTE = 2000
export const UNKNOWN = 'Caller' // the name of a lead whose caller left no details

export const digits = (phone) => {
  const d = String(phone ?? '').replace(/\D/g, '').slice(-10)
  return d.length >= 7 ? d : null
}
const DIGITS_SQL = (column) => `right(regexp_replace(${column}, '\\D', '', 'g'), 10)`

export async function addNote(tx, leadId, body) {
  await tx.query('insert into notes (lead_id, body) values ($1, $2)', [leadId, body.slice(0, MAX_NOTE)])
}

/** Two requests from one customer at the same moment take turns, so they cannot both start a lead. */
export const lockCustomer = (tx, businessId, who) => tx.query('select pg_advisory_xact_lock(hashtext($1))', [`${businessId}:${who}`])

/** The newest lead of the same customer, open ones first; null for a new customer. leadIds: leads known to be theirs; except: a lead to leave out. */
export async function sameCustomer(tx, { businessId, phones = [], email = null, leadIds = [], except = null }) {
  const { rows: [lead] } = await tx.query(
    `select l.id, l.ref, l.contact_name, l.contact_phone, l.contact_email, l.request, l.next_action, l.status not in ('booked', 'closed') as open
       from leads l
      where l.business_id = $1 and l.request not like '%Browser test call.%' and l.id is distinct from $5::uuid
        and (l.id = any($2::uuid[])
          or ${DIGITS_SQL('l.contact_phone')} = any($3::text[])
          or lower(l.contact_email) = lower($4)
          or exists (select 1 from receptionist_calls c where c.lead_id = l.id and not c.test and ${DIGITS_SQL('c.caller_phone')} = any($3::text[])))
      order by open desc, l.created_at desc limit 1`,
    [businessId, leadIds, phones.map(digits).filter(Boolean), email, except],
  )
  return lead ?? null
}

/**
 * Puts a new request on the customer's open lead. The lead keeps its owner, status and name.
 * replaces: it becomes the lead's request (what it said before moves to a note); otherwise it is a
 * note and the lead's request stands. how: "called again", "wrote again in the website chat".
 */
export async function joinLead(tx, known, { contact, request, nextAction, due, replaces, how }) {
  const differs = [
    contact.name && contact.name !== UNKNOWN && known.contact_name !== UNKNOWN && contact.name.toLowerCase() !== known.contact_name.toLowerCase() ? `Name given this time: ${contact.name}` : null,
    contact.phone && known.contact_phone && digits(contact.phone) !== digits(known.contact_phone) ? `Number given this time: ${contact.phone}` : null,
    contact.email && known.contact_email && contact.email.toLowerCase() !== known.contact_email.toLowerCase() ? `Email given this time: ${contact.email}` : null,
  ].filter(Boolean)
  await addNote(tx, known.id, [
    replaces ? `The customer ${how} and the request was updated. Before this ${how.startsWith('called') ? 'call' : 'message'} it was:\n${known.request}` : `The customer ${how}.\n${request}`,
    ...differs,
  ].join('\n'))
  await tx.query(
    `update leads set contact_name = case when contact_name = '${UNKNOWN}' then coalesce($2, contact_name) else contact_name end,
            contact_phone = coalesce(contact_phone, $3), contact_email = coalesce(contact_email, $4),
            request = case when $5 then $6 else request end, next_action = case when $5 then $7 else next_action end,
            due_date = least(due_date, $8::date), version = version + 1, updated_at = now()
      where id = $1`,
    [known.id, contact.name ?? null, contact.phone ?? null, contact.email ?? null, replaces, request, nextAction, due],
  )
}
