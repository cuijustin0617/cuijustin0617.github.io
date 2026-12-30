import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

// Each build gets an id; the app compares it with the deployed version.json to update itself.
const BUILD_ID = Date.now().toString(36);
const versionFile = (): Plugin => ({
  name: 'wout-version',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD_ID }) });
  },
});

// The iPhone widget's design file, downloaded by the script people paste into Scriptable (widget/loader.js).
const widgetFile = (): Plugin => ({
  name: 'wout-widget',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'widget.min.js', source: readFileSync(new URL('./widget/wout-widget.js', import.meta.url), 'utf8') });
  },
});

export default defineConfig({
  // Not "public/": the site's .gitignore skips that name.
  publicDir: 'static',
  // GitHub Pages serves the app from a sub-path: WOUT_BASE=/wout/ npm run build:pages
  base: process.env.WOUT_BASE ?? '/',
  plugins: [react(), versionFile(), widgetFile()],
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  server: { port: 5173, proxy: { '/api': 'http://localhost:8787' } },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 900,
    // *.min.js: Jekyll's jekyll-terser plugin skips these, so the bundle ships byte-for-byte.
    rollupOptions: { output: { entryFileNames: 'assets/[name]-[hash].min.js', chunkFileNames: 'assets/[name]-[hash].min.js' } },
  },
});
