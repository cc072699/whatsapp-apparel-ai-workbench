import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: path.resolve(__dirname, 'client'),
  plugins: [react()],
  publicDir: path.resolve(__dirname, 'client/public'),
  css: {
    postcss: path.resolve(__dirname, 'postcss.config.js'),
  },
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(__dirname, 'client/src') },
      { find: '@client', replacement: path.resolve(__dirname, 'client') },
      { find: '@shared', replacement: path.resolve(__dirname, 'shared') },
      {
        find: /^@lark-apaas\/client-toolkit\/(.+)$/,
        replacement: path.resolve(__dirname, 'local-runtime/client-toolkit/$1'),
      },
      {
        find: '@lark-apaas/client-toolkit',
        replacement: path.resolve(__dirname, 'local-runtime/client-toolkit/index.ts'),
      },
    ],
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3100',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'dist/client'),
    emptyOutDir: true,
  },
});
