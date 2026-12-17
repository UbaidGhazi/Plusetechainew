// WhatsApp gateway: signed events and the simulated WhatsApp (plan Section 12). The agent, the
// limits and the leads live in the API (apps/api/src/routes/whatsapp.js). Baileys itself is loaded
// only by scripts/start.js, so importing this package never opens a WhatsApp connection.
export { SIGNATURE_HEADER, ATTEMPT_HEADER, SIGNATURE_TOLERANCE_SECONDS, signEvent, verifySignature } from './src/signing.js'
export { createGateway, digitsOf, turnId, MAX_DELIVERY_ATTEMPTS } from './src/gateway.js'
export { createWhatsAppSimulator } from './src/simulator.js'
