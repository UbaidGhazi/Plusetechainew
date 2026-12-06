import { Link, Outlet } from 'react-router'

// Sign-in, Not found and the staging demo page. The landing page has its own navbar and footer.
export function PublicLayout() {
  return (
    <div className="flex min-h-dvh flex-col bg-soft">
      <header className="border-b border-line-1 bg-page">
        <nav aria-label="Main" className="mx-auto flex max-w-6xl items-center justify-between px-4 py-2">
          <Link to="/subscriptions" className="inline-flex min-h-11 items-center gap-2 font-display text-lg font-semibold text-text-strong">
            <span aria-hidden="true" className="size-2.5 rounded-pill bg-blue" />
            Pulse Tech AI
          </Link>
          <Link to="/login" className="inline-flex min-h-11 items-center text-sm font-medium text-text underline-offset-4 hover:underline">
            Sign in
          </Link>
        </nav>
      </header>
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <Outlet />
      </main>
      <footer className="border-t border-line-1 bg-page px-4 py-4 text-center text-sm text-text-2">
        Pulse Tech AI · <a href="/subscriptions#privacy" className="underline-offset-4 hover:underline">Privacy</a>
      </footer>
    </div>
  )
}
