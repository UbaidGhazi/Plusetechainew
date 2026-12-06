// Serves the staging build (dist-staging) for the chat widget tests, proxying /api and /widget to
// the test API like `vite preview` does. Vite allows only one preview server per project, and the
// production build already uses it. Test use only.
import { createServer, request } from 'node:http'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../dist-staging/', import.meta.url))
// SERVE="4174:3101,4175:3102" starts one server per pair (web port : API port). The second pair
// is the acceptance tests' API, which runs a broken chat provider (acceptance test 5).
const pairs = (process.env.SERVE || `${Number(process.env.PORT) || 4174}:${Number(process.env.API_PORT) || 3101}`)
  .split(',')
  .map((p) => p.split(':').map(Number))
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain', '.json': 'application/json', '.png': 'image/png' }

for (const [port, apiPort] of pairs) createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/widget')) {
    const upstream = request({ host: '127.0.0.1', port: apiPort, path: req.url, method: req.method, headers: req.headers }, (up) => {
      res.writeHead(up.statusCode, up.headers)
      up.pipe(res)
    })
    upstream.on('error', () => res.writeHead(502).end())
    req.pipe(upstream)
    return
  }
  const file = path.normalize(path.join(root, decodeURIComponent(url.pathname)))
  const inside = file.startsWith(root)
  try {
    if (!inside || url.pathname.endsWith('/')) throw new Error('index')
    const body = await readFile(file)
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(body)
  } catch {
    // Single-page app: every other path gets index.html.
    res.writeHead(200, { 'Content-Type': TYPES['.html'] }).end(await readFile(path.join(root, 'index.html')))
  }
}).listen(port, '127.0.0.1', () => console.log(`staging build on http://localhost:${port}`))
