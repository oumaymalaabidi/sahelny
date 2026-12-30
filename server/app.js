import express from 'express';
import session from 'express-session';
import path from 'node:path';
import { config } from './config.js';
import { checkDatabase } from './db.js';
import { apiNotFound, errorHandler } from './middleware.js';
import { authRouter } from './routes/auth.js';
import { bankRouter } from './routes/bank.js';
import { clientRouter } from './routes/client.js';
import { documentsRouter } from './routes/documents.js';
import { insuranceRouter } from './routes/insurance.js';
import { supervisorRouter } from './routes/supervisor.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(
    session({
      name: 'sahelny.sid',
      secret: config.sessionSecret,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.env === 'production',
        maxAge: 8 * 60 * 60 * 1000,
      },
    }),
  );

  app.get('/api/health', async (req, res) => {
    try {
      await checkDatabase();
      res.json({ ok: true, service: 'sahelny', database: 'connected' });
    } catch (error) {
      res.status(503).json({ ok: false, service: 'sahelny', database: 'unavailable' });
    }
  });

  app.use('/api/auth', authRouter);
  app.use('/api/bank', bankRouter);
  app.use('/api/insurance', insuranceRouter);
  app.use('/api/supervisor', supervisorRouter);
  app.use('/api/client', clientRouter);
  app.use('/api/documents', documentsRouter);
  app.use('/api', apiNotFound);

  app.use(express.static(config.publicDir));
  app.use('/shared', express.static(config.sharedDir));
  app.use('/samples', express.static(config.samplesDir));

  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API endpoint not found.' } });
    }
    return res.sendFile(path.join(config.publicDir, 'index.html'));
  });

  app.use(errorHandler);
  return app;
}
