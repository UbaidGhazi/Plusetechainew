import { useSyncExternalStore } from 'react'

const never = () => () => {}

/**
 * False on the server and while React takes over a pre-rendered page (scripts/prerender.js), true from then on.
 * Anything that depends on the visitor's browser waits for true, so the first render matches the ready-made HTML.
 */
export const useHydrated = () => useSyncExternalStore(never, () => true, () => false)
