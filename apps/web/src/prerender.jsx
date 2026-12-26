import { renderToString } from 'react-dom/server'
import { createMemoryRouter } from 'react-router'
import { App } from './app.jsx'
import { routes } from './router.jsx'
import { headTags } from './lib/seo.js'
import { routerReady } from './lib/routerReady.js'

/** Used by scripts/prerender.js at build time, never in the browser: one public page as HTML, with its head tags. */
export async function render(path) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  await routerReady(router) // most pages load their code first
  const markup = renderToString(<App router={router} />)
  router.dispose()
  return { markup, ...headTags(path) }
}
