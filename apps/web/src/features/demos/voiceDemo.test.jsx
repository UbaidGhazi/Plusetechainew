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
  stop() {
    this.stopped = true
    this.onend?.()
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
    expect(screen.getByRole('status')).toHaveTextContent('isn’t hearing you here')
  })

  // How phone browsers really behave.
  const hears = (...results) => act(async () => ears.at(-1).onresult({ results: results.map(([transcript, isFinal, confidence]) => Object.assign([{ transcript, confidence }], { isFinal })) }))

  it('answers on an iPhone, where a phrase is never marked as final', async () => {
    vi.stubGlobal('SpeechRecognition', FakeRecognition)
    await startCall()
    await hears(['I run', false, 0])
    await wait(600)
    await hears(['I run a dental clinic', false, 0])
    await wait(1300)
    expect(ears[0].stopped).toBe(true) // the microphone is closed before the answer plays
    expect(played).toEqual(['greeting', 'biz-clinic'])
  })

  it('answers once on Android, where every piece is marked as final and repeated', async () => {
    vi.stubGlobal('SpeechRecognition', FakeRecognition)
    await startCall()
    await hears(['I run', true, 0])
    await hears(['I run', true, 0], ['I run a dental clinic', true, 0])
    await wait(1300)
    expect(played).toEqual(['greeting', 'biz-clinic'])
  })

  it('goes on by tapping, typing or "Tap to talk" when the browser goes silent or the microphone is blocked', async () => {
    vi.stubGlobal('SpeechRecognition', FakeRecognition)
    await startCall()
    await wait(12_100) // no result, no error, no end
    expect(choices().length).toBeGreaterThan(0)
    fireEvent.change(screen.getByLabelText('Type your answer'), { target: { value: 'I run a dental clinic' } })
    fireEvent.submit(screen.getByLabelText('Type your answer').closest('form'))
    await wait(1100)
    expect(played.at(-1)).toBe('biz-clinic')
    expect(ears).toHaveLength(1) // it does not try the microphone by itself again
    fireEvent.click(screen.getByRole('button', { name: 'Tap to talk' }))
    await act(async () => {
      ears.at(-1).onerror({ error: 'not-allowed' })
      ears.at(-1).onend()
    })
    expect(screen.getByRole('status')).toHaveTextContent('microphone is blocked')
    expect(screen.getByRole('button', { name: /^End call$/ })).toBeInTheDocument() // still on the call
  })

  it('shows the words when the phone will not play a clip', async () => {
    vi.stubGlobal('SpeechRecognition', FakeRecognition)
    vi.stubGlobal('Audio', class extends FakeAudio { play() { return Promise.reject(new Error('NotAllowedError')) } })
    await startCall()
    expect(screen.getByText(/Thank you for calling Deskavo/)).not.toHaveClass('sr-only')
  })
})
