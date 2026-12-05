import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from './auth.jsx'

// Route guards improve the experience only. The API checks session, role and business on every request.
export function RequireRole({ roles }) {
  const { user } = useAuth()
  const location = useLocation()
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (!roles.includes(user.role)) return <Navigate to="/app/leads" replace />
  return <Outlet />
}

export function RedirectIfSignedIn() {
  const { user } = useAuth()
  if (user) return <Navigate to={user.role === 'admin' ? '/admin/tenants' : '/app/leads'} replace />
  return <Outlet />
}
