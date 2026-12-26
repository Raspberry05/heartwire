import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { port: 5174, host: '0.0.0.0' },
  preview: { port: 4174, host: '0.0.0.0' },
  build: { target: 'es2022', outDir: 'dist', assetsInlineLimit: 0 },
});
