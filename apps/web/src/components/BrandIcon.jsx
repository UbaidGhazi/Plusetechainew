import WhatsAppLogo from '~icons/logos/whatsapp-icon?raw'
import InstagramLogo from '~icons/logos/instagram-icon?raw'
import MessengerLogo from '~icons/logos/messenger?raw'
import FacebookLogo from '~icons/logos/facebook?raw'
import GmailLogo from '~icons/logos/google-gmail?raw'
import GoogleCalendarLogo from '~icons/logos/google-calendar?raw'
import GoogleLogo from '~icons/logos/google-icon?raw'
import Phone from '~icons/lucide/phone'
import PhoneIncoming from '~icons/lucide/phone-incoming'
import MessageSquare from '~icons/lucide/message-square'
import MessageCircle from '~icons/lucide/message-circle'
import Mail from '~icons/lucide/mail'
import Globe from '~icons/lucide/globe'
import Bell from '~icons/lucide/bell'
import Settings from '~icons/lucide/settings'
import Calendar from '~icons/lucide/calendar'
import Inbox from '~icons/lucide/inbox'
import Star from '~icons/lucide/star'
import Bot from '~icons/lucide/bot'
import Sparkles from '~icons/lucide/sparkles'
import PenLine from '~icons/lucide/pen-line'
import { cx } from '../lib/cx.js'

// One place for the site's icons (landing premium pass, 20 Dec 2026), built into the bundle from
// Iconify: brand logos are the official marks in their own colours and proportions (never recoloured
// or redrawn); interface icons are Lucide, one stroke weight throughout. Decorative by default
// (aria-hidden); pass a label when the icon alone carries meaning.

// Logos are drawn as pictures, not inline SVG: their gradients have fixed ids, so inline copies share
// the first one on the page, and lose their colour when that first copy is hidden (as on phones).
const asPicture = (svg) => `data:image/svg+xml,${encodeURIComponent(svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '))}`

const BRANDS = {
  whatsapp: { src: asPicture(WhatsAppLogo), name: 'WhatsApp' },
  instagram: { src: asPicture(InstagramLogo), name: 'Instagram' },
  messenger: { src: asPicture(MessengerLogo), name: 'Messenger' },
  facebook: { src: asPicture(FacebookLogo), name: 'Facebook' },
  gmail: { src: asPicture(GmailLogo), name: 'Gmail' },
  'google-calendar': { src: asPicture(GoogleCalendarLogo), name: 'Google Calendar' },
  google: { src: asPicture(GoogleLogo), name: 'Google' },
}

const UI = {
  phone: Phone,
  call: PhoneIncoming,
  sms: MessageSquare,
  chat: MessageCircle,
  mail: Mail,
  website: Globe,
  bell: Bell,
  settings: Settings,
  calendar: Calendar,
  inbox: Inbox,
  review: Star,
  bot: Bot,
  sparkles: Sparkles,
  pen: PenLine,
}

// Each Deskavo assistant's icon: the WhatsApp one carries WhatsApp's own logo; the rest are
// interface icons for what they handle.
const AGENT_ICONS = {
  whatsapp_lead_desk_care: { brand: 'whatsapp' },
  ai_receptionist: { ui: 'phone' },
  website_lead_desk: { ui: 'chat' },
  phone_web_lead_desk: { ui: 'inbox' },
  booking_assist: { ui: 'calendar' },
  reply_studio: { ui: 'pen' },
  review_reply_desk: { ui: 'review' },
  content_studio: { ui: 'sparkles' },
}

/** A Deskavo assistant's icon by plan code, e.g. <AgentIcon code="ai_receptionist" />. */
export function AgentIcon({ code, className = 'size-4' }) {
  const icon = AGENT_ICONS[code]
  if (!icon) return null
  return icon.brand ? <BrandIcon name={icon.brand} className={className} /> : <UiIcon name={icon.ui} className={className} />
}

/** A brand's official logo, e.g. <BrandIcon name="whatsapp" className="size-4" />. */
export function BrandIcon({ name, label, className = 'size-4' }) {
  const brand = BRANDS[name]
  if (!brand) return null
  return <img src={brand.src} alt={label === true ? brand.name : label || ''} className={cx('shrink-0 object-contain', className)} {...(!label && { 'aria-hidden': 'true' })} />
}

/** An interface icon (Lucide, 1.75 stroke), coloured by the text colour around it. */
export function UiIcon({ name, label, className = 'size-4' }) {
  const Icon = UI[name]
  if (!Icon) return null
  return <Icon className={cx('shrink-0', className)} strokeWidth={1.75} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' })} />
}
