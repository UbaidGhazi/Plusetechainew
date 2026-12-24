import { useSyncExternalStore } from 'react'

// True from 1024 px, where the dashboard menu has room for names. Browsers without matchMedia count as wide.
const list = () => window.matchMedia?.('(min-width: 1024px)')

function subscribe(fn) {
  const mq = list()
  mq?.addEventListener('change', fn)
  return () => mq?.removeEventListener('change', fn)
}
export const useWide = () => useSyncExternalStore(subscribe, () => list()?.matches ?? true, () => true)
