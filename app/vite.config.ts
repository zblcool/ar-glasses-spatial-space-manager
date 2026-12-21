import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

// Renderer only; main/preload are bundled by scripts/electron-build.mjs.
export default defineConfig({
  root: 'renderer',
  base: './',
  // The app's version, shown on the setup card and the console (renderer/src/vow.ts APP_VERSION).
  define: { __VOW_VERSION__: JSON.stringify(version) },
  // Hand-tracking runtime (WASM + model), filled in by scripts/mediapipe-assets.mjs.
  publicDir: '../assets/public',
  server: { port: 5173, strictPort: false },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    target: 'chrome140',
    // three.js alone is ~500 kB; this is a local desktop app, not a web page.
    chunkSizeWarningLimit: 1000,
    // Two pages: the app, and the instructor's console (a second window on the laptop).
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL('./renderer/index.html', import.meta.url)),
        instructor: fileURLToPath(new URL('./renderer/instructor.html', import.meta.url)),
      },
    },
  },
});
