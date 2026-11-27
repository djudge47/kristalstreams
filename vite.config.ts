import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { loadApprovedAndroidApk } from './scripts/ks-android-release.mjs';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

export default defineConfig({
  plugins: [react(), {
    name: 'approved-android-installer-recovery',
    apply: 'build',
    async generateBundle() {
      const apk = await loadApprovedAndroidApk();
      this.emitFile({ type: 'asset', fileName: 'downloads/KristalStreams.apk', source: apk });
    },
    async closeBundle() {
      const built = await readFile(new URL('./dist/downloads/KristalStreams.apk', import.meta.url));
      if (built.length !== 84593786 || createHash('sha256').update(built).digest('hex') !== '47e4658b604479d9fad04a1876e92de500d6f0808dc67300a20df3ac0699ccd7') throw Error('Approved APK distribution verification failed');
      console.log('PASS: exact approved website APK 2026102001 verified in dist');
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
