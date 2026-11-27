import { defineConfig } from 'vite';

// Relative base so the build works on GitHub Pages under /tethered-pinball/.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
    assetsInlineLimit: 0,
  },
  server: { host: true },
});
