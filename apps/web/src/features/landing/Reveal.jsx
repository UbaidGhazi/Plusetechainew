import { useEffect, useRef, useState } from 'react'
import { cx } from '../../lib/cx.js'
import { useHydrated } from '../../lib/useHydrated.js'

// Spec 5: reveal on scroll once, at 20% visibility. Content stays visible when animation can't
// run (no IntersectionObserver) or isn't wanted (reduced motion): then nothing is ever hidden.
const canAnimate = () =>
  typeof window !== 'undefined' &&
  'IntersectionObserver' in window &&
  !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// margin: an IntersectionObserver rootMargin, for content that should wait until it is higher on screen.
export function Reveal({ as: Tag = 'div', index = 0, margin, className, style, children, ...rest }) {
  const ref = useRef(null)
  const hydrated = useHydrated()
  const [state, setState] = useState(() => (hydrated && canAnimate() ? 'waiting' : 'static'))

  // On the ready-made landing page everything starts visible: only what is still below the screen waits.
  const [takenOver] = useState(!hydrated)
  useEffect(() => {
    if (!takenOver || !canAnimate()) return
    const io = new IntersectionObserver(([entry]) => {
      if (entry.boundingClientRect.top > window.innerHeight) setState('waiting')
      io.disconnect()
    })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [takenOver])

  useEffect(() => {
    if (state !== 'waiting') return
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setState('shown')
          io.disconnect()
        }
      },
      { threshold: 0.2, rootMargin: margin },
    )
    io.observe(ref.current)
    return () => io.disconnect()
  }, [state, margin])

  return (
    <Tag
      ref={ref}
      {...rest}
      style={{ ...style, '--i': index }}
      className={cx(className, state === 'waiting' && 'opacity-0', state === 'shown' && 'a-reveal')}
    >
      {children}
    </Tag>
  )
}
