import express, { type Request, type Response } from 'express';
import { createApp } from '../server/app.js';

let exportedApp: express.Express;

try {
  const app = express();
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
