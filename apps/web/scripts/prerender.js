// Pre-renders the landing page, as the last step of every build (npm run build -w @pulse/web).
//
// Renders / with React on the server side (src/prerender.jsx, no browser needed) and writes it as
// dist/index.html, so visitors and search engines get the content before any JavaScript runs. In the
// browser the app takes that page over (src/main.jsx). The plain app shell moves to dist/app.html: hosts
// serve it for every other route, so app pages never show landing content (vercel.json, deploy/aws/Caddyfile).
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'vite'

const WEB_DIR = fileURLToPath(new URL('../', import.meta.url))
export const LANDING_PATH = '/'
const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** Builds src/prerender.jsx for Node (the same files and asset names as the site) and renders one page with it. */
async function renderPage(pagePath) {
  await mkdir(path.join(WEB_DIR, 'node_modules'), { recursive: true })
  const outDir = await mkdtemp(path.join(WEB_DIR, 'node_modules/.prerender-'))
  try {
    await build({ root: WEB_DIR, logLevel: 'error', build: { ssr: 'src/prerender.jsx', outDir, emptyOutDir: true, copyPublicDir: false } })
    const { render } = await import(pathToFileURL(path.join(outDir, 'prerender.js')).href)
    return render(pagePath)
  } finally {
    await rm(outDir, { recursive: true, force: true })
  }
}

/** Writes the landing page to <distDir>/index.html and the app shell to <distDir>/app.html. Running it again is fine. */
export async function prerenderLanding({ distDir }) {
  const file = path.join(distDir, 'index.html')
  const shellFile = path.join(distDir, 'app.html')
  let template = await readFile(file, 'utf8')
  if (template.includes('data-prerendered') && existsSync(shellFile)) template = await readFile(shellFile, 'utf8')
  if (!template.includes('<div id="root"></div>')) throw new Error('dist/index.html has no empty <div id="root"></div>: build first.')
  const { markup, title, tags } = await renderPage(LANDING_PATH)
  let html = template.replace('<div id="root"></div>', () => `<div id="root" data-prerendered="${LANDING_PATH}">${markup}</div>`)
  html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>`)
  for (const [tag, key, value, attr, content] of tags) {
    html = html.replace(new RegExp(`\\s*<${tag}\\s[^>]*${key}="${value}"[^>]*>`), '')
    html = html.replace('</head>', () => `  <${tag} ${key}="${value}" ${attr}="${escapeHtml(content)}" data-page-meta="">\n  </head>`)
  }
  // The page is readable without the app, so its styles and fonts download first.
  html = html.replace('<script type="module"', '<script type="module" fetchpriority="low"')
  // The first screen is drawn before the sections below it. src/main.jsx removes this when the app starts.
  html = html.replace('</head>', '  <style id="first-paint">#main > :nth-child(n + 2), .foot-navy { content-visibility: auto; contain-intrinsic-size: auto 900px }</style>\n  </head>')
  await writeFile(shellFile, template)
  await writeFile(file, html)
  return { file, shellFile, html }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { file } = await prerenderLanding({ distDir: path.join(WEB_DIR, 'dist') })
  console.log(`Pre-rendered ${LANDING_PATH} -> ${path.relative(process.cwd(), file)}`)
}
