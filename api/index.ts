import type { IncomingMessage, ServerResponse } from 'node:http';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createApp } from '../server/app.js';
import { initializeDatabase, isSheetsConfigured } from '../server/services/googleSheets.js';

let initPromise: Promise<void> | null = null;
let cachedApp: express.Express | null = null;

function ensureInitialized(): Promise<void> {
  if (!isSheetsConfigured()) return Promise.resolve();
  if (!initPromise) {
    initPromise = initializeDatabase()
      .then(() => {})
      .catch((err) => {
        console.error('Vercel cold-start database warning:', err instanceof Error ? err.message : err);
        initPromise = null;
      });
  }
  return initPromise;
}

function getApp(): express.Express {
  if (cachedApp) return cachedApp;

  const app = express();
  app.use(async (req: Request, _res: Response, next: NextFunction) => {
    if (req.path === '/api/health') {
      next();
      return;
    }
    try {
      await ensureInitialized();
    } catch {
      // Non-fatal on cold start; individual routes handle DB errors cleanly
    }
    next();
  });

  app.use(createApp());
  cachedApp = app;
  return cachedApp;
}

export default function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  return new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      res.removeListener('finish', done);
      res.removeListener('close', done);
      resolve();
    };

    res.once('finish', done);
    res.once('close', done);

    try {
      const app = getApp();
      app(req as unknown as Request, res as unknown as Response);
    } catch (err) {
      console.error('Vercel API handler error:', err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            error: 'Terjadi gangguan pada server API.',
          })
        );
      }
      done();
    }
  });
}
