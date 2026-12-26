import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { VoiceDemo } from './free/VoiceDemo.jsx'

// The recorded demo call (/demos): spoken like a phone call, nothing to tap. The browser's ear and speaker are stand-ins.

let played // the lines played so far, in order
let ears // the recognitions started so far

class FakeAudio {
  constructor(src) {
    this.src = src // a clip fetched ahead of time never plays
  }
  play() {
    const line = this.src.split('/').at(-1).replace('.mp3', '')
    played.push(line)
    setTimeout(() => this.onended?.(), 1000)
    return Promise.resolve()
  }
  pause() {
    this.onended = null
  }
}
class FakeRecognition {
  start() {
    ears.push(this)
  }
  abort() {
    this.onend = null
  }
}
const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms))
const say = (text) =>
  act(async () => {
    const ear = ears.at(-1)
    ear.onresult({ results: [[{ transcript: text }]] })
    ear.onend?.()
  })
const hearNothing = () => act(async () => ears.at(-1).onend?.())
const choices = () => screen.queryAllByRole('button').filter((b) => /What can you do|How much|Book an|Talk to a person|Prices/.test(b.textContent))

beforeEach(() => {
  vi.useFakeTimers()
  played = []
  ears = []
  vi.stubGlobal('Audio', FakeAudio)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function startCall() {
  render(<VoiceDemo />)
  fireEvent.click(screen.getByRole('button', { name: /^Start a call/ }))
  await wait(1100)
}

describe('the recorded demo call', () => {
  it('talks back like a person, and never shows anything to tap', async () => {
    vi.stubGlobal('SpeechRecognition', FakeRecognition)
    await startCall()
    for (const line of ['how are you', 'I am good thanks', 'I run a dental clinic']) {
      await say(line)
      await wait(1100)
      expect(choices()).toEqual([])
    }
    expect(played).toEqual(['greeting', 'hello', 'fine', 'biz-clinic'])
    expect(ears).toHaveLength(4) // and it is listening again
  })

  it('asks a quiet visitor if they are still there, and later ends the call', async () => {
    vi.stubGlobal('SpeechRecognition', FakeRecognition)
    await startCall()
    for (let i = 0; i < 5; i++) {
      await wait(8000)
      await hearNothing()
      await wait(1100)
    }
    expect(played).toEqual(['greeting', 'still-there', 'still-bye'])
    expect(choices()).toEqual([])
    expect(screen.getByRole('button', { name: /^Start a call/ })).toBeInTheDocument()
  })

  it('gives answers to tap only where the browser cannot listen', async () => {
    vi.stubGlobal('SpeechRecognition', FakeRecognition)
    await startCall()
    for (let i = 0; i < 3; i++) await hearNothing() // it stops at once, each time
    expect(choices().length).toBeGreaterThan(0)
    expect(screen.getByRole('status')).toHaveTextContent('can’t listen here')
  })
})
