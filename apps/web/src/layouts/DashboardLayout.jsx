import { Suspense, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import * as Dialog from '@radix-ui/react-dialog'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { useQueryClient } from '@tanstack/react-query'
import { APP_SCREEN_LABELS } from '@pulse/shared'
import { useAttention } from '../features/admin/api.js'
import { attentionItems } from '../features/admin/attention.js'
import { warmMain, warmPage } from '../features/admin/warm.js'
import { homeFor, useAuth, useSignOut } from '../lib/auth.jsx'
import { setDashPrefs, useDashPrefs } from '../lib/dashPrefs.js'
import { APP_SCREEN_PATHS } from '../lib/screens.js'
import { cx } from '../lib/cx.js'
import { useWide } from '../lib/useWide.js'
import { Avatar } from '../components/ui/Avatar.jsx'
import { Icon } from '../components/ui/Icon.jsx'
import { buttonClasses } from '../components/ui/buttonStyles.js'
import { PageLoading } from '../components/ui/PageLoading.jsx'
import { BrandLogo, BRAND_NAME, BRAND_FULL } from '../components/BrandLogo.jsx'

// Signed-in shell shared by the three dashboards (spec 8, new look 25 Dec 2026): a grouped menu on
// the left (names or icons only; icons below 1024 px) that becomes a drawer below 640 px, a top bar (workspace, search,
// light or dark, what needs attention, account menu) and an app footer. The menu comes from the
// role, and in /app from the screens the plan opens (me.screens). The API checks all of it again.

const link = (to, label, icon, extra = {}) => ({ to, label, icon, ...extra })

const ADMIN_GROUPS = [
  ['CRM', [link('/admin', 'Overview', 'overview', { end: true }), link('/admin/leads', 'Leads', 'leads', { count: 'leads' }), link('/admin/tenants', 'Businesses', 'businesses')]],
  ['AI agents', [link('/admin/agents', 'All agents', 'agents'), link('/admin/agent', 'Website agent', 'agent'), link('/admin/whatsapp', 'WhatsApp', 'whatsapp'), link('/admin/voice', 'Voice agent', 'voice')]],
  ['Billing', [link('/admin/plans', 'Plans', 'plans'), link('/admin/usage', 'Usage', 'usage'), link('/admin/approvals', 'Approvals', 'approvals', { count: 'approvals' })]],
  ['System', [link('/admin/users', 'Users', 'users'), link('/admin/activity', 'Activity', 'activity')]],
]

/** The menu for one person: groups of links their role (and in /app, their plan) opens. */
function navFor(me) {
  const role = me?.user.role
  if (role === 'admin') return { groups: ADMIN_GROUPS, leads: '/admin/leads' }
  if (role === 'lead_staff') return { groups: [['Lead panel', [link('/leads', 'Leads', 'leads')]]], leads: '/leads' }
  // An account still setting up has no screens yet: only its setup page (step 6).
  if (me?.tenant?.status === 'onboarding' && role === 'owner') return { groups: [['Dashboard', [link('/app/setup', 'Set up', 'settings')]]], leads: null }
  const screens = me?.screens ?? []
  return {
    groups: [['Dashboard', screens.map((s) => link(APP_SCREEN_PATHS[s], APP_SCREEN_LABELS[s], s, { end: s === 'overview' }))]],
    leads: screens.includes('leads') ? APP_SCREEN_PATHS.leads : null,
  }
}

// The colour of each menu icon, by icon name (.nav-icon-* in index.css).
const ICON_TONE = {
  overview: 'blue', leads: 'amber', businesses: 'green',
  agents: 'violet', agent: 'blue', chat_widget: 'blue', whatsapp: 'green', voice: 'amber', calls: 'amber',
  plans: 'pink', billing: 'pink', usage: 'sky', approvals: 'green',
  users: 'violet', team: 'violet', activity: 'pink', settings: 'sky',
}

const ENV_LABEL = import.meta.env.VITE_APP_ENV === 'staging' ? 'Staging' : import.meta.env.DEV ? 'Development' : null
const SUPPORT_EMAIL = import.meta.env.VITE_SUPPORT_EMAIL
const ICON_BUTTON = 'a-colors relative grid size-10 shrink-0 place-items-center rounded-[10px] border border-line-2 bg-page text-text-2 hover:bg-soft-2 hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue'
const MENU_ITEM = 'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-control px-3 text-sm text-text outline-none data-[highlighted]:bg-soft-2'

/** Business name for the top bar: the staff member's business, their company if several, or Deskavo admin. */
function workspaceName(me) {
  if (!me) return ''
  if (me.user.role === 'admin') return 'Deskavo admin'
  if (me.user.role === 'lead_staff') return 'Deskavo lead panel'
  return me.businesses.length === 1 ? me.businesses[0].name : (me.tenant?.name ?? 'Your businesses')
}

/** The sections of links: each heading is a button that opens and closes its section, and one
    highlight slides to the page on screen. */
function NavGroups({ groups, counts = {}, iconsOnly = false, onNavigate }) {
  const { pathname } = useLocation()
  const { closed } = useDashPrefs()
  const queryClient = useQueryClient()
  const id = useId()
  const listRef = useRef(null)
  const markRef = useRef(null)
  const isOpen = (title) => iconsOnly || !closed.includes(title)
  const toggle = (title) => setDashPrefs({ closed: closed.includes(title) ? closed.filter((t) => t !== title) : [...closed, title] })
  useLayoutEffect(() => {
    const mark = markRef.current
    const place = () => {
      const on = listRef.current?.querySelector('[aria-current="page"]')
      mark.style.opacity = on && !on.closest('[inert]') ? 1 : 0
      if (on) mark.style.translate = `0 ${on.offsetTop}px`
    }
    place()
    // While a section opens or closes the links below it move: the highlight stays on its link.
    if (typeof ResizeObserver === 'undefined') return
    let first = true
    let timer
    const watch = new ResizeObserver(() => {
      if (first) {
        first = false
        return
      }
      mark.style.transitionProperty = 'opacity'
      place()
      clearTimeout(timer)
      timer = setTimeout(() => { mark.style.transitionProperty = '' }, 120)
    })
    watch.observe(listRef.current)
    return () => {
      watch.disconnect()
      clearTimeout(timer)
      mark.style.transitionProperty = ''
    }
  }, [pathname, iconsOnly, groups, closed])
  return (
    <div ref={listRef} className={cx('relative flex flex-col', iconsOnly ? 'gap-3' : 'gap-2')}>
      <span ref={markRef} aria-hidden="true" className="nav-active" />
      {groups.map(([title, links], i) => (
        <div key={title} className={cx(iconsOnly && i > 0 && 'nav-rule border-t pt-3')}>
          {!iconsOnly && (
            <button type="button" aria-expanded={isOpen(title)} aria-controls={`${id}-${i}`} onClick={() => toggle(title)} className="nav-head">
              {title}
              <Icon name="down" className="nav-chevron ml-auto size-4" />
            </button>
          )}
          <div id={`${id}-${i}`} inert={!isOpen(title)} className={cx('nav-fold', isOpen(title) && 'nav-fold-open')}>
          <ul className={cx(!iconsOnly && 'pt-0.5')}>
            {links.map((l) => (
              <li key={l.to}>
                <NavLink
                  to={l.to}
                  end={l.end}
                  onClick={onNavigate}
                  onPointerEnter={() => warmPage(queryClient, l.to)}
                  onFocus={() => warmPage(queryClient, l.to)}
                  title={iconsOnly ? l.label : undefined}
                  className={({ isActive }) =>
                    cx(
                      'nav-item a-colors flex items-center gap-3 rounded-[9px] px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-blue',
                      iconsOnly && 'justify-center',
                      isActive ? 'font-semibold' : 'font-medium',
                    )
                  }
                >
                  <span aria-hidden="true" className={cx('nav-icon', `nav-icon-${ICON_TONE[l.icon] ?? 'blue'}`)}>
                    <Icon name={l.icon} className="size-4" />
                  </span>
                  <span className={cx('truncate', iconsOnly && 'sr-only')}>{l.label}</span>
                  {counts[l.count] > 0 && !iconsOnly && (
                    <span className="nav-count ml-auto rounded-pill px-2 text-xs font-semibold">
                      {counts[l.count]}
                      <span className="sr-only"> open</span>
                    </span>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
          </div>
        </div>
      ))}
    </div>
  )
}

function BackToSite({ iconsOnly }) {
  return (
    <a
      href="/subscriptions"
      title={iconsOnly ? 'Back to website' : undefined}
      className={cx('nav-item a-colors flex items-center gap-3 rounded-[9px] px-2.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue', iconsOnly && 'justify-center')}
    >
      <Icon name="back" />
      <span className={cx(iconsOnly && 'sr-only')}>Back to website</span>
    </a>
  )
}

/** Lead search; goes to this person's lead list. */
function SearchForm({ id, to, onSearch, shortcut = false }) {
  const navigate = useNavigate()
  const inputRef = useRef(null)
  useEffect(() => {
    if (!shortcut) return
    const focus = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k') return
      e.preventDefault()
      inputRef.current?.focus()
    }
    window.addEventListener('keydown', focus)
    return () => window.removeEventListener('keydown', focus)
  }, [shortcut])
  return (
    <form
      role="search"
      className="relative"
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
      <Icon name="search" className="pointer-events-none absolute top-3 left-3 size-4 text-text-2" />
      <input
        ref={inputRef}
        id={id}
        name="q"
        type="search"
        placeholder="Search leads"
        autoComplete="off"
        aria-keyshortcuts={shortcut ? 'Control+K' : undefined}
        className="a-colors h-10 w-full rounded-[10px] border border-line-4 bg-page pr-3 pl-9 text-sm text-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue"
      />
      {shortcut && (
        <kbd aria-hidden="true" className="pointer-events-none absolute top-2 right-2 hidden rounded-[6px] border border-line-2 bg-page px-1.5 py-0.5 font-sans text-xs text-text-2 lg:block">
          Ctrl K
        </kbd>
      )}
    </form>
  )
}

function ThemeButton() {
  const { theme } = useDashPrefs()
  const dark = theme === 'dark'
  return (
    <button type="button" aria-pressed={dark} title={dark ? 'Light mode' : 'Dark mode'} onClick={() => setDashPrefs({ theme: dark ? 'light' : 'dark' })} className={ICON_BUTTON}>
      <span className="sr-only">Dark mode</span>
      <Icon name={dark ? 'sun' : 'moon'} />
    </button>
  )
}

/** The bell: what waits for an admin, each line opening the page where it is handled. */
function AttentionMenu({ items }) {
  return (
    <Menu.Root>
      <Menu.Trigger className={ICON_BUTTON}>
        <span className="sr-only">Needs attention{items.length ? `, ${items.length}` : ''}</span>
        <Icon name="bell" />
        {items.length > 0 && <span aria-hidden="true" className="absolute top-2 right-2.5 size-2 rounded-pill bg-danger-dot" />}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={8} className="a-dialog z-50 w-72 rounded-card border border-line-2 bg-page p-1 shadow-lg">
          <Menu.Label className="px-3 py-2 text-sm font-semibold text-text-strong">Needs attention</Menu.Label>
          {items.map((i) => (
            <Menu.Item key={i.key} asChild>
              <Link to={i.to} className={MENU_ITEM}>
                <span aria-hidden="true" className={cx('grid size-7 place-items-center rounded-[8px]', i.tone)}>
                  <Icon name={i.key} className="size-4" />
                </span>
                {i.text}
              </Link>
            </Menu.Item>
          ))}
          {!items.length && <p className="px-3 pb-3 text-sm text-text-2">Nothing is waiting for you.</p>}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}

function AccountMenu({ me }) {
  const signOut = useSignOut()
  const { theme } = useDashPrefs()
  return (
    <Menu.Root>
      <Menu.Trigger className="a-colors flex min-h-11 items-center gap-2.5 rounded-[10px] px-1.5 text-sm font-semibold text-text-strong hover:bg-soft-2 focus-visible:outline-2 focus-visible:outline-blue">
        <Avatar name={me.user.name} />
        {/* The visible name is part of the button's accessible name (WCAG 2.5.3). */}
        <span className="sr-only lg:not-sr-only">{me.user.name}</span>
        <span className="sr-only">, account menu</span>
        <Icon name="down" className="size-4 text-text-2 max-lg:hidden" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={6} className="a-dialog z-50 min-w-60 rounded-card border border-line-2 bg-page p-1 shadow-lg">
          <Menu.Label className="px-3 py-2">
            <span className="block text-sm font-semibold text-text-strong">{me.user.name}</span>
            <span className="block text-xs text-text-2">{me.user.email}</span>
          </Menu.Label>
          <Menu.Separator className="my-1 h-px bg-line-2" />
          <Menu.Item asChild>
            <Link to="/profile" className={MENU_ITEM}>
              <Icon name="users" className="text-text-2" /> My profile
            </Link>
          </Menu.Item>
          <Menu.Item onSelect={() => setDashPrefs({ theme: theme === 'dark' ? 'light' : 'dark' })} className={MENU_ITEM}>
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} className="text-text-2" /> {theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </Menu.Item>
          <Menu.Separator className="my-1 h-px bg-line-2" />
          <Menu.Item onSelect={signOut} className={MENU_ITEM}>
            Sign out
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}

function MobileNav({ nav, counts }) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className={cx(ICON_BUTTON, 'lg:hidden')}>
        <span className="sr-only">Open navigation</span>
        <Icon name="list" />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="a-fade fixed inset-0 z-40 bg-dark-1/40" />
        <Dialog.Content className="a-drawer fixed inset-y-0 right-0 z-50 flex w-72 max-w-[85vw] nav-panel flex-col gap-4 overflow-y-auto p-4 shadow-xl">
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
            <NavGroups groups={nav.groups} counts={counts} onNavigate={close} />
          </nav>
          <div className="mt-auto">
            <BackToSite />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** Puts the dashboard's colours on <html> (menus and dialogs open outside the shell) while it is on screen. */
function useDashboardTheme(theme) {
  const first = useRef(true)
  useLayoutEffect(() => {
    const { classList } = document.documentElement
    classList.add('dash-on')
    return () => classList.remove('dash-on', 'dash-dark', 'dash-fade')
  }, [])
  useLayoutEffect(() => {
    const { classList } = document.documentElement
    classList.toggle('dash-dark', theme === 'dark')
    if (first.current) {
      first.current = false
      return
    }
    classList.add('dash-fade') // ease the colours over, then leave every other transition as it was
    const id = setTimeout(() => classList.remove('dash-fade'), 320)
    return () => clearTimeout(id)
  }, [theme])
}

export function DashboardLayout() {
  const { me } = useAuth()
  const { theme, menu } = useDashPrefs()
  const nav = navFor(me)
  const isAdmin = me?.user.role === 'admin'
  const overview = useAttention(isAdmin)
  const counts = { leads: overview.data?.leads?.open, approvals: overview.data?.pendingApprovals }
  const wide = useWide()
  const iconsOnly = !wide || menu === 'icons'
  const queryClient = useQueryClient()
  const ready = isAdmin && overview.isSuccess
  useEffect(() => {
    // Once the first page is up, get the most used ones ready so they open at once.
    if (!ready || typeof requestIdleCallback === 'undefined') return
    const idle = requestIdleCallback(() => warmMain(queryClient), { timeout: 3000 })
    return () => cancelIdleCallback(idle)
  }, [ready, queryClient])
  const dark = theme === 'dark'
  useDashboardTheme(theme)

  return (
    <div className="dash-shell flex min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-control focus:bg-page focus:px-3 focus:py-2">
        Skip to content
      </a>
      <div className={cx('dash-sidebar nav-panel sticky top-0 hidden h-dvh shrink-0 flex-col gap-4 overflow-x-hidden overflow-y-auto border-r p-3 sm:flex', iconsOnly ? 'w-[72px]' : 'w-[248px]')}>
        <div className={cx('dash-brand flex min-h-11 items-center justify-between gap-2', iconsOnly && 'flex-col')}>
          <Link to={homeFor(me)} className="flex min-h-11 items-center rounded-control px-1.5 focus-visible:outline-2 focus-visible:outline-blue">
            <BrandLogo onDark={dark} markOnly={iconsOnly} />
          </Link>
          <button type="button" aria-pressed={iconsOnly} title={iconsOnly ? 'Show names' : 'Icons only'} onClick={() => setDashPrefs({ menu: iconsOnly ? 'names' : 'icons' })} className={cx(ICON_BUTTON, 'size-9 max-lg:hidden')}>
            <span className="sr-only">Icons only menu</span>
            <Icon name="panel" className={cx(iconsOnly && 'rotate-180')} />
          </button>
        </div>
        <nav aria-label="Dashboard">
          <NavGroups groups={nav.groups} counts={counts} iconsOnly={iconsOnly} />
        </nav>
        <div className="mt-auto">
          <BackToSite iconsOnly={iconsOnly} />
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-line-2 bg-page">
          <div className="flex h-16 items-center gap-2.5 px-4 md:px-7">
            <Link to={homeFor(me)} className="dash-brand flex min-h-11 shrink-0 items-center sm:hidden">
              <BrandLogo compact onDark={dark} />
            </Link>
            {nav.leads && (
              <div className="hidden w-full max-w-52 sm:block lg:max-w-xs">
                <SearchForm id="top-search" to={nav.leads} shortcut />
              </div>
            )}
            <span className="min-w-0 truncate text-sm font-medium text-text-2 md:ml-2" data-testid="workspace-name">
              {workspaceName(me)}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <ThemeButton />
              {isAdmin && <AttentionMenu items={attentionItems(overview.data)} />}
              {me && <AccountMenu me={me} />}
              <MobileNav nav={nav} counts={counts} />
            </div>
          </div>
        </header>

        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1480px] min-w-0 flex-1 px-4 py-6 outline-none md:px-7">
          <Suspense fallback={<PageLoading />}>
            <div className="dash-page">
              <Outlet />
            </div>
          </Suspense>
        </main>

        <footer className="border-t border-line-2 px-4 py-3 text-xs text-text-2 md:px-7">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {ENV_LABEL && (
              <span className="rounded-pill bg-due-bg px-2 py-0.5 font-medium text-due-ink" data-testid="env-label">
                {ENV_LABEL}
              </span>
            )}
            <a href="/trust#your-data" className="underline-offset-4 hover:underline">
              Privacy
            </a>
            {SUPPORT_EMAIL ? (
              <a href={`mailto:${SUPPORT_EMAIL}`} className="underline-offset-4 hover:underline">
                Support
              </a>
            ) : (
              <span>Support: contact your {BRAND_NAME} account manager</span>
            )}
            <span className="ml-auto">{BRAND_FULL}</span>
          </div>
        </footer>
      </div>
    </div>
  )
}
