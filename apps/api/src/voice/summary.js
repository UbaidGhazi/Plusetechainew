import { Annotation, END, START, StateGraph } from '@langchain/langgraph'
import { z } from 'zod'
import { nextBusinessDay, todayIn } from '@pulse/shared'
import { enqueueNotifications, staffOf } from '../notifications.js'
import { keyUuid } from './actions.js'

// After the call (docs/ai-receptionist-plan.md, step 4): every real call ends in the dashboard.
//
//   find ─► summarize ─► save
//
// - The call made a demo request or a message: a short summary goes on that lead.
// - The caller talked but left no details: a "Call back" lead on the caller's number.
// - The caller hung up before saying anything: a "Missed call" lead on the caller's number.
// Browser test calls with no lead leave no lead. Every call gets one row in receptionist_calls (when, how
// long, how it ended, the summary) for the admin's calls list. The transcript is used here and then
// dropped. Leads are emailed to LEAD_ALERT_EMAIL now, so the email has the summary.

const MAX_REQUEST = 1000
const summarySchema = z.object({ summary: z.string().max(400), nextStep: z.string().max(120) })

const State = Annotation.Root({
  call: Annotation(),
  transcript: Annotation(),
  leads: Annotation(),
  summary: Annotation(),
  reason: Annotation(), // why the call ended (the bridge's reason)
  endedAt: Annotation(), // ms
})

async function find({ call }, { db }) {
  const kinds = ['demo_request', 'callback']
  const { rows } = await db.query('select id, request, idempotency_key from leads where idempotency_key = any($1::uuid[])', [kinds.map((k) => keyUuid(`${call.callSid}:${k}`))])
  return { leads: rows.map((r) => ({ id: r.id, request: r.request, kind: r.idempotency_key === keyUuid(`${call.callSid}:demo_request`) ? 'demo_request' : 'callback' })) }
}

/** Without the model there is no summary: callers are told no transcript is kept, so their words are not stored. */
function plainSummary(transcript) {
  return { summary: transcript.some((t) => t.role === 'caller') ? 'Not available for this call.' : 'The caller did not say anything.', nextStep: 'Call back' }
}

async function summarize({ transcript, leads }, { model, log }) {
  const callerSpoke = transcript.some((t) => t.role === 'caller')
  if (!model || !callerSpoke) return { summary: plainSummary(transcript) }
  try {
    const out = await model.generate({
      system: 'You summarize a phone call between a caller and the AI receptionist of Deskavo (an AI front desk product). Write a factual summary in at most two short sentences: who called, what they wanted, what happens next. A demo is only ever requested: never write that it was agreed, booked or scheduled. When a saved request is given, use its names, day and date, not the ones in the transcript. No invented details, and no phone numbers or email addresses. nextStep: the team\'s next action in a few words.',
      input: { savedRequest: leads.map((l) => l.request).join('\n') || null, transcript: transcript.slice(-40) },
      schema: summarySchema,
      maxOutputTokens: 300,
    })
    return { summary: out }
  } catch (err) {
    log(`voice: call summary was not written (${err?.status ?? err?.message ?? 'error'})`)
    return { summary: plainSummary(transcript) }
  }
}

// The bridge's reasons for a call that broke (agent_hung_up is a normal goodbye, not one of them).
const FAILED = /^(agent_error|agent_unreachable|agent_closed|stream_error|connection_lost)/

/** How the call ended, for the calls list. */
function outcomeOf({ call, reason, leads, spoke }) {
  if (reason === 'transferred') return 'transferred'
  if (leads.some((l) => l.kind === 'demo_request')) return 'demo_request'
  if (leads.length) return 'callback'
  if (FAILED.test(reason ?? '')) return 'failed'
  if (call.test) return 'test'
  return spoke ? 'no_details' : 'missed'
}

async function newCallbackLead({ call, kind, request }, { db, leadMailer }) {
  return db.transaction(async (tx) => {
    const key = keyUuid(`${call.callSid}:${kind}`)
    const { rows: [exists] } = await tx.query('select id from leads where idempotency_key = $1', [key])
    if (exists) return exists.id
    const { rows: [b] } = await tx.query('select tenant_id, time_zone from businesses where id = $1', [call.businessId])
    const { rows: [lead] } = await tx.query(
      `insert into leads (business_id, channel, contact_name, contact_phone, request, status, next_action, due_date, idempotency_key)
       values ($1, 'phone', $2, $3, $4, 'new', 'Call back', $5, $6) returning id`,
      [call.businessId, 'Caller', call.from, request, nextBusinessDay(todayIn(b.time_zone)), key],
    )
    await tx.query(
      `insert into activity_log (tenant_id, business_id, action, entity_type, entity_id, details) values ($1, $2, 'lead.created', 'lead', $3, $4)`,
      [b.tenant_id, call.businessId, lead.id, JSON.stringify({ channel: 'phone', source: 'voice_agent', kind })],
    )
    await enqueueNotifications(tx, { userIds: await staffOf(tx, call.businessId), kind: 'lead.new', leadId: lead.id, businessId: call.businessId })
    await leadMailer?.enqueue(tx, { leadId: lead.id, businessId: call.businessId, kind: 'phone_callback' })
    return lead.id
  })
}

async function save({ call, transcript, leads, summary, reason, endedAt }, { db, notifier, leadMailer }) {
  const line = `\nCall summary: ${summary.summary}`
  const spoke = transcript.some((t) => t.role === 'caller')
  for (const lead of leads) {
    const request = `${lead.request}${line}`.slice(0, MAX_REQUEST)
    await db.query('update leads set request = $2 where id = $1', [lead.id, request])
  }
  let leadId = (leads.find((l) => l.kind === 'demo_request') ?? leads[0])?.id ?? null
  // A real caller who left no details still gets a call back, unless a person already took the call.
  if (!leads.length && !call.test && call.from && reason !== 'transferred') {
    const kind = spoke ? 'no_details' : 'missed'
    const request = (spoke ? `Called the AI receptionist and did not leave details.${line}` : 'Missed call: hung up before speaking to the AI receptionist.').slice(0, MAX_REQUEST)
    leadId = await newCallbackLead({ call, kind, request }, { db, leadMailer })
  }

  // One row per call. After an unanswered transfer the caller is back on the same call: update it.
  const ended = new Date(endedAt ?? Date.now())
  const startedAt = new Date(call.startedAt ?? ended)
  await db.query(
    `insert into receptionist_calls (business_id, call_sid, caller_phone, test, started_at, ended_at, duration_seconds, outcome, end_reason, summary, lead_id, voice)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     on conflict (call_sid) do update set ended_at = excluded.ended_at,
       duration_seconds = greatest(0, extract(epoch from excluded.ended_at - receptionist_calls.started_at))::int,
       outcome = case when excluded.outcome in ('demo_request', 'callback') or receptionist_calls.outcome in ('missed', 'no_details', 'test', 'failed') then excluded.outcome else receptionist_calls.outcome end,
       end_reason = excluded.end_reason, summary = coalesce(excluded.summary, receptionist_calls.summary), lead_id = coalesce(excluded.lead_id, receptionist_calls.lead_id)`,
    [
      call.businessId, String(call.callSid).slice(0, 64), call.from ? String(call.from).slice(0, 20) : null, Boolean(call.test),
      startedAt, ended, Math.max(0, Math.round((ended - startedAt) / 1000)),
      outcomeOf({ call, reason, leads, spoke }), String(reason ?? 'unknown').slice(0, 60), spoke ? summary.summary.slice(0, 600) : null, leadId,
      call.voice ?? null,
    ],
  )
  notifier?.kick()
  leadMailer?.kick()
  return {}
}

/** The compiled graph: invoke with { call, transcript, reason, endedAt }. */
export function createSummaryGraph({ db, model = null, notifier = null, leadMailer = null, log = () => {} }) {
  return new StateGraph(State)
    .addNode('find', (s) => find(s, { db }))
    .addNode('summarize', (s) => summarize(s, { model, log }))
    .addNode('save', (s) => save(s, { db, notifier, leadMailer }))
    .addEdge(START, 'find')
    .addEdge('find', 'summarize')
    .addEdge('summarize', 'save')
    .addEdge('save', END)
    .compile()
}
