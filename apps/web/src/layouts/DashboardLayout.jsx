import { Suspense, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import * as Dialog from '@radix-ui/react-dialog'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { useAuth, useSignOut } from '../lib/auth.jsx'
import { cx } from '../lib/cx.js'
import { buttonClasses } from '../components/ui/buttonStyles.js'
import { PageLoading } from '../components/ui/PageLoading.jsx'

// Signed-in shell (spec 8): top bar (business name, search, account menu), sidebar that becomes
// a drawer below 768 px, and an app footer. Admin links are shown to admins only; the API still
// refuses admin endpoints to everyone else.

const STAFF_LINKS = [
  { to: '/app/leads', label: 'Leads' },
  { to: '/app/usage', label: 'Usage' },
]
const ADMIN_LINKS = [
  { to: '/admin/tenants', label: 'Tenants' },
  { to: '/admin/activity', label: 'Activity' },
]
const ITEM_H = 44 // px; keeps the sliding highlight in step with the links

const ENV_LABEL = import.meta.env.VITE_APP_ENV === 'staging' ? 'Staging' : import.meta.env.DEV ? 'Development' : null
const SUPPORT_EMAIL = import.meta.env.VITE_SUPPORT_EMAIL

/** Business name for the top bar: the staff member's business, their company if several, or Pulse admin. */
function workspaceName(me) {
  if (!me) return ''
  if (me.user.role === 'admin') return 'Pulse admin'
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
  const active = links.findIndex((l) => pathname === l.to || pathname.startsWith(`${l.to}/`))
  return (
    <div className="relative">
      {active >= 0 && (
        <span
          aria-hidden="true"
          className="absolute inset-x-0 top-0 rounded-control bg-blue-tint transition-[translate] duration-300 ease-[var(--ease-standard)]"
          style={{ height: ITEM_H, translate: `0 ${active * ITEM_H}px` }}
        />
      )}
      <ul className="relative">
      {links.map((l) => (
        <li key={l.to} className="relative">
          <NavLink
            to={l.to}
            onClick={onNavigate}
            style={{ height: ITEM_H }}
            className={({ isActive }) =>
              cx(
                'a-colors flex items-center rounded-control px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue',
                isActive ? 'text-blue-ink' : 'text-text-2 hover:bg-soft-2 hover:text-text',
              )
            }
          >
            {l.label}
          </NavLink>
        </li>
      ))}
      </ul>
    </div>
  )
}

function SearchForm({ id, onSearch }) {
  const navigate = useNavigate()
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault()
        const q = new FormData(e.currentTarget).get('q').toString().trim()
        navigate(q ? `/app/leads?q=${encodeURIComponent(q)}` : '/app/leads')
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
        <span aria-hidden="true" className="grid size-8 place-items-center rounded-pill bg-dark-2 text-xs font-semibold text-white">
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

function MobileNav({ links }) {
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
        <Dialog.Content className="a-drawer fixed inset-y-0 right-0 z-50 flex w-72 max-w-[85vw] flex-col gap-4 bg-soft p-4 shadow-xl">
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
          <SearchForm id="drawer-search" onSearch={close} />
          <nav aria-label="Dashboard">
            <NavLinks links={links} onNavigate={close} />
          </nav>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function DashboardLayout() {
  const { me } = useAuth()
  const links = me?.user.role === 'admin' ? [...STAFF_LINKS, ...ADMIN_LINKS] : STAFF_LINKS

  return (
    <div className="flex min-h-dvh flex-col bg-page">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-control focus:bg-page focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-line-1 bg-page">
        <div className="flex h-16 items-center gap-3 px-4 md:px-6">
          <Link to={links[0].to} className="flex min-h-11 min-w-0 items-center gap-2">
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-pill bg-blue" />
            <span className="truncate font-display text-base font-semibold text-text-strong" data-testid="workspace-name">
              {workspaceName(me)}
            </span>
          </Link>
          <div className="ml-auto hidden w-full max-w-xs md:block">
            <SearchForm id="top-search" />
          </div>
          <div className="ml-auto flex items-center gap-1 md:ml-0">
            {me && <AccountMenu me={me} />}
            <MobileNav links={links} />
          </div>
        </div>
      </header>

      <div className="flex flex-1">
        <nav aria-label="Dashboard" className="hidden w-56 shrink-0 border-r border-line-1 bg-soft p-3 md:block">
          <NavLinks links={links} />
        </nav>
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 p-4 outline-none md:p-8">
          <Suspense fallback={<PageLoading />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <footer className="border-t border-line-1 bg-page px-4 py-3 text-xs text-text-2 md:px-6">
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
            <span>Support: contact your Pulse account manager</span>
          )}
          <span className="ml-auto">Pulse Tech AI</span>
        </div>
      </footer>
    </div>
  )
}
