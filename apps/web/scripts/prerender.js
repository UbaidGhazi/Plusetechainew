// Pre-renders the landing page (plan Section 11: "Pre-render landing page before public launch").
//
//   VITE_APP_ENV=production npm run build -w @pulse/web
//   npm run prerender -w @pulse/web
//
// Loads /subscriptions from the built files in headless Chromium and writes the rendered page to
// dist/subscriptions.html (and dist/subscriptions/index.html), so visitors and search engines get the content before any
// JavaScript runs. The app then starts as usual and takes over the page. Every other route keeps
// the plain app shell (dist/index.html), so app pages never show landing content first.
// Hosting: serve /subscriptions from subscriptions.html, everything else from index.html,
// and redirect / to /subscriptions.
import { createServer } from 'node:http'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain', '.png': 'image/png' }
export const LANDING_PATH = '/subscriptions'

/** Serves a built app on a free port: files as they are, every other path gets index.html. */
export function serveStatic(root) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    if (url.pathname.startsWith('/api/')) return res.writeHead(404).end() // no API while rendering
    const file = path.normalize(path.join(root, decodeURIComponent(url.pathname)))
    try {
      if (!file.startsWith(root) || url.pathname.endsWith('/')) throw new Error('index')
      const body = await readFile(file) // before writeHead, so a missing file can still get index.html
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(body)
    } catch {
      res.writeHead(200, { 'Content-Type': TYPES['.html'] }).end(await readFile(path.join(root, 'index.html')))
    }
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

/** True when the build is a public production build (no noindex tag). */
export const isProductionBuild = (html) => !/<meta name="robots"[^>]*noindex/.test(html)

/**
 * Renders the landing page from distDir and writes <outDir>/subscriptions.html and
 * <outDir>/subscriptions/index.html.
 * Returns the file path and the HTML.
 */
export async function prerenderLanding({ distDir, outDir = distDir }) {
  const root = path.resolve(distDir) + path.sep
  const template = await readFile(path.join(root, 'index.html'), 'utf8')
  if (!template.includes('<div id="root"></div>')) throw new Error('dist/index.html has no empty <div id="root"></div>: build first, and pre-render only once.')
  const server = await serveStatic(root)
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' })
    await page.goto(`http://127.0.0.1:${server.address().port}${LANDING_PATH}`, { waitUntil: 'networkidle' })
    await page.getByRole('heading', { level: 1 }).waitFor()
    const markup = await page.locator('#root').innerHTML()
    // The page's title, description, canonical link and preview tags (src/lib/seo.js), so search
    // engines and link previews see them without running JavaScript.
    const head = await page.evaluate(() => ({
      title: globalThis.document.title, // runs in the page
      tags: [...globalThis.document.head.querySelectorAll('[data-page-meta]')].map((el) => el.outerHTML),
    }))
    let html = template.replace('<div id="root"></div>', `<div id="root" data-prerendered="">${markup}</div>`)
    html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${head.title.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</title>`)
    for (const tag of head.tags) {
      const key = tag.match(/^<(meta|link)\s[^>]*?(name|property|rel)="([^"]+)"/)
      if (!key) continue
      const existing = new RegExp(`\\s*<${key[1]}\\s[^>]*${key[2]}="${key[3]}"[^>]*>`)
      html = html.replace(existing, '').replace('</head>', () => `  ${tag}\n  </head>`)
    }
    // Both forms, so /subscriptions works on hosts with "clean URLs" (subscriptions.html, also what
    // vite preview serves) and on hosts that serve folder indexes (subscriptions/index.html).
    const file = path.join(outDir, `${LANDING_PATH.slice(1)}.html`)
    const folderFile = path.join(outDir, LANDING_PATH.slice(1), 'index.html')
    await mkdir(path.dirname(folderFile), { recursive: true })
    await writeFile(file, html)
    await writeFile(folderFile, html)
    return { file, folderFile, html }
  } finally {
    await browser.close()
    server.close()
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const distDir = fileURLToPath(new URL('../dist/', import.meta.url))
  const force = process.argv.includes('--force')
  const template = await readFile(path.join(distDir, 'index.html'), 'utf8').catch(() => null)
  if (!template) {
    console.error('No build found. Run: VITE_APP_ENV=production npm run build -w @pulse/web')
    process.exit(1)
  }
  if (!isProductionBuild(template) && !force) {
    console.error('This build is not a production build (it has the noindex tag). Build with VITE_APP_ENV=production, or pass --force to try it anyway.')
    process.exit(1)
  }
  try {
    const { file } = await prerenderLanding({ distDir })
    console.log(`Pre-rendered ${LANDING_PATH} -> ${path.relative(process.cwd(), file)}`)
  } catch (err) {
    console.error(err.message)
    process.exit(1)
  }
}
