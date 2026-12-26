// Pre-renders the public pages, as the last step of every build (npm run build -w @pulse/web).
//
// Renders each page with React on the server side (src/prerender.jsx, no browser needed) and writes it as
// dist/<page>/index.html (the landing page: dist/index.html), so visitors and search engines get the content
// before any JavaScript runs. In the browser the app takes that page over (src/main.jsx). The plain app shell
// moves to dist/app.html: hosts serve it for every other route, so app pages never show public content
// (vercel.json, deploy/aws/Caddyfile).
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'vite'
import { PUBLIC_PATHS } from './publicPaths.js'

const WEB_DIR = fileURLToPath(new URL('../', import.meta.url))
const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** Builds src/prerender.jsx for Node (the same files and asset names as the site) and renders every public page with it. */
async function renderPages() {
  await mkdir(path.join(WEB_DIR, 'node_modules'), { recursive: true })
  const outDir = await mkdtemp(path.join(WEB_DIR, 'node_modules/.prerender-'))
  try {
    await build({ root: WEB_DIR, logLevel: 'error', build: { ssr: 'src/prerender.jsx', outDir, emptyOutDir: true, copyPublicDir: false } })
    const { render } = await import(pathToFileURL(path.join(outDir, 'prerender.js')).href)
    const pages = []
    for (const pagePath of PUBLIC_PATHS) pages.push({ pagePath, ...(await render(pagePath)) })
    return pages
  } finally {
    await rm(outDir, { recursive: true, force: true })
  }
}

/** One page as a whole HTML document: its content and head tags in the app shell. */
function pageHtml(template, { pagePath, markup, title, tags }) {
  let html = template.replace('<div id="root"></div>', () => `<div id="root" data-prerendered="${pagePath}">${markup}</div>`)
  html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>`)
  for (const [tag, key, value, attr, content] of tags) {
    html = html.replace(new RegExp(`\\s*<${tag}\\s[^>]*${key}="${value}"[^>]*>`), '')
    html = html.replace('</head>', () => `  <${tag} ${key}="${value}" ${attr}="${escapeHtml(content)}" data-page-meta="">\n  </head>`)
  }
  // The page is readable without the app, so its styles and fonts download first.
  html = html.replace('<script type="module"', '<script type="module" fetchpriority="low"')
  // A form sent before the app has started would put what was typed in the page's address: it waits for the app instead.
  if (markup.includes('<form')) html = html.replace('</head>', "  <script>addEventListener('submit', (e) => e.preventDefault(), true)</script>\n  </head>")
  // The landing page's first screen is drawn before the sections below it. src/main.jsx removes this when the app starts.
  if (pagePath === '/') html = html.replace('</head>', '  <style id="first-paint">#main > :nth-child(n + 2), .foot-navy { content-visibility: auto; contain-intrinsic-size: auto 900px }</style>\n  </head>')
  return html
}

/** Writes the public pages into distDir, and the app shell to <distDir>/app.html. Running it again is fine. */
export async function prerenderPages({ distDir }) {
  const file = path.join(distDir, 'index.html')
  const shellFile = path.join(distDir, 'app.html')
  let template = await readFile(file, 'utf8')
  if (template.includes('data-prerendered') && existsSync(shellFile)) template = await readFile(shellFile, 'utf8')
  if (!template.includes('<div id="root"></div>')) throw new Error('dist/index.html has no empty <div id="root"></div>: build first.')
  await writeFile(shellFile, template)
  const pages = {}
  for (const page of await renderPages()) {
    if (!page.markup.includes('<h1')) throw new Error(`${page.pagePath} rendered without its content.`)
    const target = path.join(distDir, page.pagePath, 'index.html')
    await mkdir(path.dirname(target), { recursive: true })
    pages[page.pagePath] = pageHtml(template, page)
    await writeFile(target, pages[page.pagePath])
  }
  return { file, shellFile, pages }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { pages } = await prerenderPages({ distDir: path.join(WEB_DIR, 'dist') })
  console.log(`Pre-rendered ${Object.keys(pages).join(' ')}`)
}
