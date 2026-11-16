import { defineConfig } from 'vite';

// In development the Python server runs on :8000 (`npm run dev:api`) and Vite
// forwards API and catalog requests to it. In production FastAPI serves the
// built site itself, so no proxy is needed.
const api = process.env.AURA_API_URL || 'http://127.0.0.1:8000';

export default defineConfig({
  server: {
    proxy: {
      '/api': { target: api, changeOrigin: true },
      '/catalog': { target: api, changeOrigin: true },
      '/practice': { target: api, changeOrigin: true },
    },
  },
  preview: {
    proxy: {
      '/api': { target: api, changeOrigin: true },
      '/catalog': { target: api, changeOrigin: true },
      '/practice': { target: api, changeOrigin: true },
    },
  },
});
