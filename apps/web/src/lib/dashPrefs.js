import { useSyncExternalStore } from 'react'

// How one person likes their dashboard, kept in this browser only (never anything secret):
// theme 'light' | 'dark', menu 'names' | 'icons', the menu sections they closed, and the admin's first page after signing in.

const KEY = 'deskavo:dashboard'
const DEFAULTS = Object.freeze({ theme: 'light', menu: 'names', closed: [], firstPage: '/admin' })
const listeners = new Set()

function read() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY)) }
  } catch {
    return DEFAULTS // storage blocked or damaged
  }
}
let prefs = read()

export const getDashPrefs = () => prefs

export function setDashPrefs(changes) {
  prefs = { ...prefs, ...changes }
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs))
  } catch {
    // Storage blocked: the choice still holds until the page is reloaded.
  }
  listeners.forEach((fn) => fn())
}

const subscribe = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export const useDashPrefs = () => useSyncExternalStore(subscribe, getDashPrefs)

/** Pages an admin can choose to open first. */
export const FIRST_PAGES = [
  ['/admin', 'Overview'],
  ['/admin/leads', 'Leads'],
  ['/admin/tenants', 'Businesses'],
  ['/admin/approvals', 'Approvals'],
]
/** Where to go right after sign-in: the admin's chosen first page, or the role's home. */
export function firstPageFor(me, home) {
  const chosen = prefs.firstPage
  return me?.user?.role === 'admin' && FIRST_PAGES.some(([to]) => to === chosen) ? chosen : home
}
