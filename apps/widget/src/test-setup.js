import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup, configure } from '@testing-library/react'

// Generous: lazy pages and the mock API can be slow when every test file runs at once.
configure({ asyncUtilTimeout: 10_000 })
afterEach(() => cleanup())
