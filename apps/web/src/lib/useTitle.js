import { useEffect } from 'react'

/** Sets the browser tab title while a page is shown. */
export function useTitle(title) {
  useEffect(() => {
    const before = document.title
    document.title = title
    return () => {
      document.title = before
    }
  }, [title])
}
