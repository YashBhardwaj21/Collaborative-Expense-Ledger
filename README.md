# Untangle Core v1.0

Local-first, offline-capable expense splitting PWA powered by React 19, TypeScript, Dexie (IndexedDB), and Workbox.

## Scripts

- `npm run dev` — Start Vite dev server
- `npm run typecheck` — Run `tsc --noEmit`
- `npm test` — Run Vitest unit & integration suites
- `npm run build` — Build production bundle + Workbox service worker into `dist/`
- `npm run test:e2e` — Run Playwright offline PWA & mobile E2E tests against `vite preview`

## Cloudflare Pages Deployment

- **Build command:** `npm run build`
- **Output directory:** `dist`
- **Node version:** `^20.19.0` or `>=22.12.0` (Node 22 recommended)
