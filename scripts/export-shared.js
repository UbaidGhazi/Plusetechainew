// Writes apps/server/app/shared.json: the prices, plans, roles, labels and approved facts of
// packages/shared, so the Python server reads the same data as the website. Run after changing
// packages/shared: npm run shared:export. apps/server/tests checks that the file is up to date.
import { writeFileSync } from 'node:fs'
import * as shared from '@pulse/shared'
import * as freeDemos from '../packages/shared/siteCopy/freeDemos.js'

const isData = (v) => typeof v !== 'function' && !(v && typeof v === 'object' && ('_zod' in v || v instanceof RegExp))
const data = (module) => Object.fromEntries(Object.entries(module).filter(([, v]) => isData(v)).sort(([a], [b]) => (a < b ? -1 : 1)))

const out = JSON.stringify({ ...data(shared), ...data(freeDemos), SITE_KNOWLEDGE_ITEMS: shared.siteKnowledgeItems() }, null, 1) + '\n'
if (process.argv.includes('--print')) process.stdout.write(out)
else writeFileSync(new URL('../apps/server/app/shared.json', import.meta.url), out)
