// The /demos page in free mode (approved 21 Dec 2026): nothing a visitor does there costs money.
// The answers, memory and bookings live in demoAgent.js, shared by the voice call and both chats.
// The voice call plays answers recorded once in each voice (scripts/record-demo-voices.js).
// The display names are Deskavo's own; the keys are the Deepgram voices the clips were made with.

export const VOICES = Object.freeze([
  { key: 'helena', name: 'Trisha', desc: 'Caring, natural' },
  { key: 'athena', name: 'Rebecca', desc: 'Calm, professional' },
  { key: 'andromeda', name: 'Sasha', desc: 'Casual, expressive' },
  { key: 'thalia', name: 'Angle', desc: 'Clear, upbeat' },
])

/** What Deskavo's own assistant is called in the website chat and on WhatsApp: the name of the voice that answers its phone. */
export const ASSISTANT_NAME = VOICES.find((v) => v.key === 'helena').name

export const FREE_DEMOS = Object.freeze({
  tag: 'Free · no sign-up',
  headline: 'Talk to Deskavo. Right here.',
  sub: 'Pick a voice and start a call, or chat with Deskavo on the website and on WhatsApp. Tell it about your business, or try booking an appointment.',
  voiceTitle: 'AI Receptionist',
  speak: (name) => `Call ${name}`,
  startCall: (name) => `Start a call with ${name}`,
  endCall: 'End call',
  inCall: 'On a call',
  listening: 'Listening…',
  speechNote: 'Just talk, like on a normal call. Works best in Chrome or Edge, where your browser turns your words into text. The answers are recorded.',
  noSpeech: 'Your browser isn’t hearing you here, so tap or type your answers. To talk instead, open this page in Chrome or Edge.',
  micBlocked: 'The microphone is blocked. Allow it in your browser to talk, or tap or type your answers.',
  tapToTalk: 'Tap to talk',
  typeAnswer: 'Type your answer',
  website: 'Website Lead Desk',
  whatsapp: 'WhatsApp Lead Desk',
  live: 'Live chat',
  card: { title: 'New appointment request', tag: 'Demo', service: 'Service', time: 'Preferred time', name: 'Name', contact: 'Contact', status: 'Status', waiting: 'Waiting for staff to confirm', filling: 'Being filled in', empty: '…', note: 'Not booked · not saved' },
  request: 'Like it? Request a demo for your business',
})
