import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { createHash, randomBytes } from 'node:crypto';
import { Restaurant, User } from '../models.js';
import { requireAuth } from '../middleware/auth.js';
import { sendActionEmail } from '../mailer.js';
import { env } from '../config.js';

export const authRouter = Router();
const registerSchema = z.object({
  restaurantName: z.string().trim().min(2).max(120),
  ownerName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128)
});
const loginSchema = z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(128) });
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
const slugify = (value: string) => value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70) || 'restaurant';
const actionUrl = (path: string, token: string) => `${env.primaryOrigin}/${path}?token=${encodeURIComponent(token)}`;

authRouter.post('/register', async (req, res, next) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid registration details', details: parsed.error.flatten() });
  const { restaurantName, ownerName, email, password } = parsed.data;
  const normalizedEmail = email.toLowerCase();
  try {
    if (await User.exists({ email: normalizedEmail })) return res.status(409).json({ error: 'An account with this email already exists' });
    const base = slugify(restaurantName);
    let slug = base, suffix = 1;
    while (await Restaurant.exists({ slug })) { suffix += 1; slug = `${base}-${suffix}`; }

    // MongoDB transaction ensures the restaurant and owner are created together.
    const mongoSession = await (await import('mongoose')).default.startSession();
    let createdUserId = '';
    let rawToken = '';
    try {
      await mongoSession.withTransaction(async () => {
        const [restaurant] = await Restaurant.create([{ name: restaurantName, slug }], { session: mongoSession });
        if (!restaurant) throw new Error('Restaurant creation failed');
        rawToken = randomBytes(32).toString('hex');
        const passwordHash = await bcrypt.hash(password, 12);
        const [user] = await User.create([{
          restaurantId: restaurant._id, name: ownerName, email: normalizedEmail,
          passwordHash, role: 'owner',
          emailVerifiedAt: env.AUTO_VERIFY_EMAIL === 'true' ? new Date() : null,
          emailVerificationTokenHash: tokenHash(rawToken),
          emailVerificationExpiresAt: new Date(Date.now() + 30 * 60 * 1000)
        }], { session: mongoSession });
        if (!user) throw new Error('Owner account creation failed');
        createdUserId = user.id;
      });
    } finally {
      await mongoSession.endSession();
    }
    if (!createdUserId) throw new Error('Registration transaction did not complete');
    if (env.AUTO_VERIFY_EMAIL === 'true') {
      return res.status(201).json({ verificationRequired: false, message: 'Account created. You can sign in now.', userId: createdUserId });
    }
    try {
      await sendActionEmail(normalizedEmail, 'Verify your KitchenPro email', actionUrl('verify-email', rawToken));
    } catch (mailError) {
      // The account exists; do not turn a mail problem into a 500 that leaves the user confused.
      console.error('Could not send verification email:', mailError);
      return res.status(201).json({ verificationRequired: true, message: 'Account created, but the verification email could not be sent. Please contact support.', userId: createdUserId });
    }
    return res.status(201).json({ verificationRequired: true, message: 'Account created. Check your email for the verification link.', userId: createdUserId });
  } catch (error: any) {
    if (error?.code === 11000) return res.status(409).json({ error: 'An account with this email already exists' });
    next(error);
  }
});

authRouter.post('/verify-email', async (req, res, next) => {
  const parsed = z.object({ token: z.string().min(32).max(200) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid verification token' });
  try {
    const user = await User.findOne({
      emailVerificationTokenHash: tokenHash(parsed.data.token),
      emailVerificationExpiresAt: { $gt: new Date() }
    }).select('+emailVerificationTokenHash +emailVerificationExpiresAt');
    if (!user) return res.status(400).json({ error: 'Verification link is invalid or expired' });
    user.emailVerifiedAt = new Date();
    user.emailVerificationTokenHash = undefined;
    user.emailVerificationExpiresAt = undefined;
    await user.save();
    res.json({ message: 'Email verified. You can now sign in.' });
  } catch (error) { next(error); }
});

authRouter.post('/login', async (req, res, next) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid login details' });
  try {
    const user = await User.findOne({ email: parsed.data.email.toLowerCase(), active: true }).select('+passwordHash');
    if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) return res.status(401).json({ error: 'Invalid email or password' });
    if (!user.emailVerifiedAt) return res.status(403).json({ error: 'Please verify your email before signing in' });
    const restaurant = await Restaurant.findOne({ _id: user.restaurantId, status: 'active' });
    if (!restaurant) return res.status(403).json({ error: 'Restaurant account is unavailable' });
    req.session.regenerate(err => {
      if (err) return next(err);
      req.session.userId = user.id; req.session.restaurantId = restaurant.id; req.session.role = user.role;
      req.session.csrfToken = randomBytes(32).toString('hex');
      req.session.save(saveErr => saveErr ? next(saveErr) : res.json({
        user: { id: user.id, name: user.name, email: user.email, role: user.role },
        restaurant: { id: restaurant.id, name: restaurant.name, slug: restaurant.slug },
        csrfToken: req.session.csrfToken
      }));
    });
  } catch (error) { next(error); }
});

authRouter.post('/password-reset/request', async (req, res, next) => {
  const parsed = z.object({ email: z.string().email().max(254) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid email address' });
  try {
    const user = await User.findOne({ email: parsed.data.email.toLowerCase(), active: true });
    if (user) {
      const token = randomBytes(32).toString('hex');
      user.passwordResetTokenHash = tokenHash(token);
      user.passwordResetExpiresAt = new Date(Date.now() + 20 * 60 * 1000);
      await user.save();
      await sendActionEmail(user.email, 'Reset your KitchenPro password', actionUrl('reset-password', token));
    }
    res.json({ message: 'If an account exists, a password reset link has been sent.' });
  } catch (error) { next(error); }
});

authRouter.post('/password-reset/confirm', async (req, res, next) => {
  const parsed = z.object({ token: z.string().min(32).max(200), password: z.string().min(12).max(128) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid reset details. Password must be at least 12 characters.' });
  try {
    const user = await User.findOne({
      passwordResetTokenHash: tokenHash(parsed.data.token),
      passwordResetExpiresAt: { $gt: new Date() }
    }).select('+passwordResetTokenHash +passwordResetExpiresAt');
    if (!user) return res.status(400).json({ error: 'Password reset link is invalid or expired' });
    user.passwordHash = await bcrypt.hash(parsed.data.password, 12);
    user.passwordResetTokenHash = undefined;
    user.passwordResetExpiresAt = undefined;
    await user.save();
    res.json({ message: 'Password updated. Sign in with your new password.' });
  } catch (error) { next(error); }
});

authRouter.post('/logout', (req, res, next) => {
  req.session.destroy(error => {
    if (error) return next(error);
    res.clearCookie('kitchenpro.sid', { httpOnly: true, sameSite: 'lax', secure: env.COOKIE_SECURE === 'true', path: '/' });
    res.status(204).end();
  });
});

authRouter.get('/me', requireAuth, (_req, res) => {
  const auth = res.locals.auth as { user: { id: string; name: string; email: string; role: string; restaurantId: { toString(): string } } };
  res.json({ user: { id: auth.user.id, name: auth.user.name, email: auth.user.email, role: auth.user.role }, restaurantId: auth.user.restaurantId.toString() });
});
