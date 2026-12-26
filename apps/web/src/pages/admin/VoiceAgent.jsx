import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, DataTable, Icon } from '../../components/ui/index.js'
import { AgentStat } from '../../features/admin/AgentStat.jsx'
import { Card, QueryState } from '../../features/app/parts.jsx'
import { formatDateTime } from '../../features/leads/labels.js'
import { errorMessage } from '../../features/app/errors.js'
import { startTestCall } from '../../features/admin/testPhone.js'
import { VoiceSettings } from '../../features/admin/VoiceSettings.jsx'
import { api } from '../../lib/apiClient.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { useTitle } from '../../lib/useTitle.js'

// /admin/voice: call Deskavo's AI receptionist from the browser, before a phone number is connected
// (docs/ai-receptionist-plan.md, step 6). The API gives admins only a one-off token for the call; the
// call then runs exactly like a phone call. Demo requests and messages it saves are real leads,
// marked as browser test calls.

const STATES = {
  idle: 'Ready to call',
  connecting: 'Connecting…',
  live: 'On the call: speak normally. You can talk over the agent.',
  ended: 'Call ended. Anything it saved is in Leads.',
  failed: 'The call dropped. Check the API log, then call again.',
}

const OUTCOMES = {
  demo_request: 'Demo request',
  callback: 'Message',
  transferred: 'Transferred',
  no_details: 'No details left',
  missed: 'Hung up',
  test: 'Test call',
  failed: 'Dropped',
}
const usd = (n) => `US$${Number(n ?? 0).toFixed(2)}`
const rate = (n) => `US$${Number(n ?? 0)}` // per-minute rates are fractions of a cent: shown as given
const length = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

function Calls() {
  const calls = useQuery({ queryKey: ['admin', 'voice', 'calls'], queryFn: () => api('/admin/voice/calls') })
  const columns = [
    { key: 'startedAt', header: 'When', render: (c) => formatDateTime(c.startedAt) },
    { key: 'callerPhone', header: 'Caller', render: (c) => (c.test ? 'Browser test' : (c.callerPhone ?? 'Unknown')) },
    { key: 'voice', header: 'Voice', render: (c) => (c.voice ? c.voice[0].toUpperCase() + c.voice.slice(1) : 'Default') },
    { key: 'durationSeconds', header: 'Length', render: (c) => length(c.durationSeconds) },
    {
      key: 'outcome',
      header: 'Outcome',
      render: (c) =>
        c.leadId ? (
          <Link to={`/admin/leads/${c.leadId}`} className="font-medium text-blue-ink underline-offset-4 hover:underline">
            {OUTCOMES[c.outcome] ?? c.outcome}
          </Link>
        ) : (
          (OUTCOMES[c.outcome] ?? c.outcome)
        ),
    },
    { key: 'summary', header: 'Summary', render: (c) => <span className="text-sm text-text-2">{c.summary ?? 'No summary'}</span> },
    { key: 'estimatedCostUsd', header: 'Cost (est.)', render: (c) => usd(c.estimatedCostUsd) },
  ]
  return (
    <section aria-labelledby="voice-calls-title" className="space-y-3">
      <h2 id="voice-calls-title" className="font-display text-lg font-semibold text-text-strong">
        Recent calls
      </h2>
      <QueryState query={calls} label="the calls">
        {(d) => (
          <>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
              <AgentStat icon="voice" label="Calls this month" value={d.month.calls} />
              <AgentStat icon="usage" tone="green" label="Minutes this month" value={d.month.minutes} />
              <AgentStat icon="dollar" tone="amber" label="Cost this month (est.)" value={usd(d.month.estimatedCostUsd)} />
            </dl>
            <p className="text-sm text-text-2">
              Estimate: Deepgram{' '}
              {rate(d.rates.deepgram)}/min plus the phone line {rate(d.rates.twilio)}/min on phone calls.
            </p>
            <DataTable
              caption="Recent calls"
              columns={columns}
              rows={d.calls}
              empty={{ title: 'No calls yet', message: 'Call the receptionist above; each call shows here when it ends.' }}
            />
          </>
        )}
      </QueryState>
    </section>
  )
}

export default function VoiceAgent() {
  useTitle('Voice agent')
  const queryClient = useQueryClient()
  const [state, setState] = useState('idle')
  const [error, setError] = useState(null)
  const [level, setLevel] = useState(0)
  const call = useRef(null)

  useEffect(() => () => call.current?.hangUp(), [])
  // The call's row is written once the summary is done, a few seconds after hanging up.
  useEffect(() => {
    if (state !== 'ended' && state !== 'failed') return undefined
    const t = setTimeout(() => queryClient.invalidateQueries({ queryKey: ['admin', 'voice', 'calls'] }), 4000)
    return () => clearTimeout(t)
  }, [state, queryClient])

  async function start() {
    setError(null)
    try {
      setState('connecting')
      const { token, path, rate } = await api('/admin/voice/test-call', { method: 'POST', body: {} })
      call.current = await startTestCall({ token, path, rate, onState: setState, onLevel: setLevel })
    } catch (err) {
      setState('idle')
      setError(
        err?.name === 'NotAllowedError'
          ? 'Allow the microphone for this site, then call again.'
          : err?.status === 503
            ? 'The voice agent is off. Add DEEPGRAM_API_KEY and VOICE_WEBHOOK_SECRET to .env, then restart the API.'
            : errorMessage(err, 'The call could not start. Try again.'),
      )
    }
  }

  const onCall = state === 'connecting' || state === 'live'
  return (
    <div className="glass-stage space-y-6">
      <PageHeader
        id="voice-title"
        title="Voice agent"
        description="Call Deskavo's AI receptionist from this browser. It answers from the approved website knowledge and the plans, and saves demo requests and messages as leads."
      />
      <Card>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-4 p-1">
          <span aria-hidden="true" className="voice-orb" style={{ '--level': state === 'live' ? Math.min(1, level * 3) : 0 }}>
            <Icon name="voice" className="size-7" />
          </span>
          {onCall ? (
            <Button variant="danger" onClick={() => call.current?.hangUp()}>
              Hang up
            </Button>
          ) : (
            <Button onClick={start}>Call the receptionist</Button>
          )}
          <p role="status" className="text-sm text-text-2">
            {STATES[state]}
          </p>
          <p className="w-full text-[13px] text-text-2">Use headphones: through speakers the agent can hear itself and stop talking.</p>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        )}
        <h2 className="mt-6 text-sm font-semibold text-text-strong">Try saying</h2>
        <ul className="mt-2 flex flex-wrap gap-2 text-sm text-text">
          {['What does Deskavo do?', 'Which plan fits a clinic with phone and website?', 'Book a demo for Tuesday at 3 pm.'].map((t) => (
            <li key={t} className="glass-inset px-3.5 py-2">
              “{t}”
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-text-2">
          Use headphones, so the agent does not hear itself. Test calls cannot be transferred to a person; the agent offers to take a message instead.
        </p>
      </Card>
      <VoiceSettings />
      <Calls />
    </div>
  )
}
