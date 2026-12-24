// Business GrowthOS (/growthos, 24 Dec 2026), from the two design previews of 21 Dec 2026. Where they
// differ, the later one (package design) is followed: support and AI Receptionist are included in
// Managed Growth. Shown as Coming soon everywhere, so it offers a demo, never a start. Prices are in ../plans.js (GROWTH_OFFERS).
// The website chat and phone agents do not know this service yet: siteKnowledge.js does not read this.

export const GROWTH = {
  name: 'Business GrowthOS',
  tag: 'Business GrowthOS',
  title: 'From first click to booked job.',
  sub: 'Run one focused campaign, follow up on inquiries, and see which ones turn into bookings. We set up the workflow and run it with you for 30 days.',
  cta: 'Request a walkthrough',
  ctaNote: 'No mandatory monthly plan',
  focus: [
    { title: 'One offer', text: 'Pick a service to promote.' },
    { title: 'One channel', text: 'Know where each lead came from.' },
    { title: 'One scorecard', text: 'Follow quotes and bookings every week.' },
  ],
  pricing: {
    title: 'Start with a pilot.',
    text: 'Manage it yourself after the handover, or keep us on.',
    note: 'Prices in Canadian dollars, before tax. Multi-location and custom integrations are quoted individually.',
  },
  fits: {
    title: 'How it fits your business',
    items: [
      { title: 'Trades and construction', text: 'Promote one service in a defined area. Capture job type and timing, assign a callback to an estimator, and track quotes and bookings.' },
      { title: 'Restaurants and venues', text: 'Promote one event or group dining offer. Capture date and group size, then route the inquiry to staff to confirm availability.' },
      { title: 'Academies', text: 'Promote one program. Answer approved FAQs, link to your existing registration and route unanswered questions to staff.' },
    ],
  },
  control: {
    title: 'Your team stays in control',
    text: 'Your team approves offers, pricing and commitments. Website chat, WhatsApp and voice can be scoped separately, subject to availability and testing.',
  },
  close: 'Which service do you want to grow?',
  banner: { title: 'Need more inquiries, not just better answers?', text: 'We run one focused campaign with you for 30 days and show which inquiries become bookings.', cta: 'See Business GrowthOS' },
}

/** Words for each offer in GROWTH_OFFERS. */
export const GROWTH_CARDS = {
  growth_pilot: {
    billing: 'One-time',
    unit: 'one-time',
    under: 'No mandatory GrowthOS subscription',
    pitch: 'Launch one focused campaign and see which inquiries turn into quotes and bookings.',
    cta: 'Request a demo',
    points: ['One location, offer and marketing channel', 'One quote or booking page', 'Lead handoff into one CRM', '30 days of management and a weekly scorecard', 'Handover with no automatic renewal'],
    note: 'Ad spend, third-party licences and usage charges are separate. The 30 days start at campaign launch.',
  },
  growth_managed: {
    billing: 'Monthly',
    unit: 'per month',
    under: 'Starts only if you opt in',
    pitch: 'Keep us on to run and improve your campaign after the pilot.',
    cta: 'Request a demo',
    points: ['Ongoing management for one campaign', 'One improvement test each week', 'Reporting on inquiries, quotes and bookings', 'Routine technical support included'],
    extra: { title: 'AI Receptionist included', text: '200 inbound AI minutes a month for one business and one number. No separate receptionist setup or monthly fee.' },
    note: 'Ad spend and third-party licences are separate. Extra voice usage may cost more. The receptionist starts after phone setup and testing.',
  },
}
