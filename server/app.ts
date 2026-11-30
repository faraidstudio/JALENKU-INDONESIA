import express from 'express';
import cors from 'cors';
import { rateLimit } from './middleware/rateLimit.js';
import { publicRouter } from './routes/publicRoutes.js';
import { orderRouter } from './routes/orderRoutes.js';
import { customerRouter } from './routes/customerRoutes.js';
import { adminRouter } from './routes/adminRoutes.js';
import { runWithGoogleAccessToken } from './services/workspaceContext.js';

export function createApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigin = process.env.APP_URL || true;
  app.use(
    cors({
      origin: allowedOrigin,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Google-Access-Token'],
    })
  );

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'jalenku-indonesia', timezone: 'Asia/Jakarta' });
  });

  app.use('/api', (req, _res, next) => {
    const rawToken = req.headers['x-google-access-token'];
    const token = typeof rawToken === 'string' && rawToken.trim() ? rawToken.trim() : undefined;
    runWithGoogleAccessToken(token, () => next());
  });

  app.use('/api', rateLimit(180, 60_000));
  app.use('/api', publicRouter);
  app.use('/api', orderRouter);
  app.use('/api', customerRouter);
  app.use('/api', adminRouter);

  return app;
}
