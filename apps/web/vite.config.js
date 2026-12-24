import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { msw } from 'msw/vite'
import Icons from 'unplugin-icons/vite'

// Public pages listed in the production sitemap (the same pages have titles in src/lib/seo.js).
const PUBLIC_PATHS = [
  '/subscriptions',
  '/pricing',
  '/solutions',
  '/solutions/ai-receptionist',
  '/solutions/website-lead-desk',
  '/solutions/whatsapp-lead-desk',
  '/demos',
  '/complaint',
  '/trust',
  '/signup',
]

/**
 * Search visibility (spec 9): every build except VITE_APP_ENV=production keeps
 * <meta name="robots" content="noindex, nofollow"> and ships a robots.txt that disallows all.
 * Staging hosts should also send an `X-Robots-Tag: noindex` header (see README, Deploying).
 * Production also gets sitemap.xml, listed in robots.txt. siteUrl (VITE_SITE_URL, default
 * https://deskavo.ca) fills in the social preview image address in index.html.
 */
function searchVisibility(appEnv, siteUrl) {
  const isPublic = appEnv === 'production'
  return {
    name: 'pulse-search-visibility',
    // 'pre': fill in the site address before Vite rewrites asset links, which would otherwise
    // treat "__SITE_URL__/og-image.png" as a local path and prefix it with "/".
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => {
        const withSite = html.replaceAll('__SITE_URL__', siteUrl)
        return isPublic ? withSite.replace(/\s*<meta name="robots"[^>]*>/, '') : withSite
      },
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: isPublic ? `User-agent: *\nAllow: /\nSitemap: ${siteUrl}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n',
      })
      if (isPublic) {
        const urls = PUBLIC_PATHS.map((p) => `  <url><loc>${siteUrl}${p}</loc></url>`).join('\n')
        this.emitFile({
          type: 'asset',
          fileName: 'sitemap.xml',
          source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
        })
      }
    },
  }
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = `http://localhost:${env.API_PORT || process.env.API_PORT || 3001}`
  // Same site, so HTTP-only cookies work. /widget.js and /widget/* are the chat widget's loader
  // and iframe page, served by the API (used by /demo/client-site).
  const proxy = { '/api': { target: apiTarget, ws: true }, '/widget': { target: apiTarget } }

  return {
    plugins: [
      react(),
      tailwindcss(),
      // Icons from Iconify, built into the bundle (nothing fetched while the site runs): real brand
      // logos (logos set) and interface icons (lucide). Only the icons imported are included.
      Icons({ compiler: 'jsx', jsx: 'react' }),
      searchVisibility(env.VITE_APP_ENV, (env.VITE_SITE_URL || 'https://deskavo.ca').replace(/\/$/, '')),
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
