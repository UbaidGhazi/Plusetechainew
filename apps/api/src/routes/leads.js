import {
  dueDateProblem,
  fieldErrors,
  leadListQuerySchema,
  leadPatchSchema,
  manualLeadSchema,
  noteCreateSchema,
  toCsv,
  todayIn,
  LEAD_CHANNEL_LABELS,
  LEAD_STATUS_LABELS,
  USER_ROLES,
} from '@pulse/shared'
import { sendError } from '../errors.js'
import { enqueueNotifications } from '../notifications.js'

// Every signed-in role, limited to businesses whose plan opens the Leads screen (lead staff: Pulse's own).
const LEADS = { access: USER_ROLES, screen: 'leads' }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NOT_MEMBER = { ownerId: ['Choose someone from this business.'] }

// Overdue (spec 11): the due date has passed in the business's own time zone and the status is
// not Booked or Closed. Worked out on every read, never stored.
export const OVERDUE_SQL = `(l.due_date is not null and l.status not in ('booked', 'closed')
  and l.due_date < (now() at time zone b.time_zone)::date)`

const LEAD_SELECT = `
  select l.id, l.ref, l.business_id, b.name as business_name, b.tenant_id, l.channel,
         l.contact_name, l.contact_email, l.contact_phone, l.request, l.owner_id, u.name as owner_name,
         l.status, l.next_action, l.due_date::text as due_date, l.created_at, l.updated_at, l.version,
         ${OVERDUE_SQL} as overdue
    from leads l
    join businesses b on b.id = l.business_id
    left join users u on u.id = l.owner_id`

/** leadSchema shape from a LEAD_SELECT row. */
export function leadView(r) {
  return {
    id: r.id,
    ref: r.ref,
    businessId: r.business_id,
    businessName: r.business_name,
    channel: r.channel,
    contact: { name: r.contact_name, email: r.contact_email, phone: r.contact_phone },
    request: r.request,
    ownerId: r.owner_id,
    ownerName: r.owner_name,
    status: r.status,
    nextAction: r.next_action,
    dueDate: r.due_date,
    overdue: r.overdue,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
    version: r.version,
  }
}

/** Collects SQL conditions and their parameters. */
function whereBuilder() {
  const conditions = []
  const params = []
  return {
    add(sql, ...values) {
      const placeholders = values.map((v) => {
        params.push(v)
        return `$${params.length}`
      })
      conditions.push(sql.replace(/\?/g, () => placeholders.shift()))
    },
    sql: () => (conditions.length ? `where ${conditions.join(' and ')}` : ''),
    params,
  }
}

/** Limits a query to the user's businesses (admins: all), plus an optional businessId filter. */
function scopeConditions(where, request, businessId) {
  if (!request.scope.all) where.add('l.business_id = any(?::uuid[])', request.scope.businessIds)
  if (businessId) where.add('l.business_id = ?', businessId)
}

function filterConditions(where, request, query) {
  scopeConditions(where, request, query.businessId)
  if (query.tab === 'open') where.add(`l.status not in ('booked', 'closed')`)
  if (query.tab === 'done') where.add(`l.status in ('booked', 'closed')`)
  if (query.tab === 'overdue') where.add(OVERDUE_SQL)
  if (query.tab === 'mine') where.add('l.owner_id = ?', request.user.id)
  if (query.status) where.add('l.status = ?', query.status)
  if (query.channel) where.add('l.channel = ?', query.channel)
  if (query.overdue === true) where.add(OVERDUE_SQL)
  if (query.overdue === false) where.add(`not ${OVERDUE_SQL}`)
  if (query.owner === 'me') where.add('l.owner_id = ?', request.user.id)
  else if (query.owner === 'none') where.add('l.owner_id is null')
  else if (query.owner) where.add('l.owner_id = ?', query.owner)
  if (query.q) {
    const like = `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    where.add(
      `(l.ref ilike ? or l.contact_name ilike ? or l.contact_email ilike ? or l.contact_phone ilike ? or l.request ilike ?)`,
      like, like, like, like, like,
    )
  }
}

const ORDER = `order by ${OVERDUE_SQL} desc, l.due_date asc nulls last, l.created_at desc, l.ref desc`

export default async function leadRoutes(app, { notifier }) {
  const { db } = app

  const parseQuery = (request, reply, schema) => {
    const parsed = schema.safeParse(request.query ?? {})
    if (!parsed.success) {
      sendError(reply, 400, { fieldErrors: fieldErrors(parsed.error) })
      return null
    }
    return parsed.data
  }

  /** The lead if the user may see it; null otherwise (callers answer 404 either way). */
  async function findLead(q, request, id, { lock = false } = {}) {
    if (!UUID.test(id)) return null
    const { rows } = await q.query(`${LEAD_SELECT} where l.id = $1 ${lock ? 'for update of l' : ''}`, [id])
    const row = rows[0]
    return row && request.inScope(row.business_id) ? row : null
  }

  const isMember = async (q, userId, businessId) =>
    (
      await q.query(
        `select 1 from memberships m join users u on u.id = m.user_id
          where m.user_id = $1 and m.business_id = $2 and u.status = 'active'`,
        [userId, businessId],
      )
    ).rows.length > 0

  const log = (q, request, lead, action, details) =>
    q.query(
      `insert into activity_log (tenant_id, business_id, actor_id, action, entity_type, entity_id, details)
       values ($1, $2, $3, $4, 'lead', $5, $6)`,
      [lead.tenant_id, lead.business_id, request.user.id, action, lead.id, JSON.stringify(details)],
    )

  // ---------- list, counts, export ----------

  app.get('/api/leads', { config: LEADS }, async (request, reply) => {
    const query = parseQuery(request, reply, leadListQuerySchema)
    if (!query) return reply
    if (query.businessId && !request.inScope(query.businessId)) return sendError(reply, 404)

    const where = whereBuilder()
    filterConditions(where, request, query)
    const from = `from leads l join businesses b on b.id = l.business_id left join users u on u.id = l.owner_id`
    // Tile counts cover every lead the user can see (in the chosen business), whatever the filters.
    const scope = whereBuilder()
    scopeConditions(scope, request, query.businessId)
    const [{ rows: [{ n: total }] }, items, { rows: [counts] }] = await db.together((q) => Promise.all([
      q.query(`select count(*)::int as n ${from} ${where.sql()}`, where.params),
      q.query(
        `${LEAD_SELECT} ${where.sql()} ${ORDER} limit ${query.pageSize} offset ${(query.page - 1) * query.pageSize}`,
        where.params,
      ),
      q.query(
        `select count(*) filter (where l.status = 'new')::int as new,
                count(*) filter (where l.status = 'follow_up_due')::int as "followUpDue",
                count(*) filter (where ${OVERDUE_SQL})::int as overdue,
                count(*) filter (where l.status = 'booked')::int as booked,
                count(*) filter (where l.status = 'in_progress')::int as "inProgress",
                count(*) filter (where l.status not in ('booked', 'closed'))::int as open,
                count(*) filter (where l.status in ('booked', 'closed'))::int as done
           ${from} ${scope.sql()}`,
        scope.params,
      ),
    ]))

    return { items: items.rows.map(leadView), total, page: query.page, pageSize: query.pageSize, counts }
  })

  app.get('/api/leads/export', { config: LEADS }, async (request, reply) => {
    const query = parseQuery(request, reply, leadListQuerySchema)
    if (!query) return reply
    if (query.businessId && !request.inScope(query.businessId)) return sendError(reply, 404)
    const where = whereBuilder()
    filterConditions(where, request, query)
    const { rows } = await db.query(`${LEAD_SELECT} ${where.sql()} ${ORDER}`, where.params)
    const csv = toCsv(rows.map(leadView), [
      ['Reference', (l) => l.ref],
      ['Business', (l) => l.businessName],
      ['Channel', (l) => LEAD_CHANNEL_LABELS[l.channel]],
      ['Created', (l) => l.createdAt],
      ['Contact name', (l) => l.contact.name],
      ['Email', (l) => l.contact.email],
      ['Phone', (l) => l.contact.phone],
      ['Request', (l) => l.request],
      ['Owner', (l) => l.ownerName],
      ['Status', (l) => LEAD_STATUS_LABELS[l.status]],
      ['Next action', (l) => l.nextAction],
      ['Due date', (l) => l.dueDate],
      ['Overdue', (l) => (l.overdue ? 'Yes' : 'No')],
    ])
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="leads-${todayIn('America/Toronto')}.csv"`)
      .header('Cache-Control', 'no-store')
      .send(csv)
  })

  // ---------- one lead ----------

  app.get('/api/leads/:id', { config: LEADS }, async (request, reply) => {
    const lead = await findLead(db, request, request.params.id)
    // Same answer for "does not exist" and "belongs to another business" (acceptance test 7).
    return lead ? leadView(lead) : sendError(reply, 404)
  })

  app.post('/api/leads', { config: LEADS }, async (request, reply) => {
    const parsed = manualLeadSchema.safeParse(request.body ?? {})
    if (!parsed.success) return sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
    const input = parsed.data
    if (!request.inScope(input.businessId)) return sendError(reply, 404)

    const result = await db.transaction(async (tx) => {
      if (input.ownerId && !(await isMember(tx, input.ownerId, input.businessId))) return { invalid: NOT_MEMBER }
      const { rows } = await tx.query(
        `insert into leads (business_id, channel, contact_name, contact_email, contact_phone, request,
                            owner_id, status, next_action, due_date)
         values ($1, $10, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
        [
          input.businessId, input.name, input.email ?? null, input.phone ?? null, input.request,
          input.ownerId ?? null, input.status, input.nextAction ?? null, input.dueDate ?? null, input.source,
        ],
      )
      const lead = await findLead(tx, request, rows[0].id)
      await log(tx, request, lead, 'lead.created', { channel: input.source })
      if (lead.owner_id) {
        await log(tx, request, lead, 'lead.assigned', { ownerId: lead.owner_id, ownerName: lead.owner_name })
        if (lead.owner_id !== request.user.id) {
          await enqueueNotifications(tx, { userIds: [lead.owner_id], kind: 'lead.assigned', leadId: lead.id, businessId: lead.business_id })
        }
      }
      return { lead }
    })
    if (result.invalid) return sendError(reply, 422, { fieldErrors: result.invalid })
    notifier.kick()
    return reply.code(201).send(leadView(result.lead))
  })

  app.patch('/api/leads/:id', { config: LEADS }, async (request, reply) => {
    const parsed = leadPatchSchema.safeParse(request.body ?? {})
    if (!parsed.success) return sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
    const patch = parsed.data

    const result = await db.transaction(async (tx) => {
      const lead = await findLead(tx, request, request.params.id, { lock: true })
      if (!lead) return { status: 404 }
      if (lead.version !== patch.version) return { status: 409, current: leadView(lead) }

      const next = {
        owner_id: patch.ownerId !== undefined ? patch.ownerId : lead.owner_id,
        status: patch.status ?? lead.status,
        next_action: patch.nextAction !== undefined ? patch.nextAction || null : lead.next_action,
        due_date: patch.dueDate !== undefined ? patch.dueDate : lead.due_date,
        request: patch.request ?? lead.request,
        contact_name: patch.contact?.name ?? lead.contact_name,
        contact_email: patch.contact && 'email' in patch.contact ? (patch.contact.email ?? null) : lead.contact_email,
        contact_phone: patch.contact && 'phone' in patch.contact ? (patch.contact.phone ?? null) : lead.contact_phone,
      }
      // Rules checked on the merged record, not only on the fields sent.
      if (!next.contact_email && !next.contact_phone) return { status: 422, fieldErrors: { 'contact.email': ['Enter an email or phone number.'] } }
      const due = dueDateProblem({ status: next.status, dueDate: next.due_date })
      if (due) return { status: 422, fieldErrors: { dueDate: [due] } }
      if (next.owner_id && next.owner_id !== lead.owner_id && !(await isMember(tx, next.owner_id, lead.business_id))) {
        return { status: 422, fieldErrors: NOT_MEMBER }
      }

      await tx.query(
        `update leads set owner_id = $2, status = $3, next_action = $4, due_date = $5, request = $6,
                contact_name = $7, contact_email = $8, contact_phone = $9, version = version + 1, updated_at = now()
          where id = $1`,
        [lead.id, next.owner_id, next.status, next.next_action, next.due_date, next.request, next.contact_name, next.contact_email, next.contact_phone],
      )
      const updated = await findLead(tx, request, lead.id)

      if (next.owner_id !== lead.owner_id) {
        await log(tx, request, lead, 'lead.assigned', { ownerId: next.owner_id, ownerName: updated.owner_name })
        if (next.owner_id && next.owner_id !== request.user.id) {
          await enqueueNotifications(tx, { userIds: [next.owner_id], kind: 'lead.assigned', leadId: lead.id, businessId: lead.business_id })
        }
      }
      if (next.status !== lead.status) await log(tx, request, lead, 'lead.status_changed', { from: lead.status, to: next.status })
      // Corrections record field names only, never the values (no personal data in logs).
      const corrected = ['contact_name', 'contact_email', 'contact_phone', 'request']
        .filter((k) => next[k] !== lead[k])
        .map((k) => ({ contact_name: 'name', contact_email: 'email', contact_phone: 'phone', request: 'request' })[k])
      if (corrected.length) await log(tx, request, lead, 'lead.corrected', { fields: corrected })
      if (next.next_action !== lead.next_action) {
        await log(tx, request, lead, 'lead.updated', { field: 'nextAction', from: lead.next_action, to: next.next_action })
      }
      if (next.due_date !== lead.due_date) {
        await log(tx, request, lead, 'lead.updated', { field: 'dueDate', from: lead.due_date, to: next.due_date })
      }
      return { status: 200, lead: updated }
    })

    if (result.status === 404) return sendError(reply, 404)
    if (result.status === 409) return sendError(reply, 409, { current: result.current })
    if (result.status === 422) return sendError(reply, 422, { fieldErrors: result.fieldErrors })
    notifier.kick()
    return leadView(result.lead)
  })

  // ---------- notes and history ----------

  const noteView = (r) => ({
    id: r.id,
    leadId: r.lead_id,
    author: r.author_id ? { id: r.author_id, name: r.author_name } : null,
    body: r.body,
    createdAt: new Date(r.created_at).toISOString(),
  })

  app.get('/api/leads/:id/notes', { config: LEADS }, async (request, reply) => {
    const lead = await findLead(db, request, request.params.id)
    if (!lead) return sendError(reply, 404)
    const { rows } = await db.query(
      `select n.id, n.lead_id, n.author_id, u.name as author_name, n.body, n.created_at
         from notes n left join users u on u.id = n.author_id
        where n.lead_id = $1 order by n.created_at, n.id`,
      [lead.id],
    )
    return rows.map(noteView)
  })

  app.post('/api/leads/:id/notes', { config: LEADS }, async (request, reply) => {
    const lead = await findLead(db, request, request.params.id)
    if (!lead) return sendError(reply, 404)
    const parsed = noteCreateSchema.safeParse(request.body ?? {})
    if (!parsed.success) return sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
    const { rows } = await db.query(
      `insert into notes (lead_id, author_id, body) values ($1, $2, $3) returning id, lead_id, author_id, body, created_at`,
      [lead.id, request.user.id, parsed.data.body],
    )
    return reply.code(201).send(noteView({ ...rows[0], author_name: request.user.name }))
  })

  app.get('/api/leads/:id/history', { config: LEADS }, async (request, reply) => {
    const lead = await findLead(db, request, request.params.id)
    if (!lead) return sendError(reply, 404)
    const { rows } = await db.query(
      `select a.id, a.action, a.level, a.actor_id, u.name as actor_name, a.tenant_id, a.business_id,
              a.entity_type, a.entity_id, a.details, a.created_at
         from activity_log a left join users u on u.id = a.actor_id
        where a.entity_type = 'lead' and a.entity_id = $1 order by a.created_at, a.id`,
      [lead.id],
    )
    return rows.map((r) => ({
      id: Number(r.id),
      action: r.action,
      level: r.level,
      actor: r.actor_id ? { id: r.actor_id, name: r.actor_name } : null,
      tenantId: r.tenant_id,
      businessId: r.business_id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      details: r.details,
      createdAt: new Date(r.created_at).toISOString(),
    }))
  })

  // ---------- people who can own leads ----------

  app.get('/api/members', { config: LEADS }, async (request) => {
    const where = whereBuilder()
    where.add(`u.status = 'active'`)
    if (!request.scope.all) where.add('m.business_id = any(?::uuid[])', request.scope.businessIds)
    const { rows } = await db.query(
      `select u.id, u.name, array_agg(m.business_id order by m.business_id) as business_ids
         from users u join memberships m on m.user_id = u.id
         ${where.sql()} group by u.id, u.name order by u.name`,
      where.params,
    )
    return rows.map((r) => ({ id: r.id, name: r.name, businessIds: r.business_ids }))
  })
}
