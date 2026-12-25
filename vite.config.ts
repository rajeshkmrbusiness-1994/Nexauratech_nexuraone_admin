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
      process.env.ADMIN_STANDALONE === '0' ? '../dist-admin' : 'dist'
    ),
    emptyOutDir: true,
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    ...(process.env.VITE_API_BASE_URL
      ? {
          proxy: {
            '/api': {
              target: process.env.VITE_API_BASE_URL,
              changeOrigin: true,
            },
          },
        }
      : {}),
  },
});
