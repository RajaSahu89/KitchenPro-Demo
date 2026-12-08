import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// Local development: load the root .env. On Render the variables come from the dashboard / render.yaml,
// and a missing .env file is simply ignored.
const rootEnvPath = fileURLToPath(new URL('../../../.env', import.meta.url));
dotenv.config({ path: rootEnvPath });

const isProduction = process.env.NODE_ENV === 'production';
const bool = z.enum(['true', 'false']);
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  // "embedded" (development only) starts a local MongoDB replica set automatically.
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required (use your MongoDB Atlas connection string)'),
  // One or more allowed browser origins, comma separated.
  CLIENT_ORIGIN: z.string().min(1),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  COOKIE_SECURE: bool.default(isProduction ? 'true' : 'false'),
  // Number of reverse proxies in front of the app (Render = 1).
  TRUST_PROXY: z.coerce.number().int().min(0).default(isProduction ? 1 : 0),
  // Mark new accounts as verified immediately. Use ONLY while SMTP is not configured.
  AUTO_VERIFY_EMAIL: bool.default('false'),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().default('KitchenPro <no-reply@example.com>'),
  // Online payments (Razorpay). Leave empty to disable; in development a test-payment mode is used instead.
  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default('')
});

// Render exposes the public URL of the service automatically, so CLIENT_ORIGIN can be left out there.
const renderUrl = process.env.RENDER_EXTERNAL_URL;

// Safe local/test defaults so first-time startup works even without a .env file.
// Production deliberately has no defaults for secrets or the database.
const source = isProduction
  ? { ...process.env, CLIENT_ORIGIN: process.env.CLIENT_ORIGIN || renderUrl || '' }
  : {
      ...process.env,
      MONGODB_URI: process.env.MONGODB_URI || 'embedded',
      CLIENT_ORIGIN: process.env.CLIENT_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173',
      SESSION_SECRET: process.env.SESSION_SECRET || 'local-development-only-secret-change-before-deploy-12345'
    };

function fail(message: string): never {
  console.error(`\n[CONFIG] ${message}\n`);
  process.exit(1);
}

const parsed = schema.safeParse(source);
if (!parsed.success) {
  const problems = Object.entries(parsed.error.flatten().fieldErrors)
    .map(([key, errors]) => `  - ${key}: ${(errors ?? []).join(', ')}`).join('\n');
  fail(`Invalid configuration. Fix these environment variables (Render -> your service -> Environment):\n${problems}`);
}
const data = parsed.data;

const allowedOrigins = data.CLIENT_ORIGIN.split(',').map(o => o.trim().replace(/\/+$/, '')).filter(Boolean);
for (const origin of allowedOrigins) {
  if (!z.string().url().safeParse(origin).success) fail(`CLIENT_ORIGIN contains an invalid URL: ${origin}`);
}
if (data.MONGODB_URI === 'embedded' && isProduction) {
  fail('MONGODB_URI=embedded is for development only. Set a real MongoDB connection string (e.g. MongoDB Atlas) in production.');
}

export const env = { ...data, allowedOrigins, primaryOrigin: allowedOrigins[0]! };
