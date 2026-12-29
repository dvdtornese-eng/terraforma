// Build di Terraforma: finisce in dist/, che sul sito diventa _privato/apps/terraforma
import { defineConfig } from 'vite';
import { resolve } from 'node:path';

const qui = import.meta.dirname;

export default defineConfig({
  root: qui,
  base: './',
  publicDir: resolve(qui, 'public'),
  build: {
    outDir: resolve(qui, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three';
        },
      },
    },
  },
  worker: { format: 'es' },
});
