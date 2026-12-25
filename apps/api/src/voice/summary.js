import { Annotation, END, START, StateGraph } from '@langchain/langgraph'
import { z } from 'zod'
import { addNote, leadsOfCall, saveCallLead } from './callLeads.js'

// After the call (docs/ai-receptionist-plan.md, step 4): every real call ends in the dashboard.
//
//   find ─► summarize ─► save
//
// - The call made a demo request or a message: a short summary goes on that lead.
// - The caller talked but left no details: a "Call back" lead on the caller's number.
// - The caller hung up before saying anything: a "Missed call" lead on the caller's number.
// A caller who already has an open lead gets no second one: the call goes on that lead (callLeads.js).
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
  // One entry per lead: a message and a demo request in one call are on the same lead.
  const leads = new Map()
  for (const lead of await leadsOfCall(db, call)) if (!leads.has(lead.id) || lead.kind === 'demo_request') leads.set(lead.id, lead)
  return { leads: [...leads.values()] }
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

async function save({ call, transcript, leads, summary, reason, endedAt }, { db, notifier, leadMailer }) {
  const line = `\nCall summary: ${summary.summary}`
  const spoke = transcript.some((t) => t.role === 'caller')
  for (const lead of leads) {
    if (lead.inNote) await addNote(db, lead.id, line.trim())
    else await db.query('update leads set request = $2 where id = $1', [lead.id, `${lead.request}${line}`.slice(0, MAX_REQUEST)])
  }
  let leadId = (leads.find((l) => l.kind === 'demo_request') ?? leads[0])?.id ?? null
  // A real caller who left no details still gets a call back, unless a person already took the call.
  if (!leads.length && !call.test && call.from && reason !== 'transferred') {
    const kind = spoke ? 'no_details' : 'missed'
    const request = (spoke ? `Called the AI receptionist and did not leave details.${line}` : 'Missed call: hung up before speaking to the AI receptionist.').slice(0, MAX_REQUEST)
    leadId = (await db.transaction((tx) => saveCallLead(tx, { call, kind, contact: { phone: call.from }, request }, { leadMailer }))).id
  }

  // One row per call. After an unanswered transfer the caller is back on the same call: update it.
  const ended = new Date(endedAt ?? Date.now())
  const startedAt = new Date(call.startedAt ?? ended)
  await db.query(
    `insert into receptionist_calls (business_id, call_sid, caller_phone, test, started_at, ended_at, duration_seconds, outcome, end_reason, summary, lead_id, voice)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     on conflict (call_sid) do update set ended_at = excluded.ended_at,
       duration_seconds = greatest(0, extract(epoch from excluded.ended_at - receptionist_calls.started_at))::int,
       outcome = case when excluded.outcome in ('demo_request', 'callback') or receptionist_calls.outcome in ('missed', 'no_details', 'test', 'failed', 'transferred') then excluded.outcome else receptionist_calls.outcome end,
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
