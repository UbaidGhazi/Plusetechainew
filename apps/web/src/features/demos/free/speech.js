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

/**
 * Listen for one phrase. Returns stop(). onText gets the words; onError gets a short reason
 * ('denied', 'no-speech' or 'failed'); onEnd always runs last, with how long it listened (ms).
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
  rec.lang = 'en-US'
  rec.interimResults = false
  rec.maxAlternatives = 1
  rec.onresult = (e) => {
    const text = e.results?.[0]?.[0]?.transcript?.trim()
    if (text) onText(text)
  }
  rec.onerror = (e) => onError?.(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'denied' : e.error === 'no-speech' ? 'no-speech' : 'failed')
  rec.onend = () => onEnd?.(Date.now() - since)
  try {
    rec.start()
  } catch {
    onError?.('failed')
    onEnd?.(0)
  }
  return () => rec.abort()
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
