import { defineConfig } from 'vite';

export default defineConfig({
  root: 'web',
  build: {
    outDir: '../dist/web',
    emptyOutDir: true,
    // The Pi runs a current Chromium; no need for legacy transpilation.
    target: 'es2022',
  },
  server: {
    port: 5173,
    // The server also serves the processed photos (/photos/<id>.jpg and their blurred copies).
    proxy: { '/api': 'http://127.0.0.1:8787', '/photos': 'http://127.0.0.1:8787' },
  },
});
