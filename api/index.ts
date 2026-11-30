import type { Request, Response } from 'express';
import { createApp } from '../server/app.js';
import { initializeDatabase, isSheetsConfigured } from '../server/services/googleSheets.js';

const app = createApp();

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

export default async function handler(req: Request, res: Response) {
  await ensureInitialized();
  return app(req, res);
}
