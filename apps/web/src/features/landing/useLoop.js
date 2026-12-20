import { useEffect, useState } from 'react'

const REDUCE = '(prefers-reduced-motion: reduce)'
const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.(REDUCE).matches

/**
 * A step counter (0..steps) that runs only while `ref` is on screen, looping after a short hold
 * on the last step. It stays at 0 where IntersectionObserver is missing (old browsers, tests).
 * With Reduce Motion on it does not play: it shows the finished picture (the last step) and
 * follows the setting if it changes while the page is open.
 */
export function useLoop(ref, steps, ms) {
  const [step, setStep] = useState(0)
  const [visible, setVisible] = useState(false)
  const [still, setStill] = useState(reduced)

  useEffect(() => {
    const mq = window.matchMedia?.(REDUCE)
    if (!mq) return
    const on = () => setStill(mq.matches)
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])

  useEffect(() => {
    if (!('IntersectionObserver' in window)) return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.1 })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [ref])

  useEffect(() => {
    if (!visible || still) return
    const id = setInterval(() => setStep((s) => (s + 1) % (steps + 2)), ms) // +2: hold the last frame
    return () => clearInterval(id)
  }, [visible, still, steps, ms])

  return { step: still ? steps : Math.min(step, steps), visible }
}
