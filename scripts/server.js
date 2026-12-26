// Starts the Python server (apps/server) with the right Python: DESKAVO_PYTHON, else the virtual environment in
// ~/.venvs/deskavo (outside OneDrive), else "python3"/"python".
//   node scripts/server.js             the server with the settings in .env; without a DATABASE_URL there: demo
//   node scripts/server.js demo        a throwaway database with sample data, everyone's password is "demo"
//   node scripts/server.js test [...]  its tests
//   node scripts/server.js email       one test email to LEAD_ALERT_EMAIL, with the settings in .env
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const windows = process.platform === 'win32'
const venv = path.join(homedir(), '.venvs', 'deskavo', windows ? 'Scripts/python.exe' : 'bin/python')
const python = process.env.DESKAVO_PYTHON || (existsSync(venv) ? venv : windows ? 'python' : 'python3')
const root = fileURLToPath(new URL('../', import.meta.url))
const settings = path.join(root, '.env')
const hasDatabase = process.env.DATABASE_URL || (existsSync(settings) && /^DATABASE_URL=\S/m.test(readFileSync(settings, 'utf8')))
const [task = hasDatabase ? 'live' : 'demo', ...rest] = process.argv.slice(2)
const args = { live: ['-m', 'app', '--env-file', settings], demo: ['demo.py'], email: ['-m', 'app', '--env-file', settings, '--test-email'], test: ['-m', 'pytest', '-q', ...rest] }[task]
const env = { ...process.env, PY_API_PORT: process.env.PY_API_PORT || process.env.API_PORT || '3001' }
const server = spawn(python, args, { cwd: path.join(root, 'apps/server'), stdio: 'inherit', env })
server.on('error', (err) => {
  console.error(`Python did not start (${err.code}). Set it up once: see apps/server/README.md.`)
  process.exit(1)
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal))
server.on('exit', (code) => process.exit(code ?? 0))
