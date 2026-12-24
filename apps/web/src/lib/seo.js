import { useEffect } from 'react'

// Search and social previews for the public pages (website review step 9). Titles stay under
// 60 characters and descriptions under 160, so search results show them whole.
// Only production builds are indexed: every other build keeps noindex (vite.config.js).

export const SITE_URL = (import.meta.env.VITE_SITE_URL || 'https://deskavo.ca').replace(/\/$/, '')

export const PAGE_META = {
  '/subscriptions': {
    title: 'Deskavo by Pulse Tech AI · AI for service businesses',
    description: 'Capture customer inquiries across phone, website and WhatsApp, organize leads and help your team turn more inquiries into customers.',
  },
  '/pricing': {
    title: 'Pricing and plans · Deskavo by Pulse Tech AI',
    description: 'Monthly plans in Canadian dollars, before tax, with clear monthly allowances. Compare all eight Deskavo assistants.',
  },
  '/solutions': {
    title: 'Solutions · Deskavo by Pulse Tech AI',
    description: 'AI Receptionist, Website Lead Desk and WhatsApp Lead Desk: what each one does, what it never does, and how setup works.',
  },
  '/solutions/ai-receptionist': {
    title: 'AI Receptionist · Deskavo by Pulse Tech AI',
    description: 'An AI that answers calls from your approved FAQs, says it is an AI, and turns anything else into a callback request for your team.',
  },
  '/solutions/website-lead-desk': {
    title: 'Website Lead Desk · Deskavo by Pulse Tech AI',
    description: 'A website chat that answers from approved FAQs, captures inquiries and hands complex requests to your team.',
  },
  '/solutions/whatsapp-lead-desk': {
    title: 'WhatsApp Lead Desk · Deskavo by Pulse Tech AI',
    description: 'Greeting, away message and saved replies on your WhatsApp Business app, with every conversation logged as a lead.',
  },
  '/demo': {
    title: 'Request a demo · Deskavo by Pulse Tech AI',
    description: 'Tell us about your business and what you need. A member of the Deskavo team will contact you to arrange a free demo.',
  },
  '/complaint': {
    title: 'Make a complaint · Deskavo by Pulse Tech AI',
    description: 'Something went wrong with Deskavo? Tell us what happened. A person on our team reads every complaint and replies to you.',
  },
  '/demos': {
    title: 'Talk to Deskavo by Pulse Tech AI · free demo',
    description: 'Call Deskavo’s AI receptionist in your browser in one of four voices, or chat with Deskavo on its website and WhatsApp. Free, nothing to install.',
  },
  '/trust': {
    title: 'Trust and support · Deskavo by Pulse Tech AI',
    description: 'What Deskavo keeps, how each business stays separate, how support works and how plans and billing work.',
  },
  '/signup': {
    title: 'Choose a plan · Deskavo by Pulse Tech AI',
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

/** Sets the title, description, canonical URL and social preview text while a public page is shown. */
export function usePageMeta(path) {
  const meta = PAGE_META[path]
  useEffect(() => {
    if (!meta) return
    const url = `${SITE_URL}${path}`
    const title = document.title
    document.title = meta.title
    const undo = [
      setHeadTag('meta', 'name', 'description', 'content', meta.description),
      setHeadTag('link', 'rel', 'canonical', 'href', url),
      setHeadTag('meta', 'property', 'og:title', 'content', meta.title),
      setHeadTag('meta', 'property', 'og:description', 'content', meta.description),
      setHeadTag('meta', 'property', 'og:url', 'content', url),
    ]
    return () => {
      document.title = title
      undo.forEach((fn) => fn())
    }
  }, [path, meta])
  return meta
}
