import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { msw } from 'msw/vite'

/**
 * Search visibility (spec 9): every build except VITE_APP_ENV=production keeps
 * <meta name="robots" content="noindex, nofollow"> and ships a robots.txt that disallows all.
 * Staging hosts should also send an `X-Robots-Tag: noindex` header (see README, Deploying).
 */
function searchVisibility(appEnv) {
  const isPublic = appEnv === 'production'
  return {
    name: 'pulse-search-visibility',
    transformIndexHtml: (html) => (isPublic ? html.replace(/\s*<meta name="robots"[^>]*>/, '') : html),
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: isPublic ? 'User-agent: *\nAllow: /\n' : 'User-agent: *\nDisallow: /\n',
      })
    },
  }
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = `http://localhost:${env.API_PORT || process.env.API_PORT || 3001}`
  // Same site, so HTTP-only cookies work. /widget.js and /widget/* are the chat widget's loader
  // and iframe page, served by the API (used by /demo/client-site).
  const proxy = { '/api': { target: apiTarget }, '/widget': { target: apiTarget } }

  return {
    plugins: [
      react(),
      tailwindcss(),
      searchVisibility(env.VITE_APP_ENV),
      // Mock API worker script (src/mocks): dev server only, so it never ships in a build.
      command === 'serve' && msw({ mode: 'worker-only' }),
    ].filter(Boolean),
    server: { proxy },
    preview: { proxy },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.js'],
      include: ['src/**/*.test.{js,jsx}'],
      // Lazy pages load on first use; on a busy machine that alone can take several seconds.
      testTimeout: 15_000,
    },
  }
})
