import express from 'express';
import cors from 'cors';
import { rateLimit } from './middleware/rateLimit.js';
import { publicRouter } from './routes/publicRoutes.js';
import { orderRouter } from './routes/orderRoutes.js';
import { customerRouter } from './routes/customerRoutes.js';
import { adminRouter } from './routes/adminRoutes.js';
import { runWithGoogleAccessToken } from './services/workspaceContext.js';
import { ensureWorkspaceHydratedFromCloud } from './services/cloudWorkspaceSync.js';
import { isSafeHttpUrl } from './utils/crypto.js';

export function createApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigin = process.env.APP_URL || true;
  app.use(
    cors({
      origin: allowedOrigin,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Workspace-Spreadsheet-Id',
        'X-Workspace-Root-Folder-Id',
        'X-Workspace-Gas-Url',
        'X-Workspace-Gas-Secret',
      ],
    })
  );

  app.use((req, res, next) => {
    const p = req.path.toLowerCase();
    if (
      /(^|\/)\.(env|git|jalenku|vercel)/.test(p) ||
      p === '/firebase-applet-config.json' ||
      p === '/package.json' ||
      p === '/server.ts' ||
      p === '/server.js'
    ) {
      res.status(404).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'jalenku-indonesia', timezone: 'Asia/Jakarta' });
  });

  app.use('/api', async (req, _res, next) => {
    const isAdminRoute = req.path.startsWith('/admin');
    const rawSheetId = isAdminRoute ? req.headers['x-workspace-spreadsheet-id'] : undefined;
    const rawFolderId = isAdminRoute ? req.headers['x-workspace-root-folder-id'] : undefined;
    const rawGasUrl = isAdminRoute ? req.headers['x-workspace-gas-url'] : undefined;
    const rawGasSecret = isAdminRoute ? req.headers['x-workspace-gas-secret'] : undefined;

    const rawSheetStr = typeof rawSheetId === 'string' ? rawSheetId.trim() : '';
    const rawFolderStr = typeof rawFolderId === 'string' ? rawFolderId.trim() : '';
    const rawGasUrlStr = typeof rawGasUrl === 'string' ? rawGasUrl.trim() : '';
    const rawGasSecretStr = typeof rawGasSecret === 'string' ? rawGasSecret.trim() : '';

    const spreadsheetId =
      rawSheetStr === '__CLEARED__'
        ? ''
        : /^[a-zA-Z0-9-_]{10,120}$/.test(rawSheetStr)
          ? rawSheetStr
          : undefined;
    const rootFolderId =
      rawFolderStr === '__CLEARED__'
        ? ''
        : /^[a-zA-Z0-9-_]{10,120}$/.test(rawFolderStr)
          ? rawFolderStr
          : undefined;
    const gasWebAppUrl =
      rawGasUrlStr === '__CLEARED__'
        ? ''
        : rawGasUrlStr && isSafeHttpUrl(rawGasUrlStr) && rawGasUrlStr.length <= 500
          ? rawGasUrlStr
          : undefined;
    const gasSharedSecret =
      rawGasSecretStr === '__CLEARED__'
        ? ''
        : rawGasSecretStr && rawGasSecretStr.length <= 200
          ? rawGasSecretStr
          : undefined;

    const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const proto = rawProto === 'http' || rawProto === 'https' ? rawProto : 'https';
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim();
    const requestOrigin = /^[a-zA-Z0-9.-]+(:\d+)?$/.test(rawHost)
      ? `${proto}://${rawHost}`
      : undefined;

    runWithGoogleAccessToken(
      undefined,
      async () => {
        try {
          if (req.path !== '/health') {
            await ensureWorkspaceHydratedFromCloud();
          }
        } catch {
          // Never block requests if cloud hydration fails transiently
        }
        next();
      },
      { spreadsheetId, rootFolderId, gasWebAppUrl, gasSharedSecret, requestOrigin }
    );
  });

  app.use('/api', rateLimit(180, 60_000));
  app.use('/api', publicRouter);
  app.use('/api', orderRouter);
  app.use('/api', customerRouter);
  app.use('/api', adminRouter);

  app.use('/api', (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
    const message =
      err instanceof Error && err.message
        ? err.message
        : 'Terjadi kesalahan internal server.';
    if (!res.headersSent) {
      res.status(status).json({ error: message });
    }
  });

  return app;
}
