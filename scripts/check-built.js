// Built-files check (brief test: "Built files contain no API key and no C$50 offer text").
// Run after `npm run build`: node scripts/check-built.js
// Scans every file the browser can download (apps/web/dist, apps/widget/dist) for API-key shapes,
// for the private founding offer and for any secret value in the local .env. It prints the file
// and the kind of problem, never the matched text, so a found secret is not echoed to the console.
import { readdir, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const BUILT_DIRS = ['apps/web/dist', 'apps/widget/dist']

const PATTERNS = [
  ['Google API key', /AIza[0-9A-Za-z_-]{30,}/],
  ['Anthropic or OpenAI key', /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}/],
  ['Stripe secret key', /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/],
  ['Supabase service role key', /service_role/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['secret variable name', /\b(?:GEMINI_API_KEY|ANTHROPIC_API_KEY|SUPABASE_SERVICE_ROLE_KEY|DATABASE_URL|SESSION_SECRET)\b/],
  // C$50 on its own (C$500, C$50.00-like prices of other plans are fine only when followed by a digit).
  ['C$50 offer text', /C\$\s?50(?![\d,])/],
  ['founding offer text', /founding (?:offer|price|member|rate)/i],
]

/** Secret values from a .env text: values of names that look secret, 8+ characters. */
export function secretValues(envText) {
  return envText
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/))
    .filter((m) => m && /KEY|SECRET|TOKEN|PASSWORD|DATABASE_URL/.test(m[1]))
    .map((m) => m[2].replace(/^['"]|['"]$/g, ''))
    .filter((v) => v.length >= 8)
}

/** The kinds of problem in one file's text (empty when clean). */
export function findProblems(text, secrets = []) {
  const found = PATTERNS.filter(([, re]) => re.test(text)).map(([kind]) => kind)
  if (secrets.some((s) => text.includes(s))) found.push('a value from .env')
  return found
}

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) yield* walk(full)
    else yield full
  }
}

export async function checkBuilt({ root = ROOT, dirs = BUILT_DIRS } = {}) {
  const missing = dirs.filter((d) => !existsSync(path.join(root, d)))
  if (missing.length) return { missing, problems: [], files: 0 }
  const envPath = path.join(root, '.env')
  const secrets = existsSync(envPath) ? secretValues(await readFile(envPath, 'utf8')) : []
  const problems = []
  let files = 0
  for (const dir of dirs) {
    for await (const file of walk(path.join(root, dir))) {
      files++
      const kinds = findProblems(await readFile(file, 'latin1'), secrets)
      if (kinds.length) problems.push({ file: path.relative(root, file), kinds })
    }
  }
  return { missing, problems, files }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { missing, problems, files } = await checkBuilt()
  if (missing.length) {
    console.error(`No build found in ${missing.join(', ')}. Run npm run build first.`)
    process.exit(1)
  }
  for (const p of problems) console.error(`${p.file}: ${p.kinds.join(', ')}`)
  console.log(problems.length ? `${problems.length} of ${files} built files have a problem.` : `${files} built files checked: no API key, no secret value, no C$50 offer text.`)
  process.exit(problems.length ? 1 : 0)
}
