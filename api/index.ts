import type { NextFunction, Request, Response } from 'express';
import express from 'express';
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

const app = express();

app.use(async (_req: Request, _res: Response, next: NextFunction) => {
  try {
    await ensureInitialized();
  } catch {
    // Non-fatal on cold start; individual routes handle DB errors cleanly
  }
  next();
});

app.use(createApp());

export default app;
