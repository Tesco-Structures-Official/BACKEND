// Endpoints the public website calls when a visitor submits a form.
// The website still sends its emails through Web3Forms; this only keeps a copy
// so the enquiry or application shows up in the admin panel.
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { ah, bad, newId, str, EMAIL_RE } from '../util.js';

export const SERVICES = {
  peb: 'Pre-Engineered Building (PEB)',
  tensile: 'Tensile Roofing',
  civil: 'Civil Construction',
  architectural: 'Architectural Design & Structural Consultancy',
  roofing: 'All Type of Roofing',
};

export function publicRoutes({ db }) {
  const r = Router();
  const limit = rateLimit({ windowMs: 10 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false,
    message: { error: 'Too many submissions. Please try again later.' } });

  const common = (b) => {
    // Hidden "botcheck" box: real visitors never tick it.
    if (b.botcheck) return null;
    const name = str(b.name, 120);
    const phone = str(b.phone, 40);
    const email = str(b.email, 200).toLowerCase();
    if (!name) throw bad('Name is required');
    if (!phone && !email) throw bad('A phone number or email is required');
    if (email && !EMAIL_RE.test(email)) throw bad('Email address is not valid');
    return { name, phone, email };
  };

  r.post('/enquiry', limit, ah(async (req, res) => {
    const b = req.body || {};
    const base = common(b);
    if (!base) return res.json({ ok: true });
    const service = str(b.service, 40);
    await db.collection('enquiries').insertOne({
      _id: newId(),
      ...base,
      service,
      serviceLabel: SERVICES[service] || service,
      location: str(b.location, 200),
      message: str(b.message, 4000),
      source: b.source === 'estimate' ? 'estimate' : 'contact',
      page: str(b.page, 300),
      status: 'new',
      notes: '',
      createdAt: new Date(),
    });
    res.status(201).json({ ok: true });
  }));

  r.post('/application', limit, ah(async (req, res) => {
    const b = req.body || {};
    const base = common(b);
    if (!base) return res.json({ ok: true });
    await db.collection('applications').insertOne({
      _id: newId(),
      ...base,
      role: str(b.role || b.service, 120),
      location: str(b.location, 120),
      experience: str(b.experience, 120),
      message: str(b.message, 4000),
      status: 'new',
      notes: '',
      createdAt: new Date(),
    });
    res.status(201).json({ ok: true });
  }));

  return r;
}
