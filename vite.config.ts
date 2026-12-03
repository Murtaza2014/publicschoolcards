import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  let hmrDisabled = process.env.DISABLE_HMR === 'true';

  return {
    plugins: [
      react(),
      tailwindcss(),
      // Prevent Vite SPA HTML fallback from ever serving `<!doctype html>` for
      // stale service worker, registerSW, or hashed asset script requests in dev mode,
      // and guard vite-plugin-pwa's dev HMR handshake when HMR is disabled.
      {
        name: 'prevent-html-fallback-for-scripts',
        apply: 'serve',
        enforce: 'pre',
        configResolved(config) {
          hmrDisabled = config.server.hmr === false || process.env.DISABLE_HMR === 'true';
        },
        resolveId(id) {
          if (hmrDisabled && id === '/@vite-plugin-pwa/pwa-entry-point-loaded') {
            return '\0/@vite-plugin-pwa/pwa-entry-point-loaded-noop';
          }
        },
        load(id) {
          if (hmrDisabled && id === '\0/@vite-plugin-pwa/pwa-entry-point-loaded-noop') {
            return 'export default function registerDevSW() {}\n';
          }
        },
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const rawUrl = req.url || '';
            const pathname = rawUrl.split('?')[0];

            if (hmrDisabled && pathname === '/@vite-plugin-pwa/pwa-entry-point-loaded') {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.end('export default function registerDevSW() {}\n');
              return;
            }

            if (pathname === '/sw.js') {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.end(
                `self.addEventListener('install', () => self.skipWaiting());\n` +
                  `self.addEventListener('activate', (event) => {\n` +
                  `  event.waitUntil((async () => {\n` +
                  `    const keys = await caches.keys();\n` +
                  `    await Promise.all(keys.map((k) => caches.delete(k)));\n` +
                  `    await self.registration.unregister();\n` +
                  `  })());\n` +
                  `});\n`
              );
              return;
            }

            if (pathname === '/registerSW.js') {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.end('/* Service worker registration is managed via virtual:pwa-register */\n');
              return;
            }

            if (/^\/assets\/.*\.(?:js|mjs|css|map)$/.test(pathname)) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'text/plain; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.end('Not found');
              return;
            }

            if (/^\/workbox-[^/]+\.js$/.test(pathname)) {
              const devDistFile = path.resolve(__dirname, 'dev-dist', pathname.slice(1));
              if (!fs.existsSync(devDistFile)) {
                res.statusCode = 404;
                res.setHeader('Content-Type', 'text/plain; charset=utf-8');
                res.setHeader('Cache-Control', 'no-store');
                res.end('Not found');
                return;
              }
            }

            next();
          });
        },
      },
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: false,
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
        manifest: {
          id: '/',
          name: 'School Award List & Result Card Manager',
          short_name: 'GHS Results',
          description: 'Examination management, combined two-paper award lists, and printable A4 result cards for Government High School Darbar Dhunday Shah Chiniot.',
          theme_color: '#0F5132',
          background_color: '#F8FAFC',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/assets\//,
            /^\/src\//,
            /^\/@/,
            /^\/node_modules\//,
            /\/[^/?]+\.[^/]+$/,
          ],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'classic',
          suppressWarnings: true,
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
