import { readFile, writeFile, readdir, chmod } from 'node:fs/promises'
import { privateDocument, site } from './seo.mjs'
const dist = new URL('../dist/', import.meta.url)
const html = await readFile(new URL('index.html', dist), 'utf8')
await writeFile(new URL('private.html', dist), privateDocument(html))
await writeFile(new URL('robots.txt', dist), `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin/\n\nSitemap: ${site.url}sitemap.xml\n`)
await writeFile(new URL('sitemap.xml', dist), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${site.url}</loc></url></urlset>\n`)
await writeFile(new URL('404.html', dist), '<!doctype html><html lang="en-NG"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Page not found | Barakuda Pub</title></head><body><main><h1>Page not found</h1><p>This page may have moved.</p><a href="/">Return to the Barakuda Pub menu</a></main></body></html>')

// Release archives preserve modes; only public build artifacts should be readable by Nginx.
async function publicModes(dir) {
  await chmod(dir, 0o755)
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir)
    if (entry.isDirectory()) await publicModes(path)
    else if (entry.isFile()) await chmod(path, 0o644)
  }
}
await publicModes(dist)
