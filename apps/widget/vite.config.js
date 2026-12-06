import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The iframe page (frame.html). The API serves it at /widget/frame with a per-site-key
// Content-Security-Policy, and its files at /widget/assets/. The loader (widget.js) has its
// own config, vite.loader.config.js.
export default defineConfig({
  base: '/widget/',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: { input: 'frame.html' },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.js'],
    include: ['src/**/*.test.{js,jsx}'],
    testTimeout: 15_000,
  },
})
