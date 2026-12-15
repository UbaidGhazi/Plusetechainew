// Moved here from apps/web/src/features/solutions/content.js so the website and Deskavo's website agent
// (packages/shared/siteKnowledge.js) read the same wording. The website imports it through that file.
// Wording for /solutions and the three product pages. Prices, setup and allowances are never
// written here: they come from packages/shared/plans.js. Placeholders such as {faqs},
// {voiceMinutes}, {setup} and {atLimit} are filled from the plan by fill() in fill.js.

export const SOLUTIONS_PAGE = {
  title: 'Solutions',
  tag: 'Solutions',
  heading: 'Three ways to stop losing leads.',
  sub: 'Pick the channel where customers wait the longest. Each one starts small and stays in your control.',
  rule: 'Every solution answers only from wording you approve, and your team confirms every booking.',
}

export const PRODUCT_LABELS = {
  back: 'All solutions',
  requestDemo: 'Request a demo',
  tryDemo: 'Try the demo',
  does: 'What it does',
  never: 'What it never does',
  limits: 'Limits',
  included: 'Included each month',
  atLimit: 'At the limit',
  setup: 'Setup',
  how: 'How it works',
  services: 'Setup, integration and training',
  servicesSub: 'We set it up with you. You approve every word before it goes live.',
  faq: 'Questions',
  ctaTitle: 'See it with your own questions.',
  ctaText: 'Try the free demo with sample data, or ask us to set one up for your business.',
}

export const PRODUCTS = {
  'ai-receptionist': {
    lead: 'Answers your calls when your team can’t, and turns each one into a callback request.',
    does: [
      'Answers inbound calls on one business number',
      'Says it is an AI assistant at the start of every call',
      'Answers from your approved FAQs, such as hours and services',
      'Takes the caller’s name, callback number and a short reason',
      'Sends a callback summary to your inbox',
    ],
    never: [
      'Books appointments on its own',
      'Transfers calls live to your staff',
      'Quotes prices or gives advice',
      'Promises availability',
      'Guesses: questions outside your FAQs become callback requests',
    ],
    how: [
      { title: 'A customer calls', text: 'If one number serves more than one business, a short keypad menu picks the business first. Nothing is collected before that.' },
      { title: 'The AI answers', text: 'It introduces itself as an AI and answers only from that business’s approved FAQs.' },
      { title: 'It takes callback details', text: 'Name, callback number and a short reason. Anything it can’t answer becomes a callback request.' },
      { title: 'Your team calls back', text: 'The summary lands in your inbox as a lead with a status, so nothing is missed.' },
    ],
    services: [
      { title: 'Consulting', text: 'We look at the calls you miss today and write up to {faqs} approved FAQs with you.' },
      { title: 'Integration', text: 'We set up one number for your business and send callback summaries to your inbox and lead list.' },
      { title: 'Training', text: 'A short walkthrough for your team: reading summaries, calling back and updating each request.' },
    ],
    faqs: [
      { q: 'Do callers know they are talking to an AI?', a: 'Yes. It says so at the start of every call.' },
      { q: 'Can it book appointments?', a: 'No. It takes a callback request, and your team confirms any booking.' },
      { q: 'What if a caller asks something that isn’t in the FAQs?', a: 'It doesn’t guess. It takes their details as a callback request for your team.' },
      { q: 'What happens when the monthly minutes run out?', a: '{atLimit}' },
      { q: 'Can we change the answers later?', a: 'Yes. It answers only from FAQs you approve, up to {faqs} on this plan.' },
    ],
  },
  'website-lead-desk': {
    lead: 'A chat on your website that answers from your approved FAQs and captures customer inquiries.',
    does: [
      'Answers visitor questions from your approved FAQs',
      'Labels every reply as AI',
      'Captures the visitor’s name, contact details and request as a lead',
      'Gives each lead a status, a next action and a due time',
      'Shows a contact form when it can’t help',
    ],
    never: [
      'Answers from outside your approved FAQs',
      'Quotes prices or promises availability',
      'Books appointments on its own',
      'Keeps chatting after 10 AI replies in one session: the contact form takes over',
    ],
    how: [
      { title: 'A visitor opens the chat', text: 'The chat sits on your website and is labelled as AI from the first message.' },
      { title: 'It answers from your FAQs', text: 'Only approved answers. Price, availability and unknown questions are handed to your team.' },
      { title: 'It captures the lead', text: 'The visitor leaves their details, or uses the contact form if the chat is unavailable.' },
      { title: 'Your team follows up', text: 'The lead appears in your tracker with a status, a next action and a due time.' },
    ],
    services: [
      { title: 'Consulting', text: 'We pick your most-asked questions and write up to {faqs} approved answers with you.' },
      { title: 'Integration', text: 'We add the chat to one website and test it on phones and computers.' },
      { title: 'Training', text: 'A short walkthrough for your team: working the lead list, owners and due times.' },
    ],
    faqs: [
      { q: 'What does the chat answer?', a: 'Only your approved FAQs, up to {faqs} on this plan.' },
      { q: 'What happens with price or availability questions?', a: 'The chat hands them to your team and asks for the visitor’s contact details.' },
      { q: 'What if the chat is unavailable?', a: 'Visitors see a contact form, so the lead still reaches you.' },
      { q: 'What happens after {chatSessions} chats in a month?', a: '{atLimit}' },
      { q: 'Is it clear the replies are from an AI?', a: 'Yes. Every reply carries an AI label.' },
    ],
  },
  'whatsapp-lead-desk': {
    lead: 'Your WhatsApp Business app, set up so your staff reply faster and no lead goes untracked.',
    does: [
      'Greeting and away messages for your opening hours',
      '8 saved replies for your most common requests',
      'Chat labels that show each lead’s stage',
      'A lead tracker with a next action and a due date',
      'A click-to-chat link and QR code for your website or print',
    ],
    never: [
      'Replies on its own: this is not a WhatsApp chatbot',
      'Reads or stores your WhatsApp messages',
      'Books anything: only your staff do',
      'Promises prices, availability or advice in saved replies',
    ],
    how: [
      { title: 'We agree the wording', text: 'Your greeting, away message and 8 saved replies, approved by you before anything changes.' },
      { title: 'We set up your phone, with you', text: 'Profile, hours, labels and messages on your own WhatsApp Business app.' },
      { title: 'Customers reach you', text: 'Through your click-to-chat link or QR code, and get the right greeting for the time of day.' },
      { title: 'Your staff reply and follow up', text: 'They pick a saved reply, edit it, send it themselves and log the lead in the tracker.' },
    ],
    services: [
      { title: 'Consulting', text: 'We write your greeting, away message and 8 saved replies with you, for your approval.' },
      { title: 'Integration', text: 'We set up your profile, hours, labels and messages on your phone, with you present. You keep your codes and passwords.' },
      { title: 'Training', text: 'A 30-minute walkthrough for your staff, then one round of changes.' },
    ],
    faqs: [
      { q: 'Is this a chatbot?', a: 'No. Your staff read and answer every chat. Saved replies only make that faster.' },
      { q: 'Do you need access to our WhatsApp account?', a: 'No. You own the account and the phone. We set it up with you present and never ask for your codes.' },
      { q: 'How much is setup?', a: 'Setup: {setup}. The monthly plan covers {savedReplyUpdates} saved-reply updates and {greetingRefreshes} greeting or away refresh a month.' },
      { q: 'What happens when the monthly updates are used?', a: '{atLimit}' },
      { q: 'Is anything sent through the WhatsApp API?', a: 'No. There is no API connection. Everything runs in your own WhatsApp Business app.' },
    ],
  },
}
