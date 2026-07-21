import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createAvatarResolver } from './server/avatar.mjs';
import { createThumbnailResolver } from './server/thumbnail.mjs';
import { createDirectoryResolver } from './server/directory.mjs';
import { createApiCache } from './server/apicache.mjs';
import { createInlineAttachmentResolver } from './server/inline-attachment.mjs';
import { createDocHtmlResolver } from './server/dochtml.mjs';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const redmine = (env.REDMINE_BASE_URL || 'https://www.redmine.org').replace(/\/+$/, '');

  // в dev-режиме кастомные ресолверы/кэш живут внутри vite (в prod — в server/index.mjs)
  const apiKey = env.REDMINE_API_KEY || '';
  const avatarPlugin: Plugin = {
    name: 'redira-avatar',
    configureServer(server) {
      const handle = createAvatarResolver(redmine, apiKey);
      server.middlewares.use('/api/_avatar', (req, res) => void handle(req, res));
      const handleThumbnail = createThumbnailResolver(redmine, apiKey);
      server.middlewares.use('/api/_thumbnail', (req, res) => void handleThumbnail(req, res));
      const handleInlineAttachment = createInlineAttachmentResolver(redmine, apiKey);
      server.middlewares.use('/api/_inline', (req, res) => void handleInlineAttachment(req, res));
      const handleDocHtml = createDocHtmlResolver(redmine, apiKey);
      server.middlewares.use('/api/_dochtml', (req, res) => void handleDocHtml(req, res));
      const handleDirectory = createDirectoryResolver(redmine, apiKey);
      server.middlewares.use('/api/_directory', (req, res) => void handleDirectory(req, res));

      // Кэш редких справочников (projects, trackers…): неделя + фоновое обновление за сутки.
      // Должен стоять до vite-прокси, поэтому регистрируем на /api и пропускаем некэшируемое дальше.
      const apiCache = createApiCache(redmine, apiKey);
      server.middlewares.use('/api', (req, res, next) => {
        if (!req.url || !apiCache.cacheable(req.method || 'GET', req.url)) return next();
        apiCache.get(req.url).then((hit) => {
          res.statusCode = hit.status;
          res.setHeader('Content-Type', hit.contentType);
          res.end(hit.buf);
        }).catch(() => next());
      });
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
