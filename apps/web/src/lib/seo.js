import { useEffect } from 'react'

// Search and social previews for the public pages (website review step 9). Titles stay under
// 60 characters and descriptions under 160, so search results show them whole.
// Only production builds are indexed: every other build keeps noindex (vite.config.js).

export const SITE_URL = (import.meta.env.VITE_SITE_URL || 'https://deskavo.ca').replace(/\/$/, '')

export const PAGE_META = {
  '/subscriptions': {
    title: 'Deskavo · AI for service businesses',
    description: 'Capture customer inquiries across phone, website and WhatsApp, organize leads and help your team turn more inquiries into customers.',
  },
  '/pricing': {
    title: 'Pricing and plans · Deskavo',
    description: 'Monthly plans in Canadian dollars, before tax, with clear monthly allowances. Compare all eight Deskavo assistants.',
  },
  '/assistants': {
    title: 'All assistants · Deskavo',
    description: 'All eight Deskavo assistants: the four you can start today for calls, website and WhatsApp, and the four coming soon.',
  },
  '/growthos': {
    title: 'Business GrowthOS · Deskavo',
    description: 'Run one focused campaign with us for 30 days, follow up on inquiries and see which ones turn into quotes and bookings.',
  },
  '/demo': {
    title: 'Request a demo · Deskavo',
    description: 'Tell us about your business and what you need. A member of the Deskavo team will contact you to arrange a free demo.',
  },
  '/complaint': {
    title: 'Make a complaint · Deskavo',
    description: 'Something went wrong with Deskavo? Tell us what happened. A person on our team reads every complaint and replies to you.',
  },
  '/demos': {
    title: 'Talk to Deskavo · free demo',
    description: 'Call Deskavo’s AI receptionist in your browser in one of four voices, or chat with Deskavo on its website and WhatsApp. Free, nothing to install.',
  },
  '/trust': {
    title: 'Trust and support · Deskavo',
    description: 'What Deskavo keeps, how each business stays separate, how support works and how plans and billing work.',
  },
  '/signup': {
    title: 'Choose a plan · Deskavo',
    description: 'Choose a Deskavo plan and send your request. We confirm the details with you before anything starts.',
  },
}

/**
 * Sets one <meta>/<link> attribute in <head> (creating the tag if needed), marked so the
 * pre-render can copy it. Returns a function that puts the previous value back.
 */
function setHeadTag(tag, key, value, attr, content) {
  let el = document.head.querySelector(`${tag}[${key}="${value}"]`)
  const created = !el
  if (created) {
    el = document.createElement(tag)
    el.setAttribute(key, value)
    document.head.append(el)
  }
  const before = el.getAttribute(attr)
  el.setAttribute(attr, content)
  el.setAttribute('data-page-meta', '')
  return () => (created ? el.remove() : el.setAttribute(attr, before))
}

const tagsFor = (path) => {
  const { title, description } = PAGE_META[path]
  const url = `${SITE_URL}${path}`
  return [
    ['meta', 'name', 'description', 'content', description],
    ['link', 'rel', 'canonical', 'href', url],
    ['meta', 'property', 'og:title', 'content', title],
    ['meta', 'property', 'og:description', 'content', description],
    ['meta', 'property', 'og:url', 'content', url],
  ]
}

/** The same title and tags for the pre-render, which has no document. */
export const headTags = (path) => ({ title: PAGE_META[path].title, tags: tagsFor(path) })

/** Sets the title, description, canonical URL and social preview text while a public page is shown. */
export function usePageMeta(path) {
  const meta = PAGE_META[path]
  useEffect(() => {
    if (!meta) return
    const title = document.title
    document.title = meta.title
    const undo = tagsFor(path).map((tag) => setHeadTag(...tag))
    return () => {
      document.title = title
      undo.forEach((fn) => fn())
    }
  }, [path, meta])
  return meta
}
