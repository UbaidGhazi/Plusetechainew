import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

// Lazy-loaded pages compile on first use, which can take over a second when every test file
// runs at once. Wait up to 4 s for findBy*/waitFor instead of the default 1 s.
configure({ asyncUtilTimeout: 4000 })

afterEach(() => cleanup())
