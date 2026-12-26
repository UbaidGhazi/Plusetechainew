import { Navigate, redirect } from 'react-router'
import { PublicLayout } from './layouts/PublicLayout.jsx'
import { SUBSCRIBER_ROLES, USER_ROLES, solutionBySlug } from '@pulse/shared'
import { RequireOnboarding, RequireRole, RequireScreen, RedirectIfSignedIn } from './lib/guards.jsx'
import { APP_SCREEN_PATHS } from './lib/screens.js'
import Subscriptions from './pages/Subscriptions.jsx'
import OldLanding from './pages/OldLanding.jsx'
import NotFound from './pages/NotFound.jsx'
import { PageLoading } from './components/ui/PageLoading.jsx'

// Sign-in, the dashboard shell and every dashboard page are lazy-loaded so the landing page
// bundle stays small (spec 3).
// hydrateFallbackElement shows while a lazy page loads on first visit.
const page = (load) => ({
  lazy: async () => ({ Component: (await load()).default }),
  hydrateFallbackElement: <PageLoading />,
})

/** The lead tracker at one base path; a lead opens over the list (a drawer on desktop, a full page on phones). */
const leadRoutes = (path) => ({
  path,
  ...page(() => import('./pages/Leads.jsx')),
  children: [{ path: ':id', ...page(() => import('./pages/LeadDetail.jsx')) }],
})
/** A business dashboard route that shows "not found" unless the person's plan and role open it. */
const screen = (name, route) => ({ element: <RequireScreen screen={name} />, children: [route] })

// /demo/client-site exists only in dev and staging builds.
const showDemo = import.meta.env.DEV || import.meta.env.VITE_APP_ENV === 'staging'

export const routes = [
  // Dev-only component gallery; dropped from production builds.
  ...(import.meta.env.DEV
    ? [{ path: '/styleguide', ...page(() => import('./pages/Styleguide.jsx')) }]
    : []),
  // Landing page brings its own navbar and footer (spec 6).
  { path: '/', element: <Subscriptions /> },
  { path: '/subscriptions', element: <OldLanding /> },
  // Pricing: its own page with the landing navbar and footer, loaded on demand.
  { path: '/pricing', ...page(() => import('./pages/Pricing.jsx')) },
  // Plan request (step 6): no account is created until Deskavo approves it.
  { path: '/signup', ...page(() => import('./pages/Signup.jsx')) },
  // The assistants, GrowthOS, the demo request page, the demos and Trust and support: the landing navbar and
  // footer around lazy-loaded pages.
  {
    lazy: async () => ({ Component: (await import('./layouts/SiteLayout.jsx')).SiteLayout }),
    hydrateFallbackElement: <PageLoading />,
    children: [
      // The product pages became sections of /assistants (24 Dec 2026): old links land there.
      { path: '/solutions', element: <Navigate to="/assistants" replace /> },
      { path: '/solutions/:slug', loader: ({ params }) => redirect(solutionBySlug(params.slug) ? `/assistants#${params.slug}` : '/assistants') },
      // The per-product demo pages became the one /demos page (21 Dec 2026): old links land there.
      { path: '/solutions/:slug/demo', element: <Navigate to="/demos" replace /> },
      { path: '/demo', ...page(() => import('./pages/DemoRequest.jsx')) },
      { path: '/assistants', ...page(() => import('./pages/Assistants.jsx')) },
      { path: '/growthos', ...page(() => import('./pages/GrowthOS.jsx')) },
      { path: '/complaint', ...page(() => import('./pages/Complaint.jsx')) },
      { path: '/demos', ...page(() => import('./pages/Demos.jsx')) },
      { path: '/trust', ...page(() => import('./pages/Trust.jsx')) },
    ],
  },
  {
    element: <PublicLayout />,
    children: [
      ...(showDemo
        ? [{ path: '/demo/client-site', ...page(() => import('./pages/DemoClientSite.jsx')) }]
        : []),
      {
        element: <RedirectIfSignedIn />,
        children: [{ path: '/login', ...page(() => import('./pages/Login.jsx')) }],
      },
      // From an invitation or reset email: choose a password (works signed in or out).
      { path: '/set-password', ...page(() => import('./pages/SetPassword.jsx')) },
      { path: '*', element: <NotFound /> },
    ],
  },
  // The three dashboards share one layout. Each role has one home: admins /admin, lead staff
  // /leads, subscribers /app. Anyone opening another role's area is sent to their own home.
  {
    element: <RequireRole roles={USER_ROLES} />,
    children: [
      {
        lazy: async () => ({ Component: (await import('./layouts/DashboardLayout.jsx')).DashboardLayout }),
        hydrateFallbackElement: <PageLoading />,
        children: [
          {
            element: <RequireRole roles={['admin']} />,
            children: [
              { path: '/admin', ...page(() => import('./pages/admin/Overview.jsx')) },
              { path: '/admin/tenants', ...page(() => import('./pages/Tenants.jsx')) },
              { path: '/admin/tenants/:id', ...page(() => import('./pages/Tenant.jsx')) },
              leadRoutes('/admin/leads'),
              { path: '/admin/approvals', ...page(() => import('./pages/admin/Approvals.jsx')) },
              { path: '/admin/plans', ...page(() => import('./pages/admin/Plans.jsx')) },
              { path: '/admin/usage', ...page(() => import('./pages/Usage.jsx')) },
              { path: '/admin/users', ...page(() => import('./pages/admin/Users.jsx')) },
              { path: '/admin/activity', ...page(() => import('./pages/Activity.jsx')) },
              { path: '/admin/agents', ...page(() => import('./pages/admin/Agents.jsx')) },
              { path: '/admin/agent', ...page(() => import('./pages/admin/Agent.jsx')) },
              { path: '/admin/whatsapp', ...page(() => import('./pages/admin/WhatsApp.jsx')) },
              { path: '/admin/voice', ...page(() => import('./pages/admin/VoiceAgent.jsx')) },
            ],
          },
          { path: '/profile', ...page(() => import('./pages/Profile.jsx')) },
          { element: <RequireRole roles={['lead_staff']} />, children: [leadRoutes('/leads')] },
          {
            // Business dashboard: each screen opens only if the plan and role include it.
            element: <RequireRole roles={SUBSCRIBER_ROLES} />,
            children: [
              // A new account sets up first; every other /app page sends it here until it is live.
              { element: <RequireOnboarding />, children: [{ path: '/app/setup', ...page(() => import('./pages/app/Setup.jsx')) }] },
              screen('overview', { path: APP_SCREEN_PATHS.overview, ...page(() => import('./pages/app/Overview.jsx')) }),
              screen('leads', leadRoutes(APP_SCREEN_PATHS.leads)),
              screen('calls', { path: APP_SCREEN_PATHS.calls, ...page(() => import('./pages/app/Calls.jsx')) }),
              screen('chat_widget', { path: APP_SCREEN_PATHS.chat_widget, ...page(() => import('./pages/app/ChatWidget.jsx')) }),
              screen('whatsapp', { path: APP_SCREEN_PATHS.whatsapp, ...page(() => import('./pages/app/WhatsApp.jsx')) }),
              {
                element: <RequireScreen screen="businesses" />,
                children: [
                  { path: APP_SCREEN_PATHS.businesses, ...page(() => import('./pages/app/Businesses.jsx')) },
                  { path: `${APP_SCREEN_PATHS.businesses}/:id`, ...page(() => import('./pages/app/BusinessDetail.jsx')) },
                ],
              },
              screen('agents', { path: APP_SCREEN_PATHS.agents, ...page(() => import('./pages/app/Agents.jsx')) }),
              screen('usage', { path: APP_SCREEN_PATHS.usage, ...page(() => import('./pages/Usage.jsx')) }),
              screen('billing', { path: APP_SCREEN_PATHS.billing, ...page(() => import('./pages/app/Billing.jsx')) }),
              screen('team', { path: APP_SCREEN_PATHS.team, ...page(() => import('./pages/app/Team.jsx')) }),
              screen('settings', { path: APP_SCREEN_PATHS.settings, ...page(() => import('./pages/app/Settings.jsx')) }),
            ],
          },
        ],
      },
    ],
  },
]
