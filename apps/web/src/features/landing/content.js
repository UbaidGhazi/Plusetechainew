// Landing page wording in one place, so Pulse can review and change it without touching layout.
// Prices and limits do NOT live here: they come from packages/shared/plans.js (one versioned file).
// Status: draft wording, pending Pulse's approval (plan Section 0).

export const BRAND = 'Pulse Tech AI'

export const HERO = {
  eyebrow: 'AI subscriptions for service businesses',
  headline: 'Answer every inquiry. Follow up on every lead.',
  offer: 'Capture website, phone and WhatsApp inquiries in one place, then let your team follow up and confirm.',
  primary: 'Request a demo',
  secondary: 'See packages',
}

export const PACKAGES_INTRO = {
  title: 'Packages',
  text: 'Monthly prices in Canadian dollars, before tax.',
}

export const LIMITS_INTRO = {
  title: 'Usage limits',
  text: 'Each package includes a monthly allowance. We let you know at 80%. Nothing is charged automatically, and unused allowance does not roll over.',
}

/** What happens when a package reaches its monthly allowance. */
export const AT_LIMIT = {
  reply_studio: 'Drafting pauses until your next monthly cycle.',
  content_studio: 'Drafting pauses until your next monthly cycle.',
  whatsapp_lead_desk_care: 'Further updates wait until your next monthly cycle.',
  review_reply_desk: 'Drafting pauses until your next monthly cycle.',
  booking_assist: 'Requests still reach your team; the assistant pauses until your next cycle.',
  website_lead_desk: 'Visitors see a contact form instead of AI replies.',
  ai_receptionist: 'Calls go to voicemail and your callback inbox.',
  phone_web_lead_desk: 'Calls go to voicemail; website visitors see a contact form.',
}

export const STEPS = [
  { title: 'Setup', text: 'We set up your channels, approved answers and routing with you.' },
  { title: 'AI assists', text: 'The assistant answers common questions and records each inquiry as a lead.' },
  { title: 'Your staff confirm', text: 'Your team follows up, books and confirms. Nothing is booked automatically.' },
]

export const FORM_COPY = {
  title: 'Request a demo',
  text: 'Tell us about your business and what you need. A member of the Pulse team will contact you.',
  consent: 'I agree that Pulse Tech AI may contact me about this request.',
  submit: 'Send request',
  sending: 'Sending…',
  successTitle: 'Thanks, we have your request',
  successText: 'A member of the Pulse team will contact you. Keep this reference if you need to follow up:',
  another: 'Send another request',
  networkError: 'We could not send your request. Your details are still here. Please try again.',
  retry: 'Try again',
}

export const FOOTER = {
  privacy:
    'We use the details you send only to reply to your request. We collect your name, contact details and request, and nothing else.',
  contact: 'To contact us, use the form above.',
}
