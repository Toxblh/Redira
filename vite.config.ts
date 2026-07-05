import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createAvatarResolver } from './server/avatar.mjs';
import { createThumbnailResolver } from './server/thumbnail.mjs';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const redmine = (env.REDMINE_BASE_URL || 'https://www.redmine.org').replace(/\/+$/, '');

  // в dev-режиме резолвер аватарок живёт внутри vite (в prod — в server/index.mjs)
  const avatarPlugin: Plugin = {
    name: 'redira-avatar',
    configureServer(server) {
      const handle = createAvatarResolver(redmine, env.REDMINE_API_KEY || '');
      server.middlewares.use('/api/_avatar', (req, res) => void handle(req, res));
      const handleThumbnail = createThumbnailResolver(redmine, env.REDMINE_API_KEY || '');
      server.middlewares.use('/api/_thumbnail', (req, res) => void handleThumbnail(req, res));
    },
  };

  return {
    plugins: [react(), avatarPlugin],
    define: {
      'import.meta.env.VITE_REDMINE_URL': JSON.stringify(redmine),
    },
    server: {
      host: '127.0.0.1',
      port: 5678,
      proxy: {
        '/api': {
          target: redmine,
          changeOrigin: true,
          rewrite: (p) => p.replace(/^\/api/, ''),
          headers: env.REDMINE_API_KEY ? { 'X-Redmine-API-Key': env.REDMINE_API_KEY } : {},
        },
      },
    },
  };
});
