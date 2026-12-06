// Starts the mock API in the browser. Imported only when import.meta.env.DEV and
// VITE_MOCK_API=true (see main.jsx), so none of this reaches production builds.
import { setupWorker } from 'msw/browser'
import { createStore } from './store.js'
import { createHandlers } from './handlers.js'

export async function startMockApi() {
  const store = createStore()
  const worker = setupWorker(...createHandlers(store))
  await worker.start({ onUnhandledRequest: 'bypass', quiet: true })
  console.info('[mock api] on. Sign in as any seeded *.test user with password "demo"; admin@pulse.test and both@harbour.test then accept any 6-digit code.')
}
