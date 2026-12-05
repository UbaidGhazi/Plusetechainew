import { Navigate } from 'react-router'
import { PublicLayout } from './layouts/PublicLayout.jsx'
import { DashboardLayout } from './layouts/DashboardLayout.jsx'
import { RequireRole, RedirectIfSignedIn } from './lib/guards.jsx'
import Subscriptions from './pages/Subscriptions.jsx'
import Login from './pages/Login.jsx'
import NotFound from './pages/NotFound.jsx'

// Dashboard and admin pages are lazy-loaded so the landing page bundle stays small.
const page = (load) => async () => ({ Component: (await load()).default })

// /demo/client-site exists only in dev and staging builds.
const showDemo = import.meta.env.DEV || import.meta.env.VITE_APP_ENV === 'staging'

export const routes = [
  {
    element: <PublicLayout />,
    children: [
      { path: '/', element: <Navigate to="/subscriptions" replace /> },
      { path: '/subscriptions', element: <Subscriptions /> },
      ...(showDemo
        ? [{ path: '/demo/client-site', lazy: page(() => import('./pages/DemoClientSite.jsx')) }]
        : []),
      {
        element: <RedirectIfSignedIn />,
        children: [{ path: '/login', element: <Login /> }],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
  {
    element: <RequireRole roles={['staff', 'admin']} />,
    children: [
      {
        element: <DashboardLayout />,
        children: [
          { path: '/app', element: <Navigate to="/app/leads" replace /> },
          { path: '/app/leads', lazy: page(() => import('./pages/Leads.jsx')) },
          { path: '/app/leads/:id', lazy: page(() => import('./pages/LeadDetail.jsx')) },
          { path: '/app/usage', lazy: page(() => import('./pages/Usage.jsx')) },
          {
            element: <RequireRole roles={['admin']} />,
            children: [
              { path: '/admin', element: <Navigate to="/admin/tenants" replace /> },
              { path: '/admin/tenants', lazy: page(() => import('./pages/Tenants.jsx')) },
              { path: '/admin/tenants/:id', lazy: page(() => import('./pages/Tenant.jsx')) },
              { path: '/admin/activity', lazy: page(() => import('./pages/Activity.jsx')) },
            ],
          },
        ],
      },
    ],
  },
]
