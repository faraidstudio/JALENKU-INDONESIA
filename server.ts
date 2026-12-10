import './server/loadEnv.js';
import http from 'http';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApp } from './server/app.js';
import { initializeDatabase, isSheetsConfigured } from './server/services/googleSheets.js';
import { startBackgroundPushAutomation } from './server/services/autoScheduler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = createApp();
  const httpServer = http.createServer(app);

  if (isSheetsConfigured()) {
    initializeDatabase().catch((err) => {
      console.error('Database initialization warning:', err instanceof Error ? err.message : err);
    });
  }

  startBackgroundPushAutomation();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });

    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed?.code) {
          next();
          return;
        }
        let code = transformed.code.replace(
          'ws.send(JSON.stringify(data));',
          'if (ws && ws.readyState === 1) ws.send(JSON.stringify(data));'
        );
        if (process.env.DISABLE_HMR === 'true') {
          code = code
            .replace('let isConnected = !invokeableTransport.connect;', 'let isConnected = true;')
            .replace('transport.connect(createHMRHandler(handleMessage));', '/* HMR disabled */')
            .replace('setupForwardConsoleHandler(transport, forwardConsole);', '/* console forward disabled */');
        }
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(code);
      } catch {
        next();
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { dotfiles: 'deny' }));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`JALENKU INDONESIA running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
