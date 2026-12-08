import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One self contained index.html is produced so the very same build runs
// in browsers, Electron (file://), Capacitor (Android, iOS) and HarmonyOS ArkWeb.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  // Every module must share the one Paper.js instance used by the editor.
  resolve: { alias: [{ find: /^paper$/, replacement: 'paper/dist/paper-core' }] },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
    chunkSizeWarningLimit: 6000,
    assetsInlineLimit: 100000000
  },
  server: { host: true, port: 5173 }
});
