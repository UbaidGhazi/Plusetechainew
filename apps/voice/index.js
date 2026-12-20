// Phone receptionist: signed provider events and the simulated provider (plan Section 9).
// The call flow itself runs in the API (apps/api/src/routes/voice.js), which owns every limit.
export { SIGNATURE_HEADER, ATTEMPT_HEADER, SIGNATURE_TOLERANCE_SECONDS, signEvent, verifySignature } from './src/signing.js'
export { createVoiceSimulator, MAX_DELIVERY_ATTEMPTS } from './src/simulator.js'
export { DEEPGRAM_AGENT_URL, openDeepgramAgent, runCall, attachVoiceStream } from './src/bridge.js'
