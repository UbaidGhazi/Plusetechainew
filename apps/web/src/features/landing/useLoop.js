import { useEffect, useState } from 'react'

/**
 * A step counter (0..steps) that runs only while `ref` is on screen, looping after a short hold
 * on the last step. It stays at 0 where IntersectionObserver is missing (old browsers, tests).
 */
export function useLoop(ref, steps, ms) {
  const [step, setStep] = useState(0)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!('IntersectionObserver' in window)) return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.1 })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [ref])

  useEffect(() => {
    if (!visible) return
    const id = setInterval(() => setStep((s) => (s + 1) % (steps + 2)), ms) // +2: hold the last frame
    return () => clearInterval(id)
  }, [visible, steps, ms])

  return { step: Math.min(step, steps), visible }
}
