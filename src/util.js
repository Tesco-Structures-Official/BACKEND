import crypto from 'node:crypto';

export const newId = () => crypto.randomUUID();

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const bad = (message) => new HttpError(400, message);
export const notFound = (what = 'Item') => new HttpError(404, `${what} not found`);

// Wrap async route handlers so errors reach the error middleware.
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Trimmed string, limited length. Returns '' for missing values.
export function str(value, max = 500) {
  if (value === undefined || value === null) return '';
  return String(value).trim().slice(0, max);
}

export function bool(value, fallback = false) {
  if (value === undefined) return fallback;
  return value === true || value === 'true' || value === 1 || value === '1';
}

export function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90);
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const SITE = 'https://www.tescostructures.com';

// "December 18, 2026" — the date style used on the website's blog cards.
export function displayDate(d = new Date()) {
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'Asia/Kolkata' });
}
// "2026-12-18" in India time — used for sitemap lastmod.
export function isoDay(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
}

// Records that website content changed since the last publish.
export async function markChanged(db, text) {
  const meta = db.collection('meta');
  const cur = (await meta.findOne({ _id: 'publish' })) || { _id: 'publish', pending: [] };
  const pending = [{ at: new Date().toISOString(), text }, ...(cur.pending || [])].slice(0, 100);
  if (await meta.findOne({ _id: 'publish' })) await meta.updateOne({ _id: 'publish' }, { pending });
  else await meta.insertOne({ ...cur, pending });
}

// Excel-friendly CSV (UTF-8 BOM so Excel shows ₹ and Tamil text correctly).
export function toCsv(rows, columns) {
  const esc = (v) => {
    const s = v === undefined || v === null ? '' : v instanceof Date ? v.toISOString() : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map((c) => esc(c.label)).join(',')];
  for (const r of rows) lines.push(columns.map((c) => esc(typeof c.get === 'function' ? c.get(r) : r[c.key])).join(','));
  return '\uFEFF' + lines.join('\r\n');
}
