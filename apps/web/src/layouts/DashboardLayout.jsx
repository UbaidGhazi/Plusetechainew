import { Suspense } from 'react'
import { NavLink, Outlet } from 'react-router'
import { useAuth } from '../lib/auth.jsx'

const staffLinks = [
  { to: '/app/leads', label: 'Leads' },
  { to: '/app/usage', label: 'Usage' },
]
const adminLinks = [
  { to: '/admin/tenants', label: 'Tenants' },
  { to: '/admin/activity', label: 'Activity' },
]

// Shell placeholder. Top bar, sidebar, mobile drawer and footer are built in Section 5.
export function DashboardLayout() {
  const { user } = useAuth()
  const links = user?.role === 'admin' ? [...staffLinks, ...adminLinks] : staffLinks

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-gray-200 px-4 py-3 font-semibold">Pulse BusinessOS</header>
      <div className="flex flex-1 flex-col md:flex-row">
        <nav aria-label="Dashboard" className="border-b border-gray-200 p-4 md:w-56 md:border-r md:border-b-0">
          <ul className="flex gap-4 md:flex-col md:gap-2">
            {links.map((l) => (
              <li key={l.to}>
                <NavLink to={l.to} className={({ isActive }) => (isActive ? 'font-semibold' : '')}>
                  {l.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <main id="main" className="flex-1 p-4 md:p-8">
          <Suspense fallback={<p>Loading…</p>}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  )
}
