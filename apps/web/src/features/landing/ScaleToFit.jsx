import { useEffect, useRef, useState } from 'react'
import { cx } from '../../lib/cx.js'

/**
 * Shows a desktop layout complete on small screens: when the space is narrower than `width`, the
 * children are drawn at `width` and scaled down to fit (the box keeps the scaled height); when there
 * is room they simply fill it. Without ResizeObserver (tests, old browsers) they fill the space.
 */
export function ScaleToFit({ width, className, children }) {
  const outer = useRef(null)
  const inner = useRef(null)
  const [fit, setFit] = useState(null) // { scale, height } while scaled

  useEffect(() => {
    if (!('ResizeObserver' in window)) return
    const ro = new ResizeObserver(() => {
      const scale = outer.current.offsetWidth / width
      setFit(scale < 1 ? { scale, height: inner.current.offsetHeight * scale } : null)
    })
    ro.observe(outer.current)
    ro.observe(inner.current)
    return () => ro.disconnect()
  }, [width])

  return (
    <div ref={outer} className={cx('w-full', className)} style={fit ? { height: fit.height } : undefined}>
      <div ref={inner} className="origin-top-left" style={fit ? { width, transform: `scale(${fit.scale})` } : undefined}>
        {children}
      </div>
    </div>
  )
}
