// The browser's own speech features, when it has them. Nothing here sends anything to Deskavo.
//   Read aloud: speechSynthesis (on the device in most browsers).
//   Listen: SpeechRecognition; some browsers (Chrome) send the audio to their own provider to turn
//   it into text, so the page says so next to the microphone. Typing always works.

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function'

const Recognition = () => (typeof window === 'undefined' ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null)
export const canListen = () => Boolean(Recognition())

/** Read one line aloud. onDone runs when it finishes or fails (or right away without speech). */
export function speak(text, onDone) {
  if (!canSpeak()) {
    onDone?.()
    return
  }
  const u = new window.SpeechSynthesisUtterance(text)
  u.lang = 'en-US'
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
 * ('denied', 'no-speech' or 'failed'); onEnd always runs last.
 */
export function listenOnce({ onText, onError, onEnd }) {
  const R = Recognition()
  if (!R) {
    onError?.('failed')
    onEnd?.()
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
  rec.onend = () => onEnd?.()
  try {
    rec.start()
  } catch {
    onError?.('failed')
    onEnd?.()
  }
  return () => rec.abort()
}
