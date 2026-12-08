import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One self contained index.html is produced so the very same build runs
// in browsers, Electron (file://), Capacitor (Android, iOS) and HarmonyOS ArkWeb.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
    chunkSizeWarningLimit: 4000
  },
  server: { host: true, port: 5173 }
});
