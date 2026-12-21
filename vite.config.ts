import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { META_PIXEL_ID as DEFAULT_META_PIXEL_ID } from './src/config/metaPixel';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const resolvedMetaPixelId = (
    env.META_PIXEL_ID ||
    env.VITE_META_PIXEL_ID ||
    env.NEXT_PUBLIC_META_PIXEL_ID ||
    env.VITE_FACEBOOK_PIXEL_ID ||
    env.NEXT_PUBLIC_FACEBOOK_PIXEL_ID ||
    process.env.META_PIXEL_ID ||
    process.env.VITE_META_PIXEL_ID ||
    process.env.NEXT_PUBLIC_META_PIXEL_ID ||
    DEFAULT_META_PIXEL_ID
  ).trim();

  return {
    envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
    build: {
      emptyOutDir: true,
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'inject-meta-pixel-id',
        transformIndexHtml(html) {
          return html.replace(/__META_PIXEL_ID__/g, resolvedMetaPixelId);
        },
      },
      {
        name: 'clean-cloudflare-redirects',
        closeBundle() {
          const redirectsPath = path.resolve(process.cwd(), 'dist', '_redirects');
          if (fs.existsSync(redirectsPath)) {
            fs.unlinkSync(redirectsPath);
          }
        },
      },
    ],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://localhost:3001',
          changeOrigin: true,
        },
        '/uploads': {
          target: 'http://localhost:3001',
          changeOrigin: true,
        },
      },
    },
  };
});
