// The browser's own speech features, when it has them. Nothing here sends anything to Deskavo.
//   Read aloud: speechSynthesis (on the device in most browsers).
//   Listen: SpeechRecognition; some browsers (Chrome) send the audio to their own provider to turn
//   it into text, so the page says so next to the microphone. Typing always works.

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function'

const Recognition = () => (typeof window === 'undefined' ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null)
export const canListen = () => Boolean(Recognition())

/** Read one line aloud. onDone runs when it finishes or fails (or right away without speech). */
export function speak(text, onDone, lang = 'en-US') {
  if (!canSpeak()) {
    onDone?.()
    return
  }
  const u = new window.SpeechSynthesisUtterance(text)
  u.lang = lang
  u.rate = 1.05
  if (onDone) {
    u.onend = onDone
    u.onerror = onDone
  }
  window.speechSynthesis.speak(u)
}

export function stopSpeaking() {
  if (canSpeak()) window.speechSynthesis.cancel()
}

const SETTLED_MS = 1200 // no new words for this long: the phrase is over
const RELEASE_MS = 500 // how long the microphone gets to close before the answer plays
const STUCK_MS = 12_000 // nothing at all from the browser: it is not listening

/** The words so far. Android repeats the phrase in each result ("I run", "I run a salon"), others split it. */
const wordsIn = (results) =>
  Array.from(results ?? []).reduce((all, r) => {
    const text = r?.[0]?.transcript?.trim() ?? ''
    return text.toLowerCase().startsWith(all.toLowerCase()) ? text : `${all} ${text}`.trim()
  }, '')

/**
 * Listen for one phrase. Returns stop(). onText gets the words, once; onError gets a short reason
 * ('denied', 'no-speech' or 'failed'); onEnd always runs last, with how long it listened (ms)
 * and whether the browser had gone silent on us.
 *
 * Phone browsers often never mark a phrase as final (iPhone), mark every piece of it as final (Android,
 * with confidence 0), or send no end at all. So the phrase is over when the words stop changing, and the
 * microphone is closed before the answer plays: an iPhone plays nothing, or very softly, while it is open.
 */
export function listenOnce({ onText, onError, onEnd }) {
  const R = Recognition()
  const since = Date.now()
  if (!R) {
    onError?.('failed')
    onEnd?.(0)
    return () => {}
  }
  const rec = new R()
  let words = ''
  let over = false
  let timer
  const after = (ms, work) => {
    clearTimeout(timer)
    timer = setTimeout(work, ms)
  }
  const finish = (stuck = false) => {
    if (over) return
    over = true
    clearTimeout(timer)
    if (words) onText(words)
    onEnd?.(Date.now() - since, stuck)
  }
  const close = () => {
    after(RELEASE_MS, () => finish())
    try {
      rec.stop()
    } catch {
      finish()
    }
  }
  rec.lang = 'en-US'
  rec.interimResults = true
  rec.maxAlternatives = 1
  rec.onresult = (e) => {
    if (over) return
    words = wordsIn(e.results) || words
    const last = e.results?.[e.results.length - 1]
    if (words && last?.isFinal && last[0].confidence > 0) close()
    else if (words) after(SETTLED_MS, close)
  }
  rec.onerror = (e) => {
    if (over) return
    onError?.(e.error === 'not-allowed' ? 'denied' : e.error === 'no-speech' ? 'no-speech' : 'failed')
  }
  rec.onend = () => finish()
  timer = setTimeout(() => {
    rec.abort()
    finish(true)
  }, STUCK_MS)
  try {
    rec.start()
  } catch {
    onError?.('failed')
    finish()
  }
  return () => {
    over = true
    clearTimeout(timer)
    rec.abort()
  }
}

/** Whether this browser can record the microphone (the server then turns it into text). */
export const canRecord = () => typeof window !== 'undefined' && typeof window.MediaRecorder === 'function' && Boolean(navigator.mediaDevices?.getUserMedia)

/**
 * Records until the returned stop() is called, or maxMs. onAudio gets the recording; onError a short
 * reason ('denied' or 'failed'). stop(true) throws the recording away.
 */
export function record({ onAudio, onError, maxMs = 60_000 }) {
  let recorder = null
  let dropped = false
  let stopped = false
  let timer
  navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
    const release = () => stream.getTracks().forEach((t) => t.stop())
    if (stopped) {
      release()
      return
    }
    try {
      recorder = new window.MediaRecorder(stream)
      const parts = []
      recorder.ondataavailable = (e) => e.data.size && parts.push(e.data)
      recorder.onstop = () => {
        clearTimeout(timer)
        release()
        if (!dropped) onAudio(new Blob(parts, { type: recorder.mimeType || 'audio/webm' }))
      }
      recorder.start()
      timer = setTimeout(() => recorder.state !== 'inactive' && recorder.stop(), maxMs)
    } catch {
      release()
      onError('failed')
    }
  }, (err) => !stopped && onError(err?.name === 'NotAllowedError' ? 'denied' : 'failed'))
  return (drop = false) => {
    dropped = drop
    stopped = true
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    else if (!drop && !recorder) onError('no-speech')
  }
}
