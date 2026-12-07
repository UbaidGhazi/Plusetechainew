import { WHATSAPP } from '../demoData.js'

// State for the WhatsApp demo. This is assisted correspondence, not a chatbot: the only
// automatic messages are WhatsApp Business's own greeting / away message on first contact.
// Every other reply is picked, edited and sent by staff, and only staff can mark a booking.
// Nothing leaves the browser.

export const HOURS = {
  open: { label: 'Open hours', time: '10:00 a.m.', due: 'Today, 11:00 a.m.' },
  closed: { label: 'After hours', time: '8:30 p.m.', due: 'Tomorrow, 9:30 a.m.' },
}

const LEAD_ID = 'L-2051'
const CONTACT = 'Sample customer · +1 555 0142'

export const initialState = (hours = 'open') => ({ hours, messages: [], lead: null, labels: [], nextId: 1 })

const add = (state, from, text, note) => ({
  ...state,
  messages: [...state.messages, { id: state.nextId, from, text, note }],
  nextId: state.nextId + 1,
})

const withLabel = (labels, label) => (labels.includes(label) ? labels : [...labels, label])

export function reducer(state, action) {
  switch (action.type) {
    case 'hours':
      return { ...state, hours: action.hours }

    // The customer writes. The first message opens a lead and gets the greeting or away message.
    case 'customer': {
      const text = action.text.trim()
      if (!text) return state
      let next = add(state, 'customer', text)
      if (!state.lead) {
        const auto = state.hours === 'open' ? WHATSAPP.greeting : WHATSAPP.away
        next = add(next, 'auto', auto, state.hours === 'open' ? 'Greeting message' : 'Away message')
        return {
          ...next,
          lead: { id: LEAD_ID, channel: 'WhatsApp', contact: CONTACT, request: text, status: 'New', next: 'Reply with a saved reply', due: HOURS[state.hours].due },
          labels: withLabel(state.labels, 'New lead'),
        }
      }
      if (state.lead.status === 'Assigned') {
        return { ...next, lead: { ...state.lead, status: 'Follow-up due', next: 'Reply to the customer', due: HOURS[state.hours].due } }
      }
      return next
    }

    // Staff send a reply they picked and edited. Only possible once the customer has written.
    case 'staff': {
      const text = action.text.trim()
      if (!text || !state.lead) return state
      const next = add(state, 'staff', text)
      const booked = state.lead.status === 'Booked'
      return {
        ...next,
        lead: booked
          ? { ...state.lead, next: 'Remind the customer the day before', due: 'Friday, 10:00 a.m.' }
          : { ...state.lead, status: 'Assigned', next: 'Wait for the customer’s reply', due: 'Tomorrow, 10:00 a.m.' },
      }
    }

    case 'label': {
      if (!state.lead) return state
      const has = state.labels.includes(action.label)
      return { ...state, labels: has ? state.labels.filter((l) => l !== action.label) : [...state.labels, action.label] }
    }

    // Staff only: the agent has booked the viewing with the customer and records it.
    case 'book': {
      if (!state.lead || state.lead.status === 'Booked') return state
      const next = add(state, 'system', 'Sample Agent marked the viewing as booked.')
      return {
        ...next,
        lead: { ...state.lead, status: 'Booked', next: 'Send the confirmation reply', due: HOURS[state.hours].due },
        labels: withLabel(state.labels.filter((l) => l !== 'New lead'), 'Booked'),
      }
    }

    case 'reset':
      return initialState(state.hours)

    default:
      return state
  }
}

/** What the customer's phone shows: no staff-only notes. */
export const customerMessages = (messages) => messages.filter((m) => m.from !== 'system')
