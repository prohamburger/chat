import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

// The service worker is built on its own as one classic script (no imports),
// because module service workers are not supported everywhere.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  publicDir: false,
  build: {
    target: 'es2020',
    outDir: 'dist',
    emptyOutDir: false,
    lib: { entry: 'src/sw/sw.ts', formats: ['iife'], name: 'sw', fileName: () => 'sw.js' },
  },
});
