import { resolve, sep } from 'node:path'
import { z } from 'zod'

// Gateway settings from the environment (plan Section 12). Nothing here reaches a browser.
//
//   WHATSAPP_WEBHOOK_SECRET  shared with the API; signs every event
//   WA_API_URL               the API, default http://localhost:3001
//   WA_DATA_DIR              where the WhatsApp link files live. Must be outside this repo and
//                            outside OneDrive: they are as sensitive as a password.
//   WA_ALLOWED_NUMBERS       comma-separated test phones; only these get replies (required while
//                            testing; "*" answers everyone, only after a pilot is approved)
//   WA_BATCH_MS              wait after the last message before answering (default 4000)
//   WA_NUMBER                the business's WhatsApp number this gateway links (as the admin added it).
//                            Its QR codes go to that business's dashboard; another number is refused.

const schema = z.object({
  WHATSAPP_WEBHOOK_SECRET: z.string().min(16, 'WHATSAPP_WEBHOOK_SECRET must be at least 16 characters.'),
  WA_API_URL: z.url().default('http://localhost:3001'),
  WA_DATA_DIR: z.string().min(1, 'Set WA_DATA_DIR to a folder outside the repo and OneDrive.'),
  WA_ALLOWED_NUMBERS: z.string().min(1, 'Set WA_ALLOWED_NUMBERS to your test phones (comma-separated).'),
  WA_BATCH_MS: z.coerce.number().int().min(0).max(15_000).default(4_000),
  WA_NUMBER: z
    .string({ error: 'Set WA_NUMBER to the business’s WhatsApp number, with its country code.' })
    .transform((v) => v.replace(/[\s().+-]/g, ''))
    .pipe(z.string().regex(/^[1-9][0-9]{6,14}$/, 'Set WA_NUMBER to the business’s WhatsApp number, with its country code.')),
})

export function loadConfig(env = process.env, { repoRoot = resolve(import.meta.dirname, '../../..') } = {}) {
  const parsed = schema.safeParse(env)
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n'))
  const c = parsed.data
  const dataDir = resolve(c.WA_DATA_DIR)
  const inside = (root) => (dataDir + sep).toLowerCase().startsWith((resolve(root) + sep).toLowerCase())
  if (inside(repoRoot)) throw new Error('WA_DATA_DIR must be outside the repo: the link files must never be committed.')
  if (/[\\/]onedrive[\\/ -]/i.test(dataDir + sep)) throw new Error('WA_DATA_DIR must be outside OneDrive: the link files must not be synced.')
  const allow = c.WA_ALLOWED_NUMBERS.trim() === '*' ? [] : c.WA_ALLOWED_NUMBERS.split(',').map((s) => s.trim()).filter(Boolean)
  return { secret: c.WHATSAPP_WEBHOOK_SECRET, apiUrl: c.WA_API_URL, dataDir, allow, batchMs: c.WA_BATCH_MS, number: c.WA_NUMBER }
}
