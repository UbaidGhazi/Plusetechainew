import { Link, Outlet } from 'react-router'

export function PublicLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-gray-200">
        <nav aria-label="Main" className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <Link to="/subscriptions" className="font-semibold">Pulse BusinessOS</Link>
          <Link to="/login" className="text-sm underline-offset-4 hover:underline">Sign in</Link>
        </nav>
      </header>
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <Outlet />
      </main>
      <footer className="border-t border-gray-200 px-4 py-4 text-center text-sm text-gray-600">
        Pulse Tech AI
      </footer>
    </div>
  )
}
