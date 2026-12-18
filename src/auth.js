import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { HttpError, newId, EMAIL_RE } from './util.js';

const TOKEN_HOURS = 12;

// Creates the single admin account from ADMIN_EMAIL / ADMIN_PASSWORD the first
// time the API starts. Later password changes are made from the admin panel.
export async function ensureAdmin(db, env) {
  const admins = db.collection('admins');
  if (await admins.count({})) return;
  const email = String(env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(env.ADMIN_PASSWORD || '');
  if (!EMAIL_RE.test(email) || password.length < 8) {
    throw new Error('No admin account yet: set ADMIN_EMAIL and ADMIN_PASSWORD (at least 8 characters) for the first start.');
  }
  await admins.insertOne({
    _id: newId(),
    email,
    passwordHash: await bcrypt.hash(password, 12),
    createdAt: new Date(),
  });
  console.log(`[auth] created admin account ${email}`);
}

export function signToken(admin, secret) {
  return jwt.sign({ sub: admin._id, email: admin.email }, secret, { expiresIn: `${TOKEN_HOURS}h` });
}

export function requireAuth(secret) {
  return (req, _res, next) => {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) return next(new HttpError(401, 'Please sign in'));
    try {
      req.admin = jwt.verify(token, secret);
      next();
    } catch {
      next(new HttpError(401, 'Your session has expired. Please sign in again.'));
    }
  };
}

export async function checkPassword(admin, password) {
  return bcrypt.compare(String(password || ''), admin.passwordHash);
}

export async function hashPassword(password) {
  return bcrypt.hash(password, 12);
}
