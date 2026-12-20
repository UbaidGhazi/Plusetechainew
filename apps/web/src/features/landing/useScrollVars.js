import { useEffect, useRef } from 'react'

export const clamp01 = (n) => Math.min(1, Math.max(0, n))

/**
 * The window height for pinned sections, steady while scrolling. On touch screens the address bar
 * shows and hides as you scroll, changing innerHeight by 50 to 100 px each time; resizing a pinned
 * section to follow it makes the page jump. There the height only changes when the width does
 * (turning the phone). Desktop windows follow every resize.
 */
export function stableViewport() {
  const touch = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
  let width = window.innerWidth
  let height = window.innerHeight
  return {
    get() {
      if (!touch || window.innerWidth !== width) {
        width = window.innerWidth
        height = window.innerHeight
      }
      return height
    },
  }
}

/**
 * The step to show for scroll position f (0 to last): rounds to the nearest step, but only leaves
 * the current one once the scroll is clearly past half-way, so a card does not flip back and forth
 * (and restart its picture) when the scroll rests near the middle.
 */
export function steadyStep(f, current, margin = 0.12) {
  const nearest = Math.round(f)
  if (current < 0 || nearest === current) return nearest
  return Math.abs(f - current) > 0.5 + margin ? nearest : current
}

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
