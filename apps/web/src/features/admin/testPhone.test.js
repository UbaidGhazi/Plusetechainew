import { describe, it, expect } from 'vitest'
import { createSchedule } from './testPhone.js'

describe('the browser test phone plays the agent’s voice without breaks', () => {
  const PIECE = 0.08
  const steady = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i * PIECE)
  /** Plays pieces that arrive at these times; gives the silences heard inside the speech, in seconds. */
  function gaps(arrivals) {
    const schedule = createSchedule()
    let end = null
    const heard = []
    for (const at of arrivals) {
      const start = schedule.add(at, PIECE)
      expect(start).toBeGreaterThanOrEqual(at)
      if (end !== null && start > end + 1e-9) heard.push(start - end)
      end = start + PIECE
    }
    return heard
  }

  it('hides a slow moment of the internet', () => {
    const arrivals = steady(40).map((t, i) => (i >= 10 && i < 14 ? 10 * PIECE + 0.3 : t)) // four pieces up to 300 ms late
    expect(gaps(arrivals)).toEqual([])
  })

  it('waits longer after the sound ran out once, so the same delay is not heard again', () => {
    const late = 0.5
    const arrivals = [...steady(10), ...steady(10, 10 * PIECE + late), ...steady(10, 20 * PIECE + late * 2)]
    expect(gaps(arrivals)).toHaveLength(1)
  })

  it('starts over when the caller talks over the agent, and knows when all has played', () => {
    const schedule = createSchedule()
    schedule.add(0, 2)
    expect(schedule.left(1)).toBeCloseTo(1.4)
    schedule.clear()
    expect(schedule.left(1)).toBe(0)
    expect(schedule.add(1, 1)).toBeCloseTo(1.4)
  })
})
