import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  answerQuestionWithAI,
  generateCharactersWithAI,
  generateHintWithAI,
  verifyGuessWithAI,
} from './server/ai.ts';
import { attachSocketToEngine } from './server/roomEngine.ts';
import type { CategoryId } from './src/shared/protocol.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(
      request.url || '/',
      `http://${request.headers.host || 'localhost'}`
    ).pathname;
    if (pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  app.use(express.json({ limit: '256kb' }));

  // CORS headers for optional external Cloudflare Worker proxy calls
  app.use('/api', (_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: Date.now() });
  });

  // Server-side Gemini AI endpoints (also usable by external Cloudflare Workers)
  app.post('/api/ai/characters', async (req, res) => {
    try {
      const { count = 2, category = 'mix', exclude = [] } = req.body as {
        count?: number;
        category?: CategoryId;
        exclude?: string[];
      };
      const items = await generateCharactersWithAI(
        Math.min(Math.max(Number(count) || 1, 1), 10),
        category,
        Array.isArray(exclude) ? exclude : []
      );
      res.json({ characters: items });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка ИИ при генерации персонажей.',
      });
    }
  });

  app.post('/api/ai/answer', async (req, res) => {
    try {
      const { character, question } = req.body as {
        character: string;
        question: string;
      };
      if (!character || !question) {
        res.status(400).json({ error: 'Нужны character и question.' });
        return;
      }
      const result = await answerQuestionWithAI(character, question);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка ИИ при ответе на вопрос.',
      });
    }
  });

  app.post('/api/ai/hint', async (req, res) => {
    try {
      const { character, previousHints = [], askedQuestions = [] } = req.body as {
        character: string;
        previousHints?: string[];
        askedQuestions?: string[];
      };
      if (!character) {
        res.status(400).json({ error: 'Нужен character.' });
        return;
      }
      const hint = await generateHintWithAI(character, previousHints, askedQuestions);
      res.json({ hint });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка ИИ при создании подсказки.',
      });
    }
  });

  app.post('/api/ai/verify-guess', async (req, res) => {
    try {
      const { character, guess } = req.body as { character: string; guess: string };
      if (!character || !guess) {
        res.status(400).json({ error: 'Нужны character и guess.' });
        return;
      }
      const result = await verifyGuessWithAI(character, guess);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка ИИ при проверке ответа.',
      });
    }
  });

  const exportMap: Record<string, string> = {
    'index.html': path.resolve(__dirname, 'cloudflare-deploy', 'public', 'index.html'),
    'styles.css': path.resolve(__dirname, 'cloudflare-deploy', 'public', 'styles.css'),
    'app.js': path.resolve(__dirname, 'cloudflare-deploy', 'public', 'app.js'),
    'worker.js': path.resolve(__dirname, 'cloudflare-deploy', 'worker.js'),
    'wrangler.toml': path.resolve(__dirname, 'cloudflare-deploy', 'wrangler.toml'),
  };

  app.get('/api/cloudflare-files/:name', (req, res) => {
    const filePath = exportMap[req.params.name];
    if (!filePath) {
      res.status(404).json({ error: 'Файл не найден.' });
      return;
    }
    res.download(filePath, req.params.name);
  });

  wss.on('connection', (ws) => {
    attachSocketToEngine(ws);
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Game server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
