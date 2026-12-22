import http from 'node:http'
import net from 'node:net'
import { spawn } from 'node:child_process'

// A public address for test calls to the local API: npm run voice:tunnel
//
// cloudflared gives a temporary https address. Everything it receives goes through a gate that lets
// only the phone company's routes in: the local app has demo logins and must not be on the internet.
// Every request that gets in is still checked by its signature or call token (routes/voiceAgent.js).
// The address changes each time this starts.

const API_PORT = Number(process.env.PORT) || 3001
const GATE_PORT = 3002
const OPEN = /^\/api\/voice\/(telnyx\/(incoming|briefing|dropped|transfer-result)|stream)(\?|$)/

const gate = http.createServer((req, res) => {
  if (req.method !== 'POST' || !OPEN.test(req.url)) return res.writeHead(404).end()
  const api = http.request({ host: '127.0.0.1', port: API_PORT, method: 'POST', path: req.url, headers: req.headers }, (answer) => {
    console.log(`${new Date().toLocaleTimeString()} ${req.url.split('?')[0]} -> ${answer.statusCode}`)
    res.writeHead(answer.statusCode, answer.headers)
    answer.pipe(res)
  })
  api.on('error', () => res.writeHead(502).end())
  req.pipe(api)
})
gate.on('upgrade', (req, socket, head) => {
  if (!/^\/api\/voice\/stream(\?|$)/.test(req.url)) return socket.destroy()
  console.log(`${new Date().toLocaleTimeString()} call audio connected`)
  const api = net.connect(API_PORT, '127.0.0.1', () => {
    const headers = req.rawHeaders.reduce((all, h, i) => all + (i % 2 ? `${h}\r\n` : `${h}: `), '')
    api.write(`GET ${req.url} HTTP/1.1\r\n${headers}\r\n`)
    api.write(head)
    socket.pipe(api).pipe(socket)
  })
  api.on('error', () => socket.destroy())
  socket.on('error', () => api.destroy())
})

gate.listen(GATE_PORT, '127.0.0.1', () => {
  const tunnel = spawn(process.env.CLOUDFLARED || 'cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${GATE_PORT}`])
  let url = null
  let announced = false
  tunnel.stderr.on('data', (d) => {
    const text = String(d)
    url ??= text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)?.[0] ?? null
    for (const line of text.split('\n')) if (/ ERR |^failed /.test(line)) console.error(line.trim())
    // The address exists before it works: say it only once Cloudflare is connected.
    if (!url || announced || !text.includes('Registered tunnel connection')) return
    announced = true
    console.log(`\nIn .env (then restart the API):  VOICE_PUBLIC_URL=${url}\nTelnyx Voice URL (POST):         ${url}/api/voice/telnyx/incoming\n`)
  })
  tunnel.on('error', (err) => {
    console.error(`cloudflared did not start (${err.code}). Is it installed?`)
    process.exit(1)
  })
  tunnel.on('exit', (code) => process.exit(code ?? 1))
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => tunnel.kill())
})
