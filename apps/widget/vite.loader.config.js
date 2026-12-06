import { defineConfig } from 'vite'

// widget.js: the small loader client sites embed. One file, no dependencies, runs as soon as it
// loads (add `async` to the script tag). Built after the iframe page into the same dist folder.
export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: { entry: 'src/loader.js', formats: ['iife'], name: 'PulseChatWidget', fileName: () => 'widget.js' },
  },
})
