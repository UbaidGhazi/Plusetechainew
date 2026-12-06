import { describe, it, expect } from 'vitest'
import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { writeWhatsappKit } from './whatsapp-link.js'

describe('whatsapp-link script', () => {
  it('writes the link, an SVG and a PNG QR code for it', async () => {
    const out = await mkdtemp(path.join(tmpdir(), 'pulse-whatsapp-'))
    const { link, files } = await writeWhatsappKit({ number: '+1 555 010 0200', text: 'Hi! I have a question.', out })
    expect(link).toBe('https://wa.me/15550100200?text=Hi!%20I%20have%20a%20question.')
    expect((await readFile(files.link, 'utf8')).trim()).toBe(link)
    expect(await readFile(files.svg, 'utf8')).toMatch(/^<svg/)
    const png = await readFile(files.png)
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    expect((await stat(files.png)).size).toBeGreaterThan(1000)
  })

  it('refuses the seeded voice number and any voice number given', async () => {
    const out = await mkdtemp(path.join(tmpdir(), 'pulse-whatsapp-'))
    await expect(writeWhatsappKit({ number: '+1 555 010 0100', out })).rejects.toThrow(/voice receptionist number/)
    await expect(writeWhatsappKit({ number: '+1 555 010 0300', voiceNumbers: ['+15550100300'], out })).rejects.toThrow(/voice/)
  })
})
