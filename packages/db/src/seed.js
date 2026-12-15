import { buildSeed } from './seed-data.js'
import { buildDeskavoSeed } from './deskavo-seed.js'

const json = (v) => JSON.stringify(v)

/**
 * Inserts a seed in one transaction. Expects an empty, migrated database.
 * Default: the synthetic sample businesses (tests). seedDeskavo: Deskavo only (local dashboard).
 */
export async function seed(db, { now = new Date(), build = buildSeed } = {}) {
  const s = build({ now })
  await db.transaction(async (tx) => {
    const insert = async (table, columns, rows) => {
      for (const row of rows) {
        const values = columns.map(([, get]) => get(row))
        const params = values.map((_, i) => `$${i + 1}`).join(', ')
        await tx.query(`insert into ${table} (${columns.map(([c]) => c).join(', ')}) values (${params})`, values)
      }
    }

    await insert('plans', [
      ['code', (r) => r.code], ['version', (r) => r.version], ['name', (r) => r.name],
      ['monthly_cents', (r) => r.monthlyCents], ['setup_cents', (r) => r.setupCents],
      ['limits_text', (r) => r.limitsText], ['allowances', (r) => json(r.allowances)],
    ], s.plans)

    await insert('tenants', [
      ['id', (r) => r.id], ['name', (r) => r.name], ['status', (r) => r.status],
      ['plan_code', (r) => r.planCode], ['plan_version', (r) => r.planVersion],
      ['setup_fee_cents', (r) => r.setupFeeCents], ['monthly_rate_cents', (r) => r.monthlyRateCents],
      ['allowances', (r) => json(r.allowances)], ['private_exception', (r) => r.privateException],
      ['activation_date', (r) => r.activationDate], ['billing_day', (r) => r.billingDay],
      ['internal', (r) => r.internal], ['setup_fee_received', (r) => r.setupFeeReceived],
      ['invoice_status', (r) => r.invoiceStatus],
    ], s.tenants)

    await insert('businesses', [
      ['id', (r) => r.id], ['tenant_id', (r) => r.tenantId], ['name', (r) => r.name],
      ['time_zone', (r) => r.timeZone], ['hours', (r) => json(r.hours)],
      ['callback_inbox', (r) => r.callbackInbox], ['fallback_destination', (r) => r.fallbackDestination],
    ], s.businesses)

    await insert('subscriptions', [
      ['business_id', (r) => r.businessId], ['tenant_id', (r) => r.tenantId], ['plan_code', (r) => r.planCode],
      ['plan_version', (r) => r.planVersion], ['activation_date', (r) => r.activationDate],
      ['billing_day', (r) => r.billingDay], ['closed_screens', (r) => r.closedScreens],
    ], s.subscriptions)

    await insert('users', [
      ['id', (r) => r.id], ['email', (r) => r.email], ['name', (r) => r.name],
      ['role', (r) => r.role], ['status', (r) => r.status], ['tenant_id', (r) => r.tenantId],
      ['mfa_enabled', (r) => r.mfaEnabled],
    ], s.users)

    await insert('memberships', [['user_id', (r) => r.userId], ['business_id', (r) => r.businessId]], s.memberships)

    await insert('channels', [
      ['id', (r) => r.id], ['business_id', (r) => r.businessId], ['kind', (r) => r.kind],
      ['state', (r) => r.state], ['monthly_limit', (r) => r.monthlyLimit], ['site_key', (r) => r.siteKey],
      ['allowed_domains', (r) => r.allowedDomains], ['phone_number', (r) => r.phoneNumber],
    ], s.channels)

    await insert('faq_sets', [
      ['id', (r) => r.id], ['business_id', (r) => r.businessId], ['version', (r) => r.version],
      ['approver_name', (r) => r.approverName], ['approved_at', (r) => r.approvedAt], ['created_by', (r) => r.createdBy],
    ], s.faqSets)

    await insert('faqs', [
      ['id', (r) => r.id], ['faq_set_id', (r) => r.faqSetId], ['position', (r) => r.position],
      ['question', (r) => r.question], ['answer', (r) => r.answer],
    ], s.faqs)

    await insert('leads', [
      ['id', (r) => r.id], ['ref', (r) => r.ref], ['business_id', (r) => r.businessId], ['channel', (r) => r.channel],
      ['contact_name', (r) => r.contactName], ['contact_email', (r) => r.contactEmail], ['contact_phone', (r) => r.contactPhone],
      ['request', (r) => r.request], ['owner_id', (r) => r.ownerId], ['status', (r) => r.status],
      ['next_action', (r) => r.nextAction], ['due_date', (r) => r.dueDate],
      ['created_at', (r) => r.createdAt], ['updated_at', (r) => r.updatedAt], ['version', (r) => r.version],
    ], s.leads)
    // Continue lead references after the seeded ones.
    await tx.query(`select setval('lead_ref_seq', $1)`, [s.leads.length + 1000])

    await insert('voice_calls', [
      ['id', (r) => r.id], ['phone_number', (r) => r.phoneNumber], ['tenant_id', (r) => r.tenantId],
      ['business_id', (r) => r.businessId], ['channel_id', (r) => r.channelId], ['state', (r) => r.state],
      ['outcome', (r) => r.outcome], ['lead_id', (r) => r.leadId], ['ai_seconds', (r) => r.aiSeconds],
      ['ai_started_at', (r) => r.aiStartedAt], ['ai_ended_at', (r) => r.aiEndedAt],
      ['started_at', (r) => r.startedAt], ['ended_at', (r) => r.endedAt],
    ], s.voiceCalls)

    await insert('change_requests', [
      ['id', (r) => r.id], ['tenant_id', (r) => r.tenantId], ['business_id', (r) => r.businessId],
      ['kind', (r) => r.kind], ['status', (r) => r.status], ['details', (r) => json(r.details)],
      ['requested_by', (r) => r.requestedBy], ['created_at', (r) => r.createdAt],
    ], s.changeRequests)

    await insert('notes', [
      ['id', (r) => r.id], ['lead_id', (r) => r.leadId], ['author_id', (r) => r.authorId],
      ['body', (r) => r.body], ['created_at', (r) => r.createdAt],
    ], s.notes)

    await insert('usage_events', [
      ['id', (r) => r.id], ['business_id', (r) => r.businessId], ['channel_kind', (r) => r.channelKind],
      ['kind', (r) => r.kind], ['quantity', (r) => r.quantity], ['occurred_at', (r) => r.occurredAt],
      ['provider_event_id', (r) => r.providerEventId], ['session_id', (r) => r.sessionId],
    ], s.usageEvents)

    await insert('activity_log', [
      ['tenant_id', (r) => r.tenantId ?? null], ['business_id', (r) => r.businessId ?? null],
      ['actor_id', (r) => r.actorId], ['action', (r) => r.action], ['entity_type', (r) => r.entityType ?? null],
      ['entity_id', (r) => r.entityId ?? null], ['level', (r) => r.level], ['details', (r) => json(r.details)],
      ['created_at', (r) => r.createdAt],
    ], s.activity)
  })
  return s
}

/** Deskavo as the one business, no sample data: the local dashboard's starting point. */
export const seedDeskavo = (db, opts = {}) => seed(db, { ...opts, build: buildDeskavoSeed })
