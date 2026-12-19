import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths: the site is served from /chat/ on GitHub Pages.
  base: './',
  build: {
    target: 'es2020',
    outDir: 'dist',
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.js'],
  },
});
