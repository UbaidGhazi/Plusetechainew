import { Navigate } from 'react-router'
import { PublicLayout } from './layouts/PublicLayout.jsx'
import { RequireRole, RedirectIfSignedIn } from './lib/guards.jsx'
import Subscriptions from './pages/Subscriptions.jsx'
import NotFound from './pages/NotFound.jsx'
import { PageLoading } from './components/ui/PageLoading.jsx'

// Sign-in, the dashboard shell and every dashboard page are lazy-loaded so the landing page
// bundle stays small (spec 3).
// hydrateFallbackElement shows while a lazy page loads on first visit.
const page = (load) => ({
  lazy: async () => ({ Component: (await load()).default }),
  hydrateFallbackElement: <PageLoading />,
})

// /demo/client-site exists only in dev and staging builds.
const showDemo = import.meta.env.DEV || import.meta.env.VITE_APP_ENV === 'staging'

export const routes = [
  // Dev-only component gallery; dropped from production builds.
  ...(import.meta.env.DEV
    ? [{ path: '/styleguide', ...page(() => import('./pages/Styleguide.jsx')) }]
    : []),
  // Landing page brings its own navbar and footer (spec 6).
  { path: '/subscriptions', element: <Subscriptions /> },
  // Pricing: its own page with the landing navbar and footer, loaded on demand.
  { path: '/pricing', ...page(() => import('./pages/Pricing.jsx')) },
  // Solutions: the landing navbar and footer around lazy-loaded product pages.
  {
    lazy: async () => ({ Component: (await import('./layouts/SiteLayout.jsx')).SiteLayout }),
    hydrateFallbackElement: <PageLoading />,
    children: [
      { path: '/solutions', ...page(() => import('./pages/Solutions.jsx')) },
      { path: '/solutions/:slug', ...page(() => import('./pages/Solution.jsx')) },
      { path: '/solutions/:slug/demo', ...page(() => import('./pages/SolutionDemo.jsx')) },
    ],
  },
  {
    element: <PublicLayout />,
    children: [
      { path: '/', element: <Navigate to="/subscriptions" replace /> },
      ...(showDemo
        ? [{ path: '/demo/client-site', ...page(() => import('./pages/DemoClientSite.jsx')) }]
        : []),
      {
        element: <RedirectIfSignedIn />,
        children: [{ path: '/login', ...page(() => import('./pages/Login.jsx')) }],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
  {
    element: <RequireRole roles={['staff', 'admin']} />,
    children: [
      {
        lazy: async () => ({ Component: (await import('./layouts/DashboardLayout.jsx')).DashboardLayout }),
        hydrateFallbackElement: <PageLoading />,
        children: [
          { path: '/app', element: <Navigate to="/app/leads" replace /> },
          {
            // The lead detail opens over the list (a drawer on desktop, a full page on phones).
            path: '/app/leads',
            ...page(() => import('./pages/Leads.jsx')),
            children: [{ path: ':id', ...page(() => import('./pages/LeadDetail.jsx')) }],
          },
          { path: '/app/usage', ...page(() => import('./pages/Usage.jsx')) },
          {
            element: <RequireRole roles={['admin']} />,
            children: [
              { path: '/admin', element: <Navigate to="/admin/tenants" replace /> },
              { path: '/admin/tenants', ...page(() => import('./pages/Tenants.jsx')) },
              { path: '/admin/tenants/:id', ...page(() => import('./pages/Tenant.jsx')) },
              { path: '/admin/activity', ...page(() => import('./pages/Activity.jsx')) },
            ],
          },
        ],
      },
    ],
  },
]
