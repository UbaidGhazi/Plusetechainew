import { useState } from 'react'
import { Button, ConfirmDialog, Field, useToast } from '../../components/ui/index.js'
import { searchAgentKnowledge, useAgentInsights, useAgentKnowledge, usePublishAgentDraft, useRetryAgentRequest, useSaveAgentDraft } from '../../features/admin/agentApi.js'
import { Card, FormDialog, QueryState } from '../../features/app/parts.jsx'
import { errorMessage } from '../../features/app/errors.js'
import { formatDateTime } from '../../features/leads/labels.js'
import { cx } from '../../lib/cx.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { useTitle } from '../../lib/useTitle.js'

// /admin/agent: Deskavo's website agent (docs/agent.md, step 7). What visitors asked and how it
// answered, the questions it could not answer (each can become an approved answer), demo requests
// that could not become leads, AI use, and the approved knowledge: added answers are edited into a
// draft, and the agent uses them only after an admin approves the draft.

const pct = (n, of) => (of ? `${Math.round((n / of) * 100)}%` : '–')
const REQUEST_KINDS = { demo_request: 'Demo request', appointment: 'Appointment request', handoff: 'Talk to a person' }

function Stat({ label, value, note }) {
  return (
    <div className="dash-card rounded-[16px] p-4">
      <dt className="text-sm text-text-2">{label}</dt>
      <dd className="mt-1 font-display text-2xl font-semibold text-text-strong">{value}</dd>
      {note && <dd className="mt-0.5 text-xs text-text-2">{note}</dd>}
    </div>
  )
}

function AnswerDialog({ trigger, title, initial = {}, onSave, triggerVariant }) {
  return (
    <FormDialog
      trigger={trigger}
      triggerVariant={triggerVariant}
      title={title}
      description="Saved as a draft. The agent uses it after the draft is approved."
      submitLabel="Save to draft"
      onSubmit={(form) => onSave({ question: form.get('question'), answer: form.get('answer'), url: form.get('url') || null })}
    >
      {(errors) => (
        <>
          <Field id="aa-question" name="question" label="Question" defaultValue={initial.question ?? ''} maxLength={300} required error={errors.question} />
          <Field id="aa-answer" name="answer" as="textarea" label="Approved answer" defaultValue={initial.answer ?? ''} maxLength={2000} required error={errors.answer} help="Plain facts only. No prices other than the pricing page's, and no offers." />
          <Field id="aa-url" name="url" label="Page to link (optional)" placeholder="/pricing" defaultValue={initial.url ?? ''} error={errors.url} />
        </>
      )}
    </FormDialog>
  )
}

function Insights({ days, onAddAnswer }) {
  const insights = useAgentInsights(days)
  const retry = useRetryAgentRequest()
  const toast = useToast()
  return (
    <QueryState query={insights} label="the agent's activity">
      {(d) => {
        const asked = d.replies.answered + d.replies.recommendations + d.replies.notAnswered
        return (
          <div className="space-y-6">
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Chats" value={d.chats.total} note={`${d.chats.withRequest} with a request`} />
              <Stat label="Answered" value={pct(d.replies.answered + d.replies.recommendations, asked)} note={`${d.replies.answered + d.replies.recommendations} of ${asked} questions`} />
              <Stat label="Handed to a person" value={d.replies.notAnswered} note="No approved answer" />
              <Stat label="Requests" value={d.requests.demo + (d.requests.appointment ?? 0) + d.requests.person} note={`${d.requests.demo} demo, ${d.requests.appointment ?? 0} appointment, ${d.requests.person} talk to a person`} />
            </dl>

            {d.review.length > 0 && (
              <Card title="Requests waiting for review">
                <p className="mb-3 text-sm text-text-2">These could not become leads after several tries. Retry once the problem is fixed.</p>
                <ul className="divide-y divide-line-1">
                  {d.review.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                      <span>
                        <span className="font-medium text-text-strong">{REQUEST_KINDS[r.kind] ?? r.kind}</span>
                        <span className="text-text-2"> · {formatDateTime(r.createdAt)} · {r.attempts} tries{r.error ? ` · ${r.error}` : ''}</span>
                      </span>
                      <Button
                        variant="secondary"
                        loading={retry.isPending && retry.variables === r.id}
                        onClick={async () => {
                          try {
                            await retry.mutateAsync(r.id)
                            toast({ title: 'Sent again', variant: 'success' })
                          } catch (err) {
                            toast({ title: errorMessage(err, 'That did not work. Try again.'), variant: 'error' })
                          }
                        }}
                      >
                        Retry
                      </Button>
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Questions it couldn’t answer">
                {d.gaps.length ? (
                  <ul className="divide-y divide-line-1">
                    {d.gaps.map((g) => (
                      <li key={g.question} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                        <span className="min-w-0 flex-1">
                          <span className="text-text-strong">“{g.question}”</span>
                          <span className="block text-xs text-text-2">
                            Asked {g.count} {g.count === 1 ? 'time' : 'times'} · last {formatDateTime(g.lastAt)}
                          </span>
                        </span>
                        {onAddAnswer(g.question)}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-text-2">Every question in this period had an approved answer.</p>
                )}
              </Card>
              <Card title="Most-used answers">
                {d.topics.length ? (
                  <ol className="space-y-2 text-sm">
                    {d.topics.map((t) => (
                      <li key={t.source} className="flex justify-between gap-3">
                        <span className="text-text-strong">{t.title}</span>
                        <span className="text-text-2">{t.count}</span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-sm text-text-2">No answers in this period.</p>
                )}
                <p className="mt-4 border-t border-line-1 pt-3 text-sm text-text-2">
                  Plan recommendations: {d.replies.recommendations} · AI calls: {d.aiCalls.total}
                  {d.aiCalls.total === 0 && ' (the agent is answering from approved text only)'}
                </p>
              </Card>
            </div>
          </div>
        )
      }}
    </QueryState>
  )
}

function TrySearch() {
  const [q, setQ] = useState('')
  const [results, setResults] = useState(null)
  const [problem, setProblem] = useState('')
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!q.trim()) return
        setProblem('')
        try {
          setResults((await searchAgentKnowledge(q.trim())).results)
        } catch (err) {
          setProblem(errorMessage(err, 'The search did not work. Try again.'))
        }
      }}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <Field id="agent-try" label="Try a question" value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} className="flex-1" />
        <Button type="submit" variant="secondary">
          Search
        </Button>
      </div>
      {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
      {results && (
        <ol className="space-y-2 text-sm" aria-label="Search results, best first">
          {results.length === 0 && <li className="text-text-2">Nothing approved matches. The agent would hand this to a person.</li>}
          {results.map((r) => (
            <li key={`${r.source}-${r.body.slice(0, 20)}`} className="rounded-control border border-line-1 p-3">
              <p className="font-medium text-text-strong">{r.title}</p>
              <p className="mt-1 line-clamp-2 text-text-2">{r.body}</p>
            </li>
          ))}
        </ol>
      )}
    </form>
  )
}

function Knowledge({ knowledge, answers, saveAll }) {
  const publish = usePublishAgentDraft()
  const toast = useToast()
  const [confirming, setConfirming] = useState(false)

  return (
    <QueryState query={knowledge} label="the approved knowledge">
      {(k) => {
        return (
          <div className="space-y-4">
            <Card title="Approved knowledge">
              <p className="text-sm text-text">
                {k.live
                  ? `Live: version ${k.live.version}, ${k.live.items.length} passages${k.live.approvedAt ? `, approved ${formatDateTime(k.live.approvedAt)}` : ''}`.replace(/\.?$/, '.')
                  : 'Nothing is live yet: the agent hands every question to a person.'}
              </p>
              {k.draft && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-control bg-due-bg px-4 py-3 text-sm text-due-ink">
                  <span>Draft version {k.draft.version} is waiting for approval. The agent does not use it yet.</span>
                  <Button onClick={() => setConfirming(true)}>Approve draft</Button>
                </div>
              )}
              <ConfirmDialog
                open={confirming}
                onOpenChange={setConfirming}
                variant="primary"
                title={`Approve version ${k.draft?.version ?? ''}?`}
                description="The website agent answers from it straight away, and the version live now is retired."
                confirmLabel="Approve"
                onConfirm={async () => {
                  try {
                    await publish.mutateAsync(k.draft.version)
                    toast({ title: `Version ${k.draft.version} is live`, variant: 'success' })
                  } catch (err) {
                    toast({ title: errorMessage(err, 'That did not work. Try again.'), variant: 'error' })
                  }
                }}
              />
            </Card>

            <Card title="Added answers" actions={<AnswerDialog trigger="Add an answer" title="Add an answer" onSave={(a) => saveAll([...answers, a], 'Answer added to the draft')} />}>
              <p className="mb-3 text-sm text-text-2">Plans, prices and the site’s own answers come from the website. Add answers here for anything else visitors ask.</p>
              {answers.length ? (
                <ul className="divide-y divide-line-1">
                  {answers.map((a, i) => (
                    <li key={`${a.question}-${i}`} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="font-medium text-text-strong">{a.question}</span>
                        <span className="mt-0.5 block text-text-2">{a.answer}</span>
                      </span>
                      <span className="flex gap-2">
                        <AnswerDialog trigger="Edit" triggerVariant="secondary" title="Edit the answer" initial={a} onSave={(b) => saveAll(answers.map((x, j) => (j === i ? b : x)), 'Change saved to the draft')} />
                        <Button variant="secondary" onClick={() => saveAll(answers.filter((_, j) => j !== i), 'Removed in the draft').catch((err) => toast({ title: errorMessage(err, 'That did not work.'), variant: 'error' }))}>
                          Remove
                        </Button>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-text-2">No added answers yet.</p>
              )}
            </Card>

            <Card title="Try the search">
              <TrySearch />
            </Card>
          </div>
        )
      }}
    </QueryState>
  )
}

export default function Agent() {
  useTitle('Website agent')
  const [days, setDays] = useState(30)
  const knowledge = useAgentKnowledge()
  const save = useSaveAgentDraft()
  const toast = useToast()
  // Edits start from the draft if there is one, otherwise from what is live; each save makes a new draft.
  const answers = (knowledge.data?.draft ?? knowledge.data?.live)?.answers ?? []
  const saveAll = async (next, message) => {
    await save.mutateAsync(next)
    toast({ title: message, variant: 'success' })
  }
  return (
    <section aria-labelledby="agent-title" className="space-y-6">
      <PageHeader
        id="agent-title"
        title="Website agent"
        eyebrow="Admin panel"
        tint="price-lilac"
        description="Deskavo’s assistant on its own website: what visitors ask, what it could not answer, and the knowledge it answers from."
      />
      <div role="group" aria-label="Period" className="inline-flex rounded-pill bg-soft-2 p-1">
        {[7, 30].map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={days === d}
            onClick={() => setDays(d)}
            className={cx('a-colors min-h-11 rounded-pill px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue', days === d ? 'bg-page text-text-strong shadow-sm' : 'text-text-2 hover:text-text-strong')}
          >
            Last {d} days
          </button>
        ))}
      </div>
      <Insights
        days={days}
        onAddAnswer={(question) => (
          <AnswerDialog trigger="Add an answer" title="Answer this question" initial={{ question }} onSave={(a) => saveAll([...answers, a], 'Answer added to the draft')} />
        )}
      />
      <Knowledge knowledge={knowledge} answers={answers} saveAll={saveAll} />
    </section>
  )
}
