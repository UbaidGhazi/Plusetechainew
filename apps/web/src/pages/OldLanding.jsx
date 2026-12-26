import { Navigate, useLocation } from 'react-router'

/** /subscriptions, the landing page's address until 26 Dec 2026: links shared before then still work, with their section. */
export default function OldLanding() {
  const { search, hash } = useLocation()
  return <Navigate to={{ pathname: '/', search, hash }} replace />
}
