import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { PAGE_META, SITE_URL, usePageMeta } from './seo.js'

function Page({ path }) {
  usePageMeta(path)
  return null
}

const head = (sel, attr) => document.head.querySelector(sel)?.getAttribute(attr) ?? null

describe('page meta', () => {
  it('keeps titles and descriptions short enough to show whole in search results', () => {
    for (const [path, m] of Object.entries(PAGE_META)) {
      expect(m.title.length, path).toBeLessThanOrEqual(60)
      expect(m.description.length, path).toBeLessThanOrEqual(160)
      expect(m.description, path).not.toMatch(/C\$50|founding|24\/7|guarantee/i)
    }
  })

  it('sets the title, description, canonical and preview tags, and puts them back on leaving', () => {
    document.title = 'Before'
    const { unmount } = render(<Page path="/pricing" />)
    expect(document.title).toBe(PAGE_META['/pricing'].title)
    expect(head('meta[name="description"]', 'content')).toBe(PAGE_META['/pricing'].description)
    expect(head('link[rel="canonical"]', 'href')).toBe(`${SITE_URL}/pricing`)
    expect(head('meta[property="og:title"]', 'content')).toBe(PAGE_META['/pricing'].title)
    expect(head('meta[property="og:url"]', 'content')).toBe('https://deskavo.ca/pricing')
    unmount()
    expect(document.title).toBe('Before')
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull()
  })

  it('does nothing for a page without meta', () => {
    document.title = 'Before'
    render(<Page path="/solutions/unknown" />)
    expect(document.title).toBe('Before')
  })
})
