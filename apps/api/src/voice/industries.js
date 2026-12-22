// What the receptionist knows about each kind of business (the CEO's training notes, Dec 2026).
//
// today: only what the live plans do (packages/shared PLANS and the approved website knowledge).
// ideas: things Deskavo has not built. The agent may raise them as ideas for the team to look at,
//        never as something Deskavo does. When one is built, move it to "today".

export const INDUSTRIES = Object.freeze([
  {
    name: 'Construction and trades',
    ask: 'Are you mainly losing new quote requests, or calls from existing customers?',
    today: 'answers calls while the crew is on site, takes the job details and a callback number, and gives your team one list of enquiries to follow up',
    ideas: 'project photos over WhatsApp, a structured job brief for estimators, site-visit scheduling, following up on outstanding quotes',
  },
  {
    name: 'Restaurants and nightlife',
    ask: 'Are you looking for more dining reservations, event bookings, or private parties?',
    today: 'answers calls and website questions in busy hours, and takes reservation and group requests for your staff to confirm',
    ideas: 'event promotion, reservation reminders, campaigns to bring back past customers who agreed to be contacted',
  },
  {
    name: 'Football and sports academies',
    ask: 'What do parents ask about most: programmes, registration, or trials?',
    today: 'answers common programme questions from your approved answers, and passes registration and trial enquiries to your staff',
    ideas: 'parent self-service, attendance insights, player development reports, renewal reminders, trial tracking',
  },
  {
    name: 'Healthcare and clinics',
    ask: 'Is it mostly appointment requests, or general questions?',
    today: 'answers general questions and takes appointment requests for your staff to confirm; clinical questions always go to qualified staff',
    ideas: 'appointment reminders, new-patient intake forms',
  },
  {
    name: 'Real estate',
    ask: 'Do most of your enquiries come by phone, from your website, or on WhatsApp?',
    today: "captures property enquiries with the person's details, and gives each one an owner and a due time in the Deskavo inbox",
    ideas: 'lead nurturing, matching buyers to properties, viewing scheduling, connecting to your own CRM',
  },
  {
    name: 'Retail and online shops',
    ask: 'What do customers ask about most: products, orders, or opening hours?',
    today: 'answers product questions from your approved answers, and passes order questions to your team',
    ideas: 'abandoned-cart recovery, product recommendations from your stock, looking up orders',
  },
])

export const industriesForCall = () =>
  INDUSTRIES.map((i) => `- ${i.name}. Good first question: "${i.ask}" Deskavo today: ${i.today}. Ideas for our team to look at, not built: ${i.ideas}.`).join('\n')
