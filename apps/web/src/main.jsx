import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from './lib/queryClient.js'
import { AuthProvider } from './lib/auth.jsx'
import { routes } from './router.jsx'
import { ToastProvider } from './components/ui/Toast.jsx'
import './styles/index.css'

// Dev-only mock API (VITE_MOCK_API=true). The DEV check lets Vite drop it from production builds.
if (import.meta.env.DEV && import.meta.env.VITE_MOCK_API === 'true') {
  const { startMockApi } = await import('./mocks/browser.js')
  await startMockApi()
}

const router = createBrowserRouter(routes)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
)
