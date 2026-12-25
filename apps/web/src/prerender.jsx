import { renderToString } from 'react-dom/server'
import { createMemoryRouter } from 'react-router'
import { App } from './app.jsx'
import { routes } from './router.jsx'
import { headTags } from './lib/seo.js'

/** Used by scripts/prerender.js at build time, never in the browser: one public page as HTML, with its head tags. */
export function render(path) {
  return { markup: renderToString(<App router={createMemoryRouter(routes, { initialEntries: [path] })} />), ...headTags(path) }
}
