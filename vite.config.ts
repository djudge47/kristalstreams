import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

import { readFile, copyFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';

export default defineConfig({
  plugins: [react(), {
    name: 'approved-android-installer-recovery',
    apply: 'build',
    async buildStart() {
      const apk = await readFile(new URL('./public/downloads/KristalStreams.apk', import.meta.url)); if (apk.length !== 160058490 || createHash('sha256').update(apk).digest('hex') !== 'bf361aee36acb870bcbc255a75cc241333c794ac0a14845b0e04187a962287a8') throw Error('Approved APK source verification failed');
    },
    async writeBundle() {
      // Public assets and Rollup assets must not compete for the same APK path.
      // Copy the already verified installer after the bundle is written, then
      // independently verify the exact distributed bytes in closeBundle.
      await mkdir(new URL('./dist/downloads/', import.meta.url), { recursive: true });
      await copyFile(new URL('./public/downloads/KristalStreams.apk', import.meta.url), new URL('./dist/downloads/KristalStreams.apk', import.meta.url));
    },
    async closeBundle() {
      const built = await readFile(new URL('./dist/downloads/KristalStreams.apk', import.meta.url));
      if (built.length !== 160058490 || createHash('sha256').update(built).digest('hex') !== 'bf361aee36acb870bcbc255a75cc241333c794ac0a14845b0e04187a962287a8') throw Error('Approved APK distribution verification failed');
      console.log('PASS: exact approved website APK 20261205 verified in dist');
    },
  }],
  optimizeDeps: {
    include: ['react', 'react-dom', 'react-router-dom'],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            return 'vendor';
          }
          if (id.includes('/pages/pricing/')) {
            return 'pricing-pages';
          }
          if (id.includes('/pages/support/')) {
            return 'support-pages';
          }
          if (id.includes('/pages/client/')) {
            return 'client-pages';
          }
        },
      },
    },
    chunkSizeWarningLimit: 600,
    cssCodeSplit: true,
    minify: 'terser',
    terserOptions: {
      compress: {
        drop_console: true,
        drop_debugger: true,
        pure_funcs: ['console.log', 'console.info'],
        passes: 2,
      },
      mangle: {
        safari10: true,
      },
    },
    reportCompressedSize: true,
    sourcemap: false,
  },
  server: {
    headers: {
      'Cache-Control': 'public, max-age=31536000',
    },
  },
});
