import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import multer from 'multer';
import { requireAuth as makeRequireAuth } from './auth.js';
import { HttpError } from './util.js';
import { authRoutes } from './routes/auth.js';
import { publicRoutes } from './routes/public.js';
import { inboxRoutes } from './routes/inbox.js';
import { jobRoutes } from './routes/jobs.js';
import { blogRoutes } from './routes/blogs.js';
import { galleryRoutes } from './routes/gallery.js';
import { mediaPublicRoutes, mediaAdminRoutes } from './routes/media.js';
import { seoRoutes } from './routes/seo.js';
import { publishRoutes } from './routes/publish.js';
import { dashboardRoutes } from './routes/dashboard.js';

export function createApp({ db, env, github }) {
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 16) throw new Error('Set JWT_SECRET to a random string of at least 16 characters');

  const app = express();
  app.set('trust proxy', 1); // Render puts the API behind a proxy
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

  const origins = String(env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  app.use(cors({
    origin: (origin, cb) => cb(null, !origin || origins.includes(origin)),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 86400,
  }));
  app.use(express.json({ limit: '2mb' }));

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
  const requireAuth = makeRequireAuth(env.JWT_SECRET);
  const ctx = { db, env, github, upload, requireAuth };

  app.get('/', (_req, res) => res.json({ service: 'Tesco Structures admin API', ok: true }));
  app.get('/api/health', (_req, res) => res.json({ ok: true, db: db.kind }));

  app.use('/api/public', publicRoutes(ctx));
  app.use('/api/media', mediaPublicRoutes(ctx));
  app.use('/api/auth', authRoutes(ctx));

  const admin = express.Router();
  admin.use(requireAuth);
  admin.use('/dashboard', dashboardRoutes(ctx));
  admin.use('/enquiries', inboxRoutes(ctx, 'enquiries'));
  admin.use('/applications', inboxRoutes(ctx, 'applications'));
  admin.use('/jobs', jobRoutes(ctx));
  admin.use('/blogs', blogRoutes(ctx));
  admin.use('/gallery', galleryRoutes(ctx));
  admin.use('/media', mediaAdminRoutes(ctx));
  admin.use('/seo', seoRoutes(ctx));
  admin.use('/publish', publishRoutes(ctx));
  app.use('/api/admin', admin);

  app.use((_req, _res, next) => next(new HttpError(404, 'Not found')));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError) {
      return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Image is larger than 15 MB' : err.message });
    }
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Too much data in one request' });
    if (err.code === 11000) return res.status(400).json({ error: 'This already exists' });
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 && !(err instanceof HttpError) ? 'Something went wrong on the server' : err.message });
  });
  return app;
}
