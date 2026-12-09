/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // GitHub Pages serves project sites from /<repo>/. The deploy workflow sets VITE_BASE_PATH.
  let base = env.VITE_BASE_PATH || '/';
  if (!base.startsWith('/')) base = `/${base}`;
  if (!base.endsWith('/')) base = `${base}/`;

  return {
    base,
    plugins: [
      react(),
      VitePWA({
        // 'prompt' keeps the plugin from force-reloading; skipWaiting/clientsClaim below make new
        // versions take over by themselves, and UpdatePrompt reloads unless a trip is recording.
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: ['favicon.ico', 'logo.webp', 'icons/apple-touch-icon.png'],
        manifest: {
          id: base,
          name: "CFD TRACKBERRY",
          short_name: 'TRACKBERRY',
          description: "CFD TRACKBERRY - Know Your Car. Measure Its Performance. GPS speed, live drive tracking, traffic, track lap timing and acceleration testing.",
          lang: 'en',
          start_url: base,
          scope: base,
          display: 'standalone',
          orientation: 'any',
          background_color: '#0a0a0b',
          theme_color: '#0a0a0b',
          categories: ['navigation', 'utilities', 'sports'],
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          globPatterns: ['**/*.{js,mjs,css,html,svg,png,webp,ico,webmanifest,woff2,mp4}'],
          // MapLibre is a large bundle; allow it into the precache so the app shell works offline.
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          navigateFallback: 'index.html',
          cleanupOutdatedCaches: true,
          runtimeCaching: [
            {
              // Map style JSON, sprites and glyphs only (small, rarely change). Map tiles are NOT
              // cached by the service worker to respect tile providers' caching terms; the normal
              // browser HTTP cache still applies according to the provider's cache headers.
              urlPattern: ({ url }) =>
                url.hostname === 'tiles.openfreemap.org' && /\/(styles|sprites|fonts)\//.test(url.pathname),
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'hct-map-style',
                expiration: { maxEntries: 200, maxAgeSeconds: 7 * 24 * 3600 },
              },
            },
          ],
        },
        devOptions: { enabled: false },
      }),
    ],
    build: {
      // Older iPhones: transpile syntax down to Safari 15 / iOS 15 (default target is Safari 16.4).
      target: ['es2020', 'safari15', 'ios15', 'chrome100', 'firefox100', 'edge100'],
      cssTarget: ['safari15', 'ios15', 'chrome100', 'firefox100'],
      sourcemap: false,
      chunkSizeWarningLimit: 1800,
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (id.includes('maplibre-gl')) return 'maplibre';
            if (id.includes('chart.js') || id.includes('react-chartjs-2')) return 'charts';
            if (id.includes('node_modules/react') || id.includes('react-router')) return 'react';
            if (id.includes('dexie')) return 'dexie';
            return undefined;
          },
        },
      },
    },
    test: {
      environment: 'jsdom',
      include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
      setupFiles: ['tests/setup.ts'],
    },
  };
});
