import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

// Standalone Vite configuration for deploying the /admin folder independently
// (e.g. to admin.one.nexauratech.in or Capacitor Admin Android APK).
// Set VITE_API_BASE_URL to your live Nexaura One backend URL before building standalone.
export default defineConfig({
  root: import.meta.dirname,
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@admin': path.resolve(import.meta.dirname, 'src'),
    },
  },
  build: {
    outDir: path.resolve(
      import.meta.dirname,
      process.env.ADMIN_STANDALONE === '1' ? 'dist' : '../dist-admin'
    ),
    emptyOutDir: true,
  },
  server: {
    port: 3002,
    proxy: {
      '/api': {
        target: process.env.VITE_API_BASE_URL || 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
});
