import { createHash } from 'node:crypto'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Built pages (npm run build, and the Android app) get a Content-Security-Policy: only the app's own
// scripts may run (no injected or inline script, except the theme snippet in index.html, allowed by its
// hash), no plugins, no framing. `npm run dev` stays without it (the dev server needs inline scripts).
function contentSecurityPolicy() {
  return {
    name: 'nextup-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
        .map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`)
      const csp = [
        "default-src 'self'",
        `script-src 'self' ${hashes.join(' ')}`,
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com",
        "img-src 'self' data: blob:",
        // The hub's address is set per install (Render, or a hub on your own network).
        "connect-src 'self' https: http:",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-src 'none'",
      ].join('; ')
      return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`)
    },
  }
}

// The company dashboard runs on your own computer and talks to the hub on Render
// (VITE_HUB_URL in .env.local). `npm run dev` opens it on http://localhost:5174.
export default defineConfig({
  plugins: [react(), contentSecurityPolicy()],
  base: './',
  server: { port: 5174, open: true },
  preview: { port: 5174, open: true },
})
