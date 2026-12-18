import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { ah, HttpError, str } from '../util.js';
import { signToken, checkPassword, hashPassword } from '../auth.js';

export function authRoutes({ db, env, requireAuth }) {
  const r = Router();
  const admins = db.collection('admins');

  // Slows down password guessing: 10 attempts per 15 minutes per address.
  const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
    message: { error: 'Too many sign-in attempts. Please wait 15 minutes and try again.' } });

  r.post('/login', loginLimit, ah(async (req, res) => {
    const email = str(req.body.email, 200).toLowerCase();
    const admin = await admins.findOne({ email });
    if (!admin || !(await checkPassword(admin, req.body.password))) {
      throw new HttpError(401, 'Wrong email or password');
    }
    await admins.updateOne({ _id: admin._id }, { lastLoginAt: new Date() });
    res.json({ token: signToken(admin, env.JWT_SECRET), email: admin.email });
  }));

  r.get('/me', requireAuth, ah(async (req, res) => {
    const admin = await admins.findOne({ _id: req.admin.sub });
    if (!admin) throw new HttpError(401, 'Please sign in');
    res.json({ email: admin.email });
  }));

  r.post('/password', requireAuth, ah(async (req, res) => {
    const admin = await admins.findOne({ _id: req.admin.sub });
    if (!admin || !(await checkPassword(admin, req.body.currentPassword))) {
      throw new HttpError(400, 'Your current password is not correct');
    }
    const next = String(req.body.newPassword || '');
    if (next.length < 8) throw new HttpError(400, 'Use at least 8 characters for the new password');
    await admins.updateOne({ _id: admin._id }, { passwordHash: await hashPassword(next), passwordChangedAt: new Date() });
    res.json({ ok: true });
  }));

  return r;
}
