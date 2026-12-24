/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { lockedApp } from './build/lockedApp.ts';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // GitHub Pages serves project sites from /<repo>/. The deploy workflow sets VITE_BASE_PATH.
  let base = env.VITE_BASE_PATH || '/';
  if (!base.startsWith('/')) base = `/${base}`;
  if (!base.endsWith('/')) base = `${base}/`;

  const pwa = () => VitePWA({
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
      globPatterns: ['**/*.{js,mjs,css,html,svg,png,webp,ico,webmanifest,woff2,mp4,bin}'],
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
  });

  // Older iPhones: transpile syntax down to Safari 15 / iOS 15 (default target is Safari 16.4).
  const targets = {
    target: ['es2020', 'safari15', 'ios15', 'chrome100', 'firefox100', 'edge100'],
    cssTarget: ['safari15', 'ios15', 'chrome100', 'firefox100'],
    sourcemap: false,
  };

  return {
    base,
    plugins: [
      react(),
      pwa(),
      lockedApp({
        passcode: env.APP_PASSCODE ?? '',
        base,
        // The app itself, bundled into one script so it can be encrypted as a whole.
        appConfig: {
          configFile: false,
          mode,
          base,
          publicDir: false,
          logLevel: 'warn',
          // The app still registers the service worker, but only the outer build generates it.
          plugins: [react(), pwa().filter((p) => p.name !== 'vite-plugin-pwa:build')],
          build: {
            ...targets,
            write: false,
            cssCodeSplit: false,
            chunkSizeWarningLimit: 4000,
            rolldownOptions: { input: 'src/main.tsx', output: { codeSplitting: false } },
          },
        },
      }),
    ],
    build: targets,
    test: {
      environment: 'jsdom',
      include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
      setupFiles: ['tests/setup.ts'],
    },
  };
});
