import { StrictMode } from 'react'
import { RouterProvider } from 'react-router/dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from './lib/queryClient.js'
import { ToastProvider } from './components/ui/Toast.jsx'

/** The whole app: the same tree in the browser (main.jsx) and in the pre-render (prerender.jsx). */
export function App({ router }) {
  return (
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </StrictMode>
  )
}
