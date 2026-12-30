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
  // The dev server prepares these up front. The mine, the Holo Room and the model loaders reach them only when
  // opened, and finding a new one then makes Vite redo its bundle and reload the page, so the first opening failed.
  optimizeDeps: {
    include: [
      'three',
      'three/examples/jsm/postprocessing/Pass.js',
      'three/examples/jsm/utils/BufferGeometryUtils.js',
      'three/examples/jsm/objects/Sky.js',
      'three/examples/jsm/geometries/RoundedBoxGeometry.js',
      'three/examples/jsm/environments/RoomEnvironment.js',
      'three/examples/jsm/libs/meshopt_decoder.module.js',
      'three/examples/jsm/loaders/GLTFLoader.js',
      'three/examples/jsm/loaders/3MFLoader.js',
      'three/examples/jsm/loaders/ColladaLoader.js',
      'three/examples/jsm/loaders/FBXLoader.js',
      'three/examples/jsm/loaders/MTLLoader.js',
      'three/examples/jsm/loaders/OBJLoader.js',
      'three/examples/jsm/loaders/PLYLoader.js',
      'three/examples/jsm/loaders/STLLoader.js',
      'three/examples/jsm/loaders/USDLoader.js',
      '@mediapipe/tasks-vision',
    ],
  },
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
