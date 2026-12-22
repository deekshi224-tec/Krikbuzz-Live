import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { createRepository, initDatabase } from './db.js';
import { EventBus } from './bus.js';
import { MatchSimulator } from './simulator.js';
import { WsHub } from './wsHub.js';
import { createApiRouter } from './routes.js';
import { getActiveAiProvider } from './ai.js';

export async function createServer({
  dbPath = config.dbPath,
  enableSimulator = config.simEnabled,
  enableRedis = true,
} = {}) {
  const db = initDatabase(dbPath);
  const repo = createRepository(db);
  const bus = new EventBus();
  if (enableRedis) {
    await bus.init();
  }

  const app = express();
  app.disable('x-powered-by');
  app.use(
    cors({
      origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',').map((s) => s.trim()),
      credentials: false,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  const wsHub = new WsHub({ server, repo, bus });
  const simulator = new MatchSimulator({ repo, bus });

  app.use('/api', createApiRouter({ repo, bus, simulator, wsHub }));

  // Serve built React PWA client when available
  if (fs.existsSync(config.clientDistDir)) {
    app.use(express.static(config.clientDistDir, { index: 'index.html' }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        return next();
      }
      res.sendFile(path.join(config.clientDistDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        name: 'Krikbuzz Live API',
        status: 'ok',
        ws: '/ws?matchId=demo&since=0',
        hint: 'Run "npm run build" to serve the web client from this server.',
      });
    });
  }

  // Error handler
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
    console.error('[API Error]', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  if (enableSimulator) {
    simulator.startAll();
  }

  async function shutdown() {
    simulator.stopAll();
    wsHub.close();
    await bus.close();
    await new Promise((resolve) => server.close(resolve));
    try {
      db.close();
    } catch {}
  }

  return { app, server, db, repo, bus, wsHub, simulator, shutdown };
}

// Start directly when executed as main module
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  createServer()
    .then(({ server, shutdown }) => {
      server.listen(config.port, config.host, () => {
        const ai = getActiveAiProvider();
        console.log(`\n🏏 Krikbuzz Live server running at http://localhost:${config.port}`);
        console.log(`   WebSocket hub: ws://localhost:${config.port}/ws?matchId=demo&since=0`);
        console.log(`   AI provider:   ${ai.name} (${ai.model})`);
        console.log(`   Simulator:     ${config.simEnabled ? `enabled (${config.simIntervalMs}ms interval)` : 'disabled'}`);
        console.log(`   Demo Admin:    ${config.adminEmail} / ${config.adminPassword}`);
        console.log(`   Demo Fan:      ${config.demoFanEmail} / ${config.demoFanPassword}`);
        if (config.usingEphemeralSecret) {
          console.log('   Note: Using ephemeral AUTH_SECRET (set AUTH_SECRET in .env for persistent tokens).');
        }
        console.log('');
      });

      const handleSignal = async () => {
        console.log('\nShutting down Krikbuzz Live...');
        await shutdown();
        process.exit(0);
      };
      process.on('SIGINT', handleSignal);
      process.on('SIGTERM', handleSignal);
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}
