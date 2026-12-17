// Which /app screens a subscriber sees: decided by the business's plan and the person's role.
// The web app uses this to build the sidebar and guard routes; the API uses the same function
// to refuse requests. Hiding a link is never the access check.
import { planByCode } from './plans.js'

/** Business dashboard screens, in sidebar order. */
export const APP_SCREENS = Object.freeze([
  'overview', 'leads', 'calls', 'chat_widget', 'whatsapp', 'businesses', 'agents', 'usage', 'billing', 'team', 'settings',
])
export const APP_SCREEN_LABELS = Object.freeze({
  overview: 'Overview',
  leads: 'Leads',
  calls: 'Calls',
  chat_widget: 'Chat widget',
  whatsapp: 'WhatsApp',
  businesses: 'Businesses',
  agents: 'Agents',
  usage: 'Usage',
  billing: 'Plan and billing',
  team: 'Team',
  settings: 'Settings',
})
/** Screens that need an agent the plan switches on. The rest come with every live plan. */
export const SCREEN_AGENTS = Object.freeze({ calls: 'voice', chat_widget: 'web_chat', whatsapp: 'whatsapp' })
/** Screens an admin may close for one business (Dashboard access). */
export const CLOSABLE_SCREENS = Object.freeze(['calls', 'chat_widget', 'agents', 'usage'])

/** Business staff: their leads and day-to-day screens only (no plan, billing, team or business changes). */
const ROLE_SCREENS = Object.freeze({
  owner: APP_SCREENS,
  business_staff: Object.freeze(['overview', 'leads', 'calls', 'agents', 'usage', 'settings']),
})

/**
 * Screens the plan opens, before role and admin changes. extraAgents: agents Deskavo switched on
 * for this business outside its plan (the WhatsApp agent test build: a WhatsApp number an admin added).
 */
export function planScreens(planCode, extraAgents = []) {
  const plan = planByCode(planCode)
  if (!plan || plan.comingSoon) return []
  const agents = [...plan.agents, ...extraAgents]
  return APP_SCREENS.filter((s) => !SCREEN_AGENTS[s] || agents.includes(SCREEN_AGENTS[s]))
}

/**
 * Screens one person sees for one business.
 * subscription: { planCode, closedScreens: [], extraAgents?: [] } or null (no live plan: nothing opens).
 */
export function screensFor(role, subscription) {
  const allowed = ROLE_SCREENS[role]
  if (!allowed || !subscription) return []
  const closed = subscription.closedScreens ?? []
  return planScreens(subscription.planCode, subscription.extraAgents ?? []).filter((s) => allowed.includes(s) && !closed.includes(s))
}

/** Agents a plan can switch on, with the short setup guide shown on the Agents screen. */
export const AGENT_LABELS = Object.freeze({
  voice: 'AI Receptionist (phone)',
  web_chat: 'Website chat',
  form: 'Inquiry form',
  saved_replies: 'WhatsApp saved replies',
})
export const AGENT_GUIDES = Object.freeze({
  voice: [
    'Check your hours and the callback inbox on the business page.',
    'Send your common questions as FAQs; Deskavo approves them before the receptionist uses them.',
    'Forward your number, or publish the number Deskavo gives you.',
    'Place a test call and check that the lead appears under Leads.',
  ],
  web_chat: [
    'Send your common questions as FAQs for approval.',
    'Paste the install code from the Chat widget screen into your website, before </body>.',
    'Open your website and send a test message.',
  ],
  form: [
    'Check the fallback destination on the business page.',
    'Send a test enquiry and check that the lead appears under Leads.',
  ],
  saved_replies: [
    'Deskavo sets up your WhatsApp Business profile, greeting, away message and saved replies with you.',
    'Your staff reply by hand and log each enquiry under Leads (source: WhatsApp).',
  ],
})
/** Agent states: on, off, fallback (at a limit or switched to fallback), manual (staff reply by hand). */
export const AGENT_STATE_LABELS = Object.freeze({ on: 'On', off: 'Off', fallback: 'Fallback', manual: 'Staff reply by hand' })

/** Screens across all of a person's businesses: a screen shows if any business has it. */
export function unionScreens(lists) {
  const seen = new Set(lists.flat())
  return APP_SCREENS.filter((s) => seen.has(s))
}
