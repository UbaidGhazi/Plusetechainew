import { Link, Outlet, useLocation } from 'react-router'
import { cx } from '../lib/cx.js'
import { BrandLogo, BRAND_FULL } from '../components/BrandLogo.jsx'

// Sign-in, Not found and the staging demo page. The landing page has its own navbar and footer.
// The sign-in page gets the pastel background of the pricing page.
export function PublicLayout() {
  const onLogin = useLocation().pathname === '/login'
  return (
    <div className={cx('flex min-h-dvh flex-col', onLogin ? 'login-page' : 'bg-soft')}>
      <header className={cx('border-b border-line-1', onLogin ? 'dash-header' : 'bg-page')}>
        <nav aria-label="Main" className="mx-auto flex max-w-6xl items-center justify-between px-4 py-2">
          <Link to="/subscriptions" aria-label={BRAND_FULL} className="inline-flex min-h-11 items-center">
            <BrandLogo />
          </Link>
          {onLogin ? (
            <Link to="/subscriptions" className="inline-flex min-h-11 items-center text-sm font-medium text-text underline-offset-4 hover:underline">
              ← Back to website
            </Link>
          ) : (
            <Link to="/login" className="inline-flex min-h-11 items-center text-sm font-medium text-text underline-offset-4 hover:underline">
              Sign in
            </Link>
          )}
        </nav>
      </header>
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <Outlet />
      </main>
      <footer className={cx('border-t border-line-1 px-4 py-4 text-center text-sm text-text-2', onLogin ? 'bg-page/60' : 'bg-page')}>
        {BRAND_FULL} · <a href="/trust#your-data" className="underline-offset-4 hover:underline">Privacy</a> · <a href="/complaint" className="underline-offset-4 hover:underline">Complaints</a>
      </footer>
    </div>
  )
}
