import express, { type NextFunction, type Request, type Response } from 'express';
import { createApp } from '../server/app.js';
import { initializeDatabase, isSheetsConfigured } from '../server/services/googleSheets.js';

let initPromise: Promise<void> | null = null;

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

let exportedApp: express.Express;

try {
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
  exportedApp = app;
} catch (err) {
  console.error('Vercel API initialization error:', err);
  const fallback = express();
  fallback.use((_req: Request, res: Response) => {
    res.status(500).json({ error: 'Terjadi gangguan inisialisasi server API.' });
  });
  exportedApp = fallback;
}

export default exportedApp;
