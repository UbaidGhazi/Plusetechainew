import { describe, it, expect } from 'vitest'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { checkBuilt, findProblems, secretValues } from './check-built.js'

// The scanner behind `npm run check:built` (brief: built files contain no API key and no C$50 offer).

describe('built-files check', () => {
  it('finds key shapes and the C$50 offer, and lets other prices through', () => {
    expect(findProblems('const k = "AIza' + 'x'.repeat(35) + '"')).toEqual(['Google API key'])
    expect(findProblems('Founding offer: C$50 a month')).toEqual(['C$50 offer text', 'founding offer text'])
    expect(findProblems('C$500 full setup, C$59/month, C$5,000')).toEqual([])
    expect(findProblems('process.env.GEMINI_API_KEY')).toEqual(['secret variable name'])
  })

  it('reads secret values from .env and finds them in a file', () => {
    const secrets = secretValues('# comment\nGEMINI_API_KEY="abcdefgh12345"\nPORT=3001\nSHORT_TOKEN=abc\n')
    expect(secrets).toEqual(['abcdefgh12345'])
    expect(findProblems('x=abcdefgh12345', secrets)).toEqual(['a value from .env'])
  })

  it('scans every built file, and reports a missing build', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'pulse-built-'))
    expect((await checkBuilt({ root, dirs: ['dist'] })).missing).toEqual(['dist'])
    await mkdir(path.join(root, 'dist', 'assets'), { recursive: true })
    await writeFile(path.join(root, '.env'), 'GEMINI_API_KEY=local-secret-value\n')
    await writeFile(path.join(root, 'dist', 'index.html'), '<p>C$69 a month</p>')
    await writeFile(path.join(root, 'dist', 'assets', 'app.js'), 'fetch(x, { key: "local-secret-value" })')
    const out = await checkBuilt({ root, dirs: ['dist'] })
    expect(out.files).toBe(2)
    expect(out.problems).toEqual([{ file: path.join('dist', 'assets', 'app.js'), kinds: ['a value from .env'] }])
  })
})
