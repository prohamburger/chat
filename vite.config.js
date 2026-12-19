import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    outDir: 'dist',
  },
  server: {
    // `npm run dev` runs the worker (wrangler dev) on 8787; the page talks to it through Vite.
    proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } },
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.js'],
  },
});
