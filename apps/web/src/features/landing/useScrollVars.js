import { useEffect, useRef } from 'react'

export const clamp01 = (n) => Math.min(1, Math.max(0, n))

/**
 * Writes scroll-linked CSS variables on an element, once per frame, so nothing re-renders while
 * scrolling (the same approach as the hero). `compute(el, viewportHeight)` returns
 * { '--name': number } and may also set styles on `el` itself. Every value follows the visitor's
 * own scrolling; nothing plays on its own.
 */
export function useScrollVars(compute) {
  const ref = useRef(null)
  const computeRef = useRef(compute)

  useEffect(() => {
    computeRef.current = compute
  })

  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const el = ref.current
      if (!el) return
      const vars = computeRef.current(el, window.innerHeight)
      for (const [name, value] of Object.entries(vars)) el.style.setProperty(name, value.toFixed(3))
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [])

  return ref
}
