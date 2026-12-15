import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import { setupServer } from 'msw/node'
import { http, HttpResponse } from 'msw'
import { routes } from '../../router.jsx'
import { queryClient } from '../../lib/queryClient.js'
import { ME_KEY } from '../../lib/auth.jsx'
import { resetCsrfToken } from '../../lib/apiClient.js'
import { ToastProvider } from '../../components/ui/Toast.jsx'
import { createStore } from '../../mocks/store.js'
import { createHandlers } from '../../mocks/handlers.js'

// /admin/agent (website agent, step 7) against the mock API plus agent handlers made here.

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const REQUEST_ID = '5b0c7a7e-0f1d-4e2a-9b3c-4d5e6f708192'
let calls

function agentHandlers() {
  calls = { drafts: [], published: [], retried: [], days: [] }
  const live = { version: 1, status: 'published', approvedAt: '2026-12-15T10:00:00Z', items: [{ source: 'faq:1' }, { source: 'custom:1' }], answers: [{ question: 'Do you work with realtors?', answer: 'Yes.', url: null }] }
  let draft = null
  return [
    http.get('/api/admin/agent/insights', ({ request }) => {
      calls.days.push(new URL(request.url).searchParams.get('days'))
      return HttpResponse.json({
        days: 30,
        businessId: '00000062-0000-4000-8000-000000000001', // the sample "Pulse Tech AI Sales"
        chats: { total: 12, withRequest: 3 },
        replies: { total: 40, answered: 18, answeredByAi: 0, recommendations: 2, notAnswered: 5, rules: 6, contact: 9, advisorQuestions: 4 },
        gaps: [{ question: 'do you integrate with salesforce?', count: 3, lastAt: '2026-12-15T09:00:00Z' }],
        topics: [{ source: 'plan:ai_receptionist', title: 'AI Receptionist', count: 7 }],
        requests: { demo: 2, person: 1, delivered: 2, waiting: 0, review: 1 },
        review: [{ id: REQUEST_ID, kind: 'demo_request', attempts: 5, error: 'ECONNRESET', createdAt: '2026-12-14T12:00:00Z' }],
        aiCalls: { total: 0, byDay: [] },
      })
    }),
    http.get('/api/admin/agent/knowledge', () => HttpResponse.json({ businessId: 'b', versions: [], live, draft })),
    http.post('/api/admin/agent/knowledge/drafts', async ({ request }) => {
      const body = await request.json()
      calls.drafts.push(body.extra)
      draft = { version: 2, status: 'draft', items: [], answers: body.extra }
      return HttpResponse.json({ version: 2, passages: 30 }, { status: 201 })
    }),
    http.post('/api/admin/agent/knowledge/:version/publish', ({ params }) => {
      calls.published.push(params.version)
      return HttpResponse.json({ version: Number(params.version) })
    }),
    http.post('/api/admin/agent/requests/:id/retry', ({ params }) => {
      calls.retried.push(params.id)
      return HttpResponse.json({ id: params.id, status: 'pending' })
    }),
  ]
}

beforeEach(() => {
  const store = createStore()
  server.use(...agentHandlers(), ...createHandlers(store, { defaultEmail: 'admin@pulse.test' }))
  queryClient.clear()
  queryClient.setQueryData(ME_KEY, store.me(store.userByEmail('admin@pulse.test')))
  resetCsrfToken()
})

function renderApp(path) {
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
      </ToastProvider>
    </QueryClientProvider>,
  )
}

describe('/admin/agent', () => {
  it('shows what the agent did, with a link in the admin menu', async () => {
    renderApp('/admin/agent')
    await screen.findByRole('heading', { level: 1, name: 'Website agent' }, { timeout: 10_000 })
    expect(screen.getByRole('link', { name: 'Website agent' })).toHaveAttribute('href', '/admin/agent')
    expect(await screen.findByText('80%')).toBeInTheDocument() // 20 of 25 questions answered
    expect(screen.getByText('20 of 25 questions')).toBeInTheDocument()
    expect(screen.getByText('“do you integrate with salesforce?”')).toBeInTheDocument()
    expect(screen.getByText(/AI calls: 0 \(the agent is answering from approved text only\)/)).toBeInTheDocument()
  })

  it('switches the period', async () => {
    const user = userEvent.setup()
    renderApp('/admin/agent')
    await user.click(await screen.findByRole('button', { name: 'Last 7 days' }, { timeout: 10_000 }))
    expect(screen.getByRole('button', { name: 'Last 7 days' })).toHaveAttribute('aria-pressed', 'true')
    expect(calls.days).toEqual(['30', '7'])
  })

  it('retries a request waiting for review', async () => {
    const user = userEvent.setup()
    renderApp('/admin/agent')
    const card = (await screen.findByRole('heading', { name: 'Requests waiting for review' }, { timeout: 10_000 })).closest('section')
    await user.click(within(card).getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Sent again')).toBeInTheDocument()
    expect(calls.retried).toEqual([REQUEST_ID])
  })

  it('answers an unanswered question into a draft that keeps the other added answers, then approves it', async () => {
    const user = userEvent.setup()
    renderApp('/admin/agent')
    const gaps = (await screen.findByRole('heading', { name: 'Questions it couldn’t answer' }, { timeout: 10_000 })).closest('section')
    await user.click(within(gaps).getByRole('button', { name: 'Add an answer' }))
    const dialog = await screen.findByRole('dialog', { name: 'Answer this question' })
    expect(within(dialog).getByLabelText(/^Question/)).toHaveValue('do you integrate with salesforce?')
    await user.type(within(dialog).getByLabelText(/^Approved answer/), 'Not yet. Leads export as CSV.')
    await user.click(within(dialog).getByRole('button', { name: 'Save to draft' }))
    expect(await screen.findByText('Answer added to the draft')).toBeInTheDocument()
    expect(calls.drafts).toEqual([
      [
        { question: 'Do you work with realtors?', answer: 'Yes.', url: null },
        { question: 'do you integrate with salesforce?', answer: 'Not yet. Leads export as CSV.', url: null },
      ],
    ])

    await user.click(await screen.findByRole('button', { name: 'Approve draft' }))
    const confirm = await screen.findByRole('alertdialog', {}, { timeout: 5000 }).catch(() => screen.findByRole('dialog', { name: 'Approve version 2?' }))
    await user.click(within(confirm).getByRole('button', { name: 'Approve' }))
    expect(await screen.findByText('Version 2 is live')).toBeInTheDocument()
    expect(calls.published).toEqual(['2'])
  })

  it('removing an added answer saves a draft without it', async () => {
    const user = userEvent.setup()
    renderApp('/admin/agent')
    const added = (await screen.findByRole('heading', { name: 'Added answers' }, { timeout: 10_000 })).closest('section')
    await within(added).findByText('Do you work with realtors?')
    await user.click(within(added).getByRole('button', { name: 'Remove' }))
    expect(await screen.findByText('Removed in the draft')).toBeInTheDocument()
    expect(calls.drafts).toEqual([[]])
  })

  it('the platform’s own account page has a Website agent tab with the last 30 days', async () => {
    renderApp('/admin/tenants/00000074-0000-4000-8000-000000000001?tab=agent')
    const tab = await screen.findByRole('tab', { name: 'Website agent', selected: true }, { timeout: 10_000 })
    expect(tab).toBeInTheDocument()
    expect(await screen.findByText('Demo and appointment requests')).toBeInTheDocument()
    expect(screen.getByText('20 of 25')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open the website agent' })).toHaveAttribute('href', '/admin/agent')
  })

  it('a subscriber’s account page has no Website agent tab', async () => {
    renderApp('/admin/tenants/00000074-0000-4000-8000-000000000003')
    await screen.findByRole('tab', { name: 'Profile' }, { timeout: 10_000 })
    expect(screen.queryByRole('tab', { name: 'Website agent' })).not.toBeInTheDocument()
  })
})
