/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

// The dev server injects an inline React Refresh preamble, which the strict CSP
// would block. The CSP is enforced in builds (and in e2e, which runs the build).
const stripCspInDev = (): Plugin => ({
  name: 'strip-csp-in-dev',
  apply: 'serve',
  transformIndexHtml: (html) => html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\s*/, ''),
});

// GitHub Pages serves the app under /<repo>/; the deploy workflow sets BASE_PATH.
// Local dev, tests and e2e keep the root path.
const base = process.env.BASE_PATH || '/';

export default defineConfig({
  base,
  // Two pages: the app, and Admin HQ at /hq/.
  build: { rolldownOptions: { input: { main: 'index.html', hq: 'hq/index.html' } } },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    stripCspInDev(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'ProviderKeep',
        short_name: 'ProviderKeep',
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#17335c',
        // Windows uses the PNGs for the taskbar, Start menu and desktop.
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,webmanifest}'],
        // /hq without its last slash must reach the host, which adds it. The saved app shell would open the wrong page.
        navigateFallbackDenylist: [/\/hq$/],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: ['tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
    testTimeout: 20000,
  },
});
