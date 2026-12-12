import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { site, restaurant } from './scripts/seo.mjs'

const releaseVersion = process.env.BARAKUDA_RELEASE || new Date().toISOString()

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(releaseVersion) },
  plugins: [react(), tailwindcss(), {
    name: 'barakuda-release-version',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: releaseVersion }) })
    },
  }, {
    name: 'barakuda-seo',
    transformIndexHtml(html) {
      return html.replace('<!-- SEO -->', `
    <title>${site.title}</title>
    <meta name="description" content="${site.description}" />
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <link rel="canonical" href="${site.url}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Barakuda Pub" />
    <meta property="og:locale" content="en_NG" />
    <meta property="og:title" content="${site.title}" />
    <meta property="og:description" content="${site.description}" />
    <meta property="og:url" content="${site.url}" />
    <meta property="og:image" content="${site.image}" />
    <meta property="og:image:secure_url" content="${site.image}" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${site.imageAlt}" />
    <meta name="twitter:site" content="@barakudaPub" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${site.title}" />
    <meta name="twitter:description" content="${site.description}" />
    <meta name="twitter:image" content="${site.image}" />
    <meta name="twitter:image:alt" content="${site.imageAlt}" />
    <script type="application/ld+json">${JSON.stringify(restaurant)}</script>`)
    },
  }],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:8000',
      '/media': 'http://127.0.0.1:8000',
    },
  },
  test: { environment: 'node' },
})
