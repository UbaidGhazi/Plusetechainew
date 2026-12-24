import { useEffect } from 'react'
import { Outlet, useLocation, useMatch } from 'react-router'
import { Navbar } from '../features/landing/Navbar.jsx'
import { Footer } from '../features/landing/Footer.jsx'
import { SiteAssistant } from '../features/assistant/SiteAssistant.jsx'

// Public website pages after the landing page (/assistants, /growthos, /demos, /trust): the landing
// navbar and footer around the page, like /pricing. Sign-in and Not found keep PublicLayout.
export function SiteLayout() {
  const { pathname, hash } = useLocation()
  // The demo pages have their own chat, so the Deskavo assistant stays off them.
  const onDemo = useMatch('/demos') // the demos page has its own Deskavo chat

  // A new page starts at the top, unless the link points at a section on it.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
    else window.scrollTo(0, 0)
  }, [pathname, hash])

  return (
    <div id="top" className="min-h-dvh bg-page">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-control focus:bg-page focus:px-4 focus:py-3 focus:outline-2 focus:outline-blue">
        Skip to main content
      </a>
      <Navbar />
      <main id="main">
        <Outlet />
      </main>
      <Footer />
      {!onDemo && <SiteAssistant />}
    </div>
  )
}
