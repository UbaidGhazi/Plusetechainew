import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const apiTarget = `http://localhost:${process.env.API_PORT || 3001}`

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Same-site in dev so HTTP-only cookies work.
    proxy: { '/api': { target: apiTarget } },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.{js,jsx}'],
  },
})
