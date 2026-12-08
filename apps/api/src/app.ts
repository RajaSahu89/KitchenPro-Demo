import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import session from 'express-session';
import MongoStore from 'connect-mongo';
import rateLimit from 'express-rate-limit';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { env } from './config.js';
import { authRouter } from './routes/auth.js';
import { menuRouter } from './routes/menu.js';
import { opsRouter } from './routes/ops.js';
import { publicRouter } from './routes/public.js';
import { requireAuth } from './middleware/auth.js';

type AppOptions = { sessionStore?: session.Store; mongoUrl?: string };

export function createApp(options: AppOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Render (and most hosts) terminate HTTPS in a proxy: trust it so secure cookies and client IPs work.
  app.set('trust proxy', env.TRUST_PROXY > 0 ? env.TRUST_PROXY : 'loopback');
  // Razorpay Checkout (online payment) needs its script, frame and API hosts; menu photos can come from any https link.
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        'script-src': ["'self'", 'https://checkout.razorpay.com'],
        'frame-src': ["'self'", 'https://api.razorpay.com', 'https://checkout.razorpay.com'],
        'connect-src': ["'self'", 'https://api.razorpay.com', 'https://lumberjack.razorpay.com', 'https://checkout.razorpay.com'],
        'img-src': ["'self'", 'data:', 'https:']
      }
    }
  }));

  // A request is allowed if its Origin is listed in CLIENT_ORIGIN, or is the same host that served the page.
  const isAllowedOrigin = (origin: string | undefined, host: string | undefined) => {
    if (!origin) return false;
    if (env.allowedOrigins.includes(origin)) return true;
    try { return Boolean(host) && new URL(origin).host === host; } catch { return false; }
  };

  app.use(cors({
    credentials: true,
    origin: (origin, callback) => callback(null, !origin || env.allowedOrigins.includes(origin))
  }));
  app.use(express.json({ limit: '32kb' }));
  app.use(session({
    name: 'kitchenpro.sid', secret: env.SESSION_SECRET,
    resave: false, saveUninitialized: false,
    store: options.sessionStore ?? MongoStore.create({
      mongoUrl: options.mongoUrl ?? env.MONGODB_URI, collectionName: 'sessions', ttl: 60 * 60 * 8
    }),
    cookie: {
      httpOnly: true, secure: env.COOKIE_SECURE === 'true',
      sameSite: 'lax', maxAge: 8 * 60 * 60 * 1000, path: '/'
    }
  }));

  // Origin validation is defense-in-depth; session-bound CSRF tokens protect state-changing requests.
  app.use((req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const origin = req.get('origin');
      if (!isAllowedOrigin(origin, req.get('host'))) {
        return res.status(403).json({ error: `Invalid request origin. Open the app at ${env.primaryOrigin}` });
      }
      // Customers scanning a table QR have no session, so /api/public is exempt from the CSRF token (Origin is still checked).
      const exempt = req.path === '/api/auth/register' || req.path === '/api/auth/login' || req.path.startsWith('/api/public/');
      if (!exempt) {
        const supplied = req.get('x-csrf-token') || '';
        const expected = req.session.csrfToken || '';
        const a = Buffer.from(supplied), b = Buffer.from(expected);
        if (!a.length || a.length !== b.length || !timingSafeEqual(a, b)) {
          return res.status(403).json({ error: 'Invalid CSRF token' });
        }
      }
    }
    next();
  });

  // Only brute-force-prone POST routes are limited. Page loads (/me, /csrf) must never hit the limiter,
  // otherwise normal refreshing causes "HTTP 429 Too Many Requests".
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.NODE_ENV === 'production' ? 10 : 200,
    standardHeaders: 'draft-7', legacyHeaders: false,
    skip: req => req.method !== 'POST' || req.path === '/logout',
    message: { error: 'Too many attempts. Please wait a few minutes and try again.' }
  });

  app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'kitchenpro-api' }));
  // Unknown /api routes must return JSON 404, never the web page.
  app.get('/api/auth/csrf', (req, res) => {
    req.session.csrfToken ||= randomBytes(32).toString('hex');
    req.session.save(err => err ? res.status(500).json({ error: 'Unable to initialize security token' }) : res.json({ csrfToken: req.session.csrfToken }));
  });
  const publicLimiter = rateLimit({
    windowMs: 10 * 60 * 1000, limit: env.NODE_ENV === 'production' ? 120 : 1000, standardHeaders: 'draft-7', legacyHeaders: false,
    skip: req => req.method === 'GET', message: { error: 'Too many requests. Please wait a moment and try again.' }
  });
  app.use('/api/public', publicLimiter, publicRouter);
  app.use('/api/auth', authLimiter, authRouter);
  app.use('/api/menu', requireAuth, menuRouter);
  app.use('/api/ops', requireAuth, opsRouter);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Route not found' }));

  // Production: the API also serves the built React app (apps/web/dist), so everything runs on ONE origin.
  const webDist = fileURLToPath(new URL('../../web/dist', import.meta.url));
  if (existsSync(webDist)) {
    app.use(express.static(webDist, { index: false, maxAge: '1h' }));
    app.get('*', (_req, res) => res.sendFile('index.html', { root: webDist }));
  }
  app.use((_req, res) => res.status(404).json({ error: 'Route not found' }));
  app.use((error: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (error?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
    if (error?.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large' });
    if (env.NODE_ENV !== 'test') console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  });
  return app;
}
