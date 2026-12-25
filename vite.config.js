import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

// In development the Python server runs on :8000 (`npm run dev:api`) and Vite
// forwards API and catalog requests to it. In production FastAPI serves the
// built site itself, so no proxy is needed.
const api = process.env.AURA_API_URL || 'http://127.0.0.1:8000';

// The /about page is rendered by Python; in dev Vite forwards it and the header tells
// the server to load the landing script from Vite instead of the built manifest.
const about = '^/about/?(\\?.*)?$';

// Only lesson photos go to the API: the demo imports lessons/*.json as modules from Vite.
const lessonPhotos = '^/lessons/[^/?]+\\.webp';

const lessonImagesDir = path.resolve('lessons/images');
const localLessonImagesPlugin = {
  name: 'local-lesson-images',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const urlPath = (req.url || '').split('?')[0];
      const match = /^\/lessons\/([^/]+\.webp)$/.exec(urlPath);
      if (!match) return next();
      const file = path.resolve(lessonImagesDir, match[1]);
      if (!file.startsWith(lessonImagesDir + path.sep) || !fs.existsSync(file)) return next();
      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      fs.createReadStream(file).pipe(res);
    });
  },
};

export default defineConfig({
  plugins: [localLessonImagesPlugin],
  build: {
    manifest: true,
    rollupOptions: { input: { main: 'index.html', landing: 'src/landing/landing.js' } },
  },
  server: {
    proxy: {
      [about]: { target: api, changeOrigin: true, headers: { 'x-aura-dev': '1' } },
      '/api': { target: api, changeOrigin: true },
      '/catalog': { target: api, changeOrigin: true },
      '/practice': { target: api, changeOrigin: true },
      [lessonPhotos]: { target: api, changeOrigin: true },
    },
  },
  preview: {
    proxy: {
      [about]: { target: api, changeOrigin: true },
      '/api': { target: api, changeOrigin: true },
      '/catalog': { target: api, changeOrigin: true },
      '/practice': { target: api, changeOrigin: true },
      [lessonPhotos]: { target: api, changeOrigin: true },
    },
  },
});
