import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

// Lazy-loaded pages compile on first use, which can take over a second when every test file
// runs at once. Wait up to 4 s for findBy*/waitFor instead of the default 1 s.
// Generous: lazy pages and the mock API can be slow when every test file runs at once.
configure({ asyncUtilTimeout: 10_000 })

// jsdom has no scrolling; SiteLayout scrolls to the top on each new page.
if (typeof window !== 'undefined') window.scrollTo = () => {}

afterEach(() => cleanup())
