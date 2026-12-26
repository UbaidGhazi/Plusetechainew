import { createRoot, hydrateRoot } from 'react-dom/client'
import { createBrowserRouter } from 'react-router'
import { App } from './app.jsx'
import { routerReady } from './lib/routerReady.js'
import { routes } from './router.jsx'
import './styles/index.css'

// Dev-only mock API (VITE_MOCK_API=true). The DEV check lets Vite drop it from production builds.
if (import.meta.env.DEV && import.meta.env.VITE_MOCK_API === 'true') {
  const { startMockApi } = await import('./mocks/browser.js')
  await startMockApi()
}

const router = createBrowserRouter(routes)

const root = document.getElementById('root')
const app = <App router={router} />
// The public pages arrive ready-made (scripts/prerender.js): React takes them over instead of drawing them again.
if (root.dataset.prerendered === window.location.pathname) {
  // The page stays as it is while its code loads. Not `await`: that code imports this file, and each would wait for the other.
  routerReady(router).then(() => {
    document.getElementById('first-paint')?.remove()
    hydrateRoot(root, app)
  })
} else {
  document.getElementById('first-paint')?.remove()
  root.replaceChildren()
  createRoot(root).render(app)
}
