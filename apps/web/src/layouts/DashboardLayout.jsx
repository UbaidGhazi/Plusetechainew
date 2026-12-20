import { Suspense, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import * as Dialog from '@radix-ui/react-dialog'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { APP_SCREEN_LABELS } from '@pulse/shared'
import { homeFor, useAuth, useSignOut } from '../lib/auth.jsx'
import { APP_SCREEN_PATHS } from '../lib/screens.js'
import { cx } from '../lib/cx.js'
import { buttonClasses } from '../components/ui/buttonStyles.js'
import { PageLoading } from '../components/ui/PageLoading.jsx'
import { BrandLogo, BRAND_NAME } from '../components/BrandLogo.jsx'

// Signed-in shell shared by the three dashboards (spec 8): top bar (business name, search, account
// menu), sidebar that becomes a drawer below 768 px, and an app footer. The sidebar comes from the
// role, and in /app from the screens the plan opens (me.screens). The API checks all of it again.

// Each section has its own pastel (index.css accent-*), matching its page header.
const ICONS = {
  overview: 'M3.5 3.5h5.5v5.5H3.5zM11 3.5h5.5v5.5H11zM3.5 11h5.5v5.5H3.5zM11 11h5.5v5.5H11z',
  leads: 'M3 5.5h14M3 10h14M3 14.5h9',
  calls: 'M5 3.5h3l1.5 4-2 1.5a9 9 0 0 0 3.5 3.5l1.5-2 4 1.5v3a1.5 1.5 0 0 1-1.5 1.5A13 13 0 0 1 3.5 5 1.5 1.5 0 0 1 5 3.5z',
  chat_widget: 'M3.5 4.5h13v9h-7l-4 3v-3h-2z',
  businesses: 'M3.5 16.5V6l6.5-3 6.5 3v10.5M7.5 16.5v-4h5v4',
  agents: 'M10 3v2.5M5.5 7.5h9v7h-9zM8 11h.01M12 11h.01M3.5 10.5v2M16.5 10.5v2',
  usage: 'M4 16V10M8.5 16V5M13 16v-4M17 16V8',
  billing: 'M3 5.5h14v9H3zM3 8.5h14M6 12h3',
  team: 'M7 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM2.5 16a4.5 4.5 0 0 1 9 0M13 9a2 2 0 1 0 0-4M14.5 16h3a3.5 3.5 0 0 0-3.5-4',
  settings: 'M10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4',
  tenants: 'M3.5 16.5V6l6.5-3 6.5 3v10.5M7.5 16.5v-4h5v4',
  activity: 'M2.5 10h3.5l2-5 4 10 2-5h3.5',
  approvals: 'M4 3.5h12v13H4zM7 10l2 2 4-4',
  plans: 'M3.5 4.5h6l7 7-5 5-7-7zM7 8h.01',
  users: 'M10 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 16.5a6 6 0 0 1 12 0',
  agent: 'M3.5 4.5h13v9h-7l-4 3v-3h-2zM7 9h.01M10 9h.01M13 9h.01',
  voice: 'M6 3.5l2.5 3-1.5 2a8 8 0 0 0 4.5 4.5l2-1.5 3 2.5-1.5 2.5C9 16 4 11 3.5 5z',
  whatsapp: 'M10 3a7 7 0 0 0-6 10.6L3 17l3.5-1A7 7 0 1 0 10 3zM7.5 7.5c0 3 2 5 5 5',
}
const ACCENTS = ['accent-blue', 'accent-cyan', 'accent-lilac', 'accent-peach']
const link = (to, label, icon, i, extra = {}) => ({ to, label, icon: ICONS[icon], accent: ACCENTS[i % ACCENTS.length], ...extra })

const ADMIN_LINKS = [
  link('/admin', 'Overview', 'overview', 0, { end: true }),
  link('/admin/tenants', 'Businesses', 'tenants', 1),
  link('/admin/approvals', 'Approvals', 'approvals', 2),
  link('/admin/plans', 'Plans', 'plans', 3),
  link('/admin/usage', 'Usage', 'usage', 0),
  link('/admin/users', 'Users', 'users', 1),
  link('/admin/leads', 'Leads', 'leads', 2),
  link('/admin/activity', 'Activity', 'activity', 3),
  link('/admin/agents', 'Agents', 'agents', 3),
  link('/admin/agent', 'Website agent', 'agent', 0),
  link('/admin/whatsapp', 'WhatsApp', 'whatsapp', 1),
  link('/admin/voice', 'Voice agent', 'voice', 2),
]
const LEAD_LINKS = [link('/leads', 'Leads', 'leads', 0)]

/** The sidebar for one person: a title and the links their role (and in /app, their plan) opens. */
function navFor(me) {
  const role = me?.user.role
  if (role === 'admin') return { title: 'Admin panel', links: ADMIN_LINKS, leads: '/admin/leads' }
  if (role === 'lead_staff') return { title: 'Lead panel', links: LEAD_LINKS, leads: '/leads' }
  // An account still setting up has no screens yet: only its setup page (step 6).
  if (me?.tenant?.status === 'onboarding' && role === 'owner') return { title: 'Dashboard', links: [link('/app/setup', 'Set up', 'settings', 0)], leads: null }
  const screens = me?.screens ?? []
  return {
    title: 'Dashboard',
    links: screens.map((s, i) => link(APP_SCREEN_PATHS[s], APP_SCREEN_LABELS[s], s, i, { end: s === 'overview' })),
    leads: screens.includes('leads') ? APP_SCREEN_PATHS.leads : null,
  }
}
const ITEM_H = 44 // px; keeps the sliding highlight in step with the links

const ENV_LABEL = import.meta.env.VITE_APP_ENV === 'staging' ? 'Staging' : import.meta.env.DEV ? 'Development' : null
const SUPPORT_EMAIL = import.meta.env.VITE_SUPPORT_EMAIL

/** Business name for the top bar: the staff member's business, their company if several, or Deskavo admin. */
function workspaceName(me) {
  if (!me) return ''
  if (me.user.role === 'admin') return 'Deskavo admin'
  if (me.user.role === 'lead_staff') return 'Deskavo lead panel'
  return me.businesses.length === 1 ? me.businesses[0].name : (me.tenant?.name ?? 'Your businesses')
}

const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('')

function NavLinks({ links, onNavigate }) {
  const { pathname } = useLocation()
  const active = links.findIndex((l) => pathname === l.to || (!l.end && pathname.startsWith(`${l.to}/`)))
  return (
    <div className="relative">
      {active >= 0 && (
        <span
          aria-hidden="true"
          className={cx('nav-active absolute inset-x-0 top-0 rounded-[10px] transition-[translate,background-color] duration-300 ease-[var(--ease-standard)]', links[active].accent)}
          style={{ height: ITEM_H, translate: `0 ${active * ITEM_H}px` }}
        />
      )}
      <ul className="relative">
        {links.map((l) => (
          <li key={l.to} className={cx('relative', l.accent)}>
            <NavLink
              to={l.to}
              end={l.end}
              onClick={onNavigate}
              style={{ height: ITEM_H }}
              className={({ isActive }) =>
                cx(
                  'a-colors flex items-center gap-3 rounded-[10px] px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue',
                  isActive ? 'text-text-strong' : 'text-text-2 hover:bg-page/70 hover:text-text',
                )
              }
            >
              <span aria-hidden="true" className="grid size-7 place-items-center rounded-[8px] bg-page shadow-[0_1px_2px_rgb(16_17_18/0.08)]">
                <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="var(--accent)" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d={l.icon} />
                </svg>
              </span>
              {l.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The sidebar: one group per dashboard. */
function NavGroups({ me, onNavigate }) {
  const { title, links } = navFor(me)
  return (
    <div>
      <p className="mb-2 px-3 text-[11px] font-semibold tracking-wide text-muted uppercase">{title}</p>
      <NavLinks links={links} onNavigate={onNavigate} />
    </div>
  )
}

function BackToSite() {
  return (
    <a href="/subscriptions" className="a-colors flex min-h-11 items-center gap-2 rounded-[10px] px-3 text-sm text-text-2 hover:bg-page/70 hover:text-text focus-visible:outline-2 focus-visible:outline-blue">
      <span aria-hidden="true">←</span> Back to website
    </a>
  )
}

/** Lead search; goes to this person's lead list. */
function SearchForm({ id, to, onSearch }) {
  const navigate = useNavigate()
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault()
        const q = new FormData(e.currentTarget).get('q').toString().trim()
        navigate(q ? `${to}?q=${encodeURIComponent(q)}` : to)
        onSearch?.()
      }}
    >
      <label htmlFor={id} className="sr-only">
        Search leads
      </label>
      <input
        id={id}
        name="q"
        type="search"
        placeholder="Search leads"
        autoComplete="off"
        className="a-colors h-10 w-full rounded-control border border-input-line bg-page px-3 text-sm text-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue"
      />
    </form>
  )
}

function AccountMenu({ me }) {
  const signOut = useSignOut()
  return (
    <Menu.Root>
      <Menu.Trigger
        className="a-colors flex min-h-11 items-center gap-2 rounded-control px-2 text-sm font-medium text-text hover:bg-soft-2 focus-visible:outline-2 focus-visible:outline-blue"
      >
        <span aria-hidden="true" className="price-glass grid size-8 place-items-center rounded-pill text-xs font-semibold">
          {initials(me.user.name)}
        </span>
        {/* The visible name is part of the button's accessible name (WCAG 2.5.3). */}
        <span className="sr-only lg:not-sr-only">{me.user.name}</span>
        <span className="sr-only">, account menu</span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          align="end"
          sideOffset={6}
          className="a-dialog z-50 min-w-56 rounded-card border border-line-1 bg-page p-1 shadow-lg"
        >
          <Menu.Label className="px-3 py-2">
            <span className="block text-sm font-semibold text-text-strong">{me.user.name}</span>
            <span className="block text-xs text-text-2">{me.user.email}</span>
          </Menu.Label>
          <Menu.Separator className="my-1 h-px bg-line-1" />
          <Menu.Item
            onSelect={signOut}
            className="flex min-h-11 cursor-pointer items-center rounded-control px-3 text-sm text-text outline-none data-[highlighted]:bg-soft-2"
          >
            Sign out
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}

function MobileNav({ me }) {
  const nav = navFor(me)
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className={buttonClasses({ variant: 'secondary', size: 'icon', className: 'md:hidden' })}>
        <span className="sr-only">Open navigation</span>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="a-fade fixed inset-0 z-40 bg-dark-1/40" />
        <Dialog.Content className="dash-sidebar dash-drawer a-drawer fixed inset-y-0 right-0 z-50 flex w-72 max-w-[85vw] flex-col gap-4 p-4 shadow-xl">
          <div className="flex items-center justify-between">
            <Dialog.Title className="font-display text-lg font-semibold text-text-strong">Menu</Dialog.Title>
            <Dialog.Close className={buttonClasses({ variant: 'secondary', size: 'icon' })}>
              <span className="sr-only">Close navigation</span>
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">Dashboard pages and lead search</Dialog.Description>
          {nav.leads && <SearchForm id="drawer-search" to={nav.leads} onSearch={close} />}
          <nav aria-label="Dashboard">
            <NavGroups me={me} onNavigate={close} />
          </nav>
          <div className="mt-auto">
            <BackToSite />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function DashboardLayout() {
  const { me } = useAuth()
  const home = homeFor(me)
  const nav = navFor(me)

  return (
    <div className="dash-shell flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-control focus:bg-page focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="dash-header sticky top-0 z-30 border-b border-line-2">
        <div className="flex h-16 items-center gap-3 px-4 md:px-6">
          <Link to={home} className="flex min-h-11 min-w-0 items-center gap-3">
            <BrandLogo compact className="shrink-0" />
            <span aria-hidden="true" className="h-6 w-px shrink-0 bg-line-4" />
            <span className="truncate text-sm font-medium text-text-2" data-testid="workspace-name">
              {workspaceName(me)}
            </span>
          </Link>
          <div className="ml-auto hidden w-full max-w-xs md:block">
            {nav.leads && <SearchForm id="top-search" to={nav.leads} />}
          </div>
          <div className="ml-auto flex items-center gap-1 md:ml-0">
            {me && <AccountMenu me={me} />}
            <MobileNav me={me} />
          </div>
        </div>
      </header>

      <div className="flex flex-1">
        <div className="dash-sidebar sticky top-16 hidden h-[calc(100dvh-4rem)] w-60 shrink-0 flex-col p-3 pt-5 md:flex">
          <nav aria-label="Dashboard">
            <NavGroups me={me} />
          </nav>
          <div className="mt-auto">
            <BackToSite />
          </div>
        </div>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl min-w-0 flex-1 p-4 outline-none md:p-8">
          <Suspense fallback={<PageLoading />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <footer className="border-t border-line-2 bg-page/70 px-4 py-3 text-xs text-text-2 md:px-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {ENV_LABEL && (
            <span className="rounded-pill bg-due-bg px-2 py-0.5 font-medium text-due-ink" data-testid="env-label">
              {ENV_LABEL}
            </span>
          )}
          <a href="/subscriptions#privacy" className="underline-offset-4 hover:underline">
            Privacy
          </a>
          {SUPPORT_EMAIL ? (
            <a href={`mailto:${SUPPORT_EMAIL}`} className="underline-offset-4 hover:underline">
              Support
            </a>
          ) : (
            <span>Support: contact your {BRAND_NAME} account manager</span>
          )}
          <span className="ml-auto">{BRAND_NAME}</span>
        </div>
      </footer>
    </div>
  )
}
