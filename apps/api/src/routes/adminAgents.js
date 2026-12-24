import { PLANS } from '@pulse/shared'
import { sendError } from '../errors.js'

// GET /api/admin/agents (docs/leads-revenue-agents-plan.md, part 3): one summary per agent for the
// admin's Agents page: how many businesses have it on their plan, how many used it in the last 7
// days, this month's usage and leads, and the voice agent's estimated cost. Admins only.

const AGENTS = [
  {
    key: 'website',
    name: 'Website Lead Desk',
    planAgents: ['web_chat', 'form'],
    leadChannels: ['chat', 'web_form'],
    usageKinds: ['web_chat', 'form'],
    detail: '/admin/agent',
  },
  {
    key: 'whatsapp',
    name: 'WhatsApp Lead Desk',
    planAgents: ['saved_replies'],
    leadChannels: ['whatsapp'],
    usageKinds: ['whatsapp'],
    detail: '/admin/whatsapp',
  },
  {
    key: 'voice',
    name: 'AI Receptionist',
    planAgents: ['voice'],
    leadChannels: ['phone'],
    usageKinds: ['voice'],
    detail: '/admin/voice',
  },
]
// Same estimate as the calls list (routes/voiceAgent.js): Deepgram per minute, plus Twilio on phone calls.
const VOICE_USD_PER_MIN = { deepgram: 0.075, twilio: 0.0085 }

const plansWith = (agents) => PLANS.filter((p) => p.agents.some((a) => agents.includes(a))).map((p) => p.code)

export default async function adminAgentsRoutes(app, { now = () => Date.now() }) {
  const { db } = app

  app.get('/api/admin/agents', { config: { access: ['admin'] } }, async () => {
    const at = new Date(now())
    const weekAgo = new Date(at.getTime() - 7 * 86_400_000)
    const one = async (q, a) => {
      const counts = q.query(
        `select
           (select count(*) from subscriptions s join tenants t on t.id = s.tenant_id
             where s.plan_code = any($1) and t.status = 'active')::int as businesses,
           (select count(*) from leads l where l.channel = any($2) and l.created_at >= date_trunc('month', $3::timestamptz))::int as "leadsThisMonth",
           (select coalesce(sum(u.quantity), 0) from usage_events u
             where u.channel_kind = any($4) and u.occurred_at >= date_trunc('month', $3::timestamptz))::float as "usageThisMonth",
           (select count(distinct x.business_id) from (
              select business_id from leads where channel = any($2) and created_at >= $5
              union select business_id from usage_events where channel_kind = any($4) and occurred_at >= $5
              ${a.key === 'website' ? 'union select business_id from agent_chats where last_seen_at >= $5' : ''}
              ${a.key === 'whatsapp' ? 'union select business_id from wa_conversations where last_message_at >= $5' : ''}
              ${a.key === 'voice' ? 'union select business_id from receptionist_calls where started_at >= $5' : ''}
            ) x)::int as "activeLast7Days"`,
        [plansWith(a.planAgents), a.leadChannels, at, a.usageKinds, weekAgo],
      )
      const extra = {}
      if (a.key === 'website') {
        const { rows: [c] } = await q.query(`select count(*)::int as n from agent_chats where created_at >= date_trunc('month', $1::timestamptz)`, [at])
        extra.chatsThisMonth = c.n
      }
      if (a.key === 'whatsapp') {
        const { rows: [c] } = await q.query(`select count(*)::int as n from wa_conversations where started_at >= date_trunc('month', $1::timestamptz)`, [at])
        extra.conversationsThisMonth = c.n
      }
      if (a.key === 'voice') {
        const { rows: [c] } = await q.query(
          `select count(*)::int as calls,
                  coalesce(sum(ceil(duration_seconds / 60.0)), 0)::int as minutes,
                  coalesce(sum(ceil(duration_seconds / 60.0)) filter (where not test), 0)::int as "phoneMinutes"
             from receptionist_calls where started_at >= date_trunc('month', $1::timestamptz)`,
          [at],
        )
        extra.callsThisMonth = c.calls
        extra.minutesThisMonth = c.minutes
        extra.estimatedCostUsd = Math.round((c.minutes * VOICE_USD_PER_MIN.deepgram + c.phoneMinutes * VOICE_USD_PER_MIN.twilio) * 100) / 100
      }
      const { rows: [s] } = await counts
      return { key: a.key, name: a.name, detail: a.detail, ...s, ...extra }
    }
    return { agents: await db.together((q) => Promise.all(AGENTS.map((a) => one(q, a)))) }
  })

  // GET /api/admin/tenants/:id/go-live (part 4): the steps to take a new client live, each worked
  // out from the account's data, so the admin sees what is left. The channel step follows the plan.
  app.get('/api/admin/tenants/:id/go-live', { config: { access: ['admin'] } }, async (request, reply) => {
    if (!UUID.test(request.params.id)) return sendError(reply, 404)
    const { rows: [t] } = await db.query(
      `select t.id, t.status, t.plan_code as "planCode",
              exists (select 1 from users u where u.tenant_id = t.id and u.role = 'owner') as "ownerInvited",
              exists (select 1 from users u join auth_sessions s on s.user_id = u.id where u.tenant_id = t.id and u.role = 'owner') as "ownerSignedIn",
              exists (select 1 from faq_sets f join businesses b on b.id = f.business_id where b.tenant_id = t.id) as "answersApproved",
              exists (select 1 from chat_sessions c join businesses b on b.id = c.business_id where b.tenant_id = t.id) as "firstChat",
              exists (select 1 from channels c join businesses b on b.id = c.business_id where b.tenant_id = t.id and c.kind = 'voice' and c.phone_number is not null and c.state = 'on') as "phoneLive",
              exists (select 1 from channels c join businesses b on b.id = c.business_id where b.tenant_id = t.id and c.kind = 'whatsapp' and c.link_status = 'connected') as "whatsappLinked",
              exists (select 1 from leads l join businesses b on b.id = l.business_id where b.tenant_id = t.id) as "firstLead"
         from tenants t where t.id = $1`,
      [request.params.id],
    )
    if (!t) return sendError(reply, 404)
    const agents = PLANS.find((p) => p.code === t.planCode)?.agents ?? []
    const steps = [
      { key: 'account', label: 'Account added with its plan, rate and setup fee', done: true },
      { key: 'owner_invited', label: 'Owner invited', done: t.ownerInvited, hint: 'Dashboard access tab: add the owner.' },
      { key: 'owner_signed_in', label: 'Owner signed in', done: t.ownerSignedIn, hint: 'Ask the owner to open their invitation email.' },
      { key: 'setup', label: 'Setup finished and approved', done: t.status !== 'onboarding', hint: 'The owner finishes Setup; approve it under Approvals.' },
      { key: 'answers', label: 'Answers approved', done: t.answersApproved, hint: 'Approve their FAQs so the agent can use them.' },
      ...(agents.includes('web_chat') || agents.includes('form')
        ? [{ key: 'widget', label: 'Chat widget on their website (first chat received)', done: t.firstChat, hint: 'Send them the widget code from their Chat widget screen.' }]
        : []),
      ...(agents.includes('voice') ? [{ key: 'phone', label: 'Phone line set up and on', done: t.phoneLive, hint: 'Channels tab: add the number and switch the line on.' }] : []),
      ...(agents.includes('saved_replies') ? [{ key: 'whatsapp', label: 'WhatsApp number linked', done: t.whatsappLinked, hint: 'Channels tab: add the WhatsApp number, then link it.' }] : []),
      { key: 'first_lead', label: 'First lead received (a test lead counts)', done: t.firstLead, hint: 'Send a test chat, call or message and check it reaches Leads.' },
      { key: 'active', label: 'Account active', done: t.status === 'active', hint: 'Activate it once the steps above are done.' },
    ]
    return { steps, done: steps.filter((s) => s.done).length, total: steps.length }
  })
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
