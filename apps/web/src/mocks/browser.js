// Starts the mock API in the browser. Imported only when import.meta.env.DEV and
// VITE_MOCK_API=true (see main.jsx), so none of this reaches production builds.
import { setupWorker } from 'msw/browser'
import { createStore } from './store.js'
import { createHandlers } from './handlers.js'

const DEV_USERS = { admin: 'admin@pulse.test', staff: 'both@harbour.test' }

export async function startMockApi() {
  const store = createStore()
  const worker = setupWorker(...createHandlers(store, { defaultEmail: DEV_USERS[import.meta.env.VITE_DEV_ROLE] ?? null }))
  await worker.start({ onUnhandledRequest: 'bypass', quiet: true })
  console.info('[mock api] on. Sign in as any seeded *.test user with password "demo".')
}
