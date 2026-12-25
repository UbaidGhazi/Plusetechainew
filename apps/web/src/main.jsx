import { createRoot, hydrateRoot } from 'react-dom/client'
import { createBrowserRouter } from 'react-router'
import { App } from './app.jsx'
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
// The landing page arrives ready-made (scripts/prerender.js): React takes it over instead of drawing it again.
document.getElementById('first-paint')?.remove()
if (root.dataset.prerendered === window.location.pathname) hydrateRoot(root, app)
else {
  root.replaceChildren()
  createRoot(root).render(app)
}
