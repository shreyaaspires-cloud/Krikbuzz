import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Injects the hashed build assets into dist/sw.js so the first offline reopening can load
 * the app shell, and stamps a content-hash version to retire old shell caches.
 */
function swPrecache() {
  return {
    name: 'kb-sw-precache',
    apply: 'build',
    closeBundle() {
      const dist = fileURLToPath(new URL('./dist', import.meta.url));
      const swPath = join(dist, 'sw.js');
      if (!existsSync(swPath)) return;
      const assetsDir = join(dist, 'assets');
      const assets = existsSync(assetsDir)
        ? readdirSync(assetsDir)
            .filter((f) => /\.(js|css|woff2?)$/.test(f))
            .map((f) => `/assets/${f}`)
        : [];
      const artDir = join(dist, 'art');
      const artFiles = existsSync(artDir)
        ? readdirSync(artDir)
            .filter((f) => /\.(jpg|jpeg|png|webp|svg)$/i.test(f))
            .sort()
            .map((f) => `/art/${f}`)
        : [];
      const precache = [
        '/',
        '/index.html',
        '/manifest.webmanifest',
        '/favicon.svg',
        '/icons/icon.svg',
        ...artFiles,
        ...assets,
      ];
      const version = createHash('sha256').update(JSON.stringify(precache)).digest('hex').slice(0, 12);
      let sw = readFileSync(swPath, 'utf8');
      sw = sw.replace('"__KB_PRECACHE__"', JSON.stringify(precache)).replace('"__KB_VERSION__"', JSON.stringify(version));
      writeFileSync(swPath, sw);
      console.log(`[sw-precache] ${precache.length} entries, version ${version}`);
    },
  };
}

export default defineConfig({
  plugins: [react(), swPrecache()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true },
      '/ws': { target: 'ws://127.0.0.1:8000', ws: true },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
} as any);
