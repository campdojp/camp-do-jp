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
} from './src/server/apiHandlers.ts';
import { handleChampionshipState } from './src/server/championshipHandlers.ts';
import { handleCommunityChat, handleCommunityModeration } from './src/server/communityHandlers.ts';
import { handleRegistrationsManage } from './src/server/registrationHandlers.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env['PORT'] || 3000);
const IS_PROD = process.env['NODE_ENV'] === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (req, res) => {
    handleHealth(req, res);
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

  app.all('/api/championship/state', async (req, res) => {
    await handleChampionshipState(req, res);
  });

  app.all('/api/community/chat', async (req, res) => {
    await handleCommunityChat(req, res);
  });

  app.all('/api/community/moderation', async (req, res) => {
    await handleCommunityModeration(req, res);
  });

  app.all('/api/registrations/manage', async (req, res) => {
    await handleRegistrationsManage(req, res);
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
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
