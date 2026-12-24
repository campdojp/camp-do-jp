import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  handleAdminEndpoint,
  handleAdminVerify,
  handleCommunity,
  handleHealth,
  handlePublicState,
  handlePublicYouTubeAvatarsBatch,
  handlePublicYouTubeChannelPreview,
  handleRegistrations,
  handleVoterSession,
  handleVotingChallenge,
  handleVotingVerify,
  handleYouTubeLookup,
} from './src/server/apiHandlers.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env['PORT'] || 3000);
const IS_PROD = process.env['NODE_ENV'] === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', async (req, res) => {
    await handleHealth(req, res);
  });

  app.get('/api/state', async (req, res) => {
    await handlePublicState(req, res);
  });

  app.all('/api/voter/session', async (req, res) => {
    await handleVoterSession(req, res);
  });

  app.post('/api/voting/challenge', async (req, res) => {
    await handleVotingChallenge(req, res);
  });

  app.post('/api/voting/verify', async (req, res) => {
    await handleVotingVerify(req, res);
  });

  app.all('/api/registrations', async (req, res) => {
    await handleRegistrations(req, res);
  });

  app.all('/api/community', async (req, res) => {
    await handleCommunity(req, res);
  });

  app.get('/api/admin/verify', async (req, res) => {
    await handleAdminVerify(req, res);
  });

  app.all('/api/admin', async (req, res) => {
    await handleAdminEndpoint(req, res);
  });

  app.post('/api/youtube/lookup', async (req, res) => {
    await handleYouTubeLookup(req, res);
  });

  app.post('/api/youtube/channel-preview', async (req, res) => {
    await handlePublicYouTubeChannelPreview(req, res);
  });

  app.post('/api/youtube/avatars-batch', async (req, res) => {
    await handlePublicYouTubeAvatarsBatch(req, res);
  });

  if (!IS_PROD) {
    app.use((req, res, next) => {
      if (
        req.method === 'GET' &&
        !req.path.startsWith('/api/') &&
        !req.path.startsWith('/@') &&
        !req.path.startsWith('/src/') &&
        !req.path.startsWith('/node_modules/') &&
        !/\.[a-z0-9]{1,8}$/i.test(req.path)
      ) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      }
      next();
    });
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith(`${path.sep}index.html`) || filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      if (
        req.path.startsWith('/assets/') ||
        /\.(?:js|mjs|cjs|css|map|png|jpg|jpeg|webp|svg|ico|woff2?|json)$/i.test(req.path)
      ) {
        res.status(404).end();
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build não encontrado.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CAMP JP server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CAMP JP server:', err);
  process.exit(1);
});
