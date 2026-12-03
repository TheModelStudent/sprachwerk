import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';

/**
 * Two build targets.
 *
 * The default is the web app: served over http(s), offline via a service worker
 * precache.
 *
 * `SPRACHWERK_TARGET=app` builds the payload for the macOS wrapper
 * (`npm run app`). Two differences, both necessary:
 *
 *  - `base: './'` — the wrapper serves the bundle from a custom URL scheme, so
 *    every asset reference has to be relative to the document rather than to a
 *    server root.
 *  - no service worker — the bundle is read straight off disk inside the .app,
 *    so a precache would be a second, staler copy of files that are already
 *    local. Worse, it would pin the old build after an upgrade.
 */
const isAppTarget = process.env.SPRACHWERK_TARGET === 'app';

/**
 * GitHub Pages serves a project site from a subpath (/sprachwerk/), not from the
 * domain root, so the base, the manifest start_url and the service-worker scope
 * all have to agree with it. Getting one of them wrong gives a page that loads
 * and then 404s every asset.
 */
const rawBase = process.env.SPRACHWERK_BASE?.trim();
const stripped = rawBase?.replace(/^\/+|\/+$/g, '') ?? '';
const webBase = stripped === '' ? '/' : `/${stripped}/`;

export default defineConfig({
  base: isAppTarget ? './' : webBase,
  build: isAppTarget ? { outDir: 'dist-app', emptyOutDir: true } : {},
  plugins: [
    react(),
    ...(isAppTarget ? [] : [
      // Everything the app needs must be precached: after the first load there is
      // no network, by design. Content JSON is bundled into the JS graph, so the
      // default glob covers it.
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'auto',
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,woff2}'],
          navigateFallback: webBase + 'index.html',
          cleanupOutdatedCaches: true,
        },
        manifest: {
          name: 'Sprachwerk',
          short_name: 'Sprachwerk',
          description: 'A2→B2 German acquisition engine',
          theme_color: '#0b0d10',
          background_color: '#0b0d10',
          display: 'standalone',
          start_url: webBase,
          scope: webBase,
        },
      }),
    ]),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@content': fileURLToPath(new URL('./content', import.meta.url)),
    },
  },
  server: { port: 5173, strictPort: false },
});
