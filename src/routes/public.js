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

const RESUME_TYPES = {
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};
export const RESUME_MAX = 5 * 1024 * 1024;
const DUPLICATE_WINDOW_MS = 10 * 60 * 1000;

// The same person sending the same thing again within 10 minutes
// (double click, back button, refresh) is stored only once.
async function isDuplicate(col, person, sameField, value) {
  const since = Date.now() - DUPLICATE_WINDOW_MS;
  const recent = await col.find({}, { sort: { createdAt: -1 }, limit: 50 });
  return recent.some((r) => new Date(r.createdAt).getTime() >= since
    && ((person.phone && r.phone === person.phone) || (person.email && r.email === person.email))
    && String(r[sameField] || '') === String(value || ''));
}

export function publicRoutes({ db, upload }) {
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
    const message = str(b.message, 4000);
    if (await isDuplicate(db.collection('enquiries'), base, 'message', message)) return res.json({ ok: true, duplicate: true });
    await db.collection('enquiries').insertOne({
      _id: newId(),
      ...base,
      service,
      serviceLabel: SERVICES[service] || service,
      location: str(b.location, 200),
      message,
      source: b.source === 'estimate' ? 'estimate' : 'contact',
      page: str(b.page, 300),
      status: 'new',
      notes: '',
      createdAt: new Date(),
    });
    res.status(201).json({ ok: true });
  }));

  // JSON, or multipart form data with an optional "resume" file (PDF, DOC or DOCX, up to 5 MB).
  r.post('/application', limit, upload.single('resume'), ah(async (req, res) => {
    const b = req.body || {};
    const base = common(b);
    if (!base) return res.json({ ok: true });
    const f = req.file;
    if (f) {
      if (!RESUME_TYPES[f.mimetype]) throw bad('Resume must be a PDF, DOC or DOCX file');
      if (f.size > RESUME_MAX) throw bad('Resume must be 5 MB or smaller');
      if (f.size === 0) throw bad('The resume file is empty');
    }
    const role = str(b.role || b.service, 120);
    if (await isDuplicate(db.collection('applications'), base, 'role', role)) return res.json({ ok: true, duplicate: true });
    const id = newId();
    let resume = null;
    if (f) {
      const safeName = f.originalname.replace(/[^\w.\- ()]+/g, '_').slice(-120) || `resume.${RESUME_TYPES[f.mimetype]}`;
      await db.collection('resumes').insertOne({ _id: id, applicationId: id, filename: safeName, contentType: f.mimetype, data: f.buffer, size: f.size, createdAt: new Date() });
      resume = { filename: safeName, size: f.size, contentType: f.mimetype };
    }
    await db.collection('applications').insertOne({
      _id: id,
      resume,
      ...base,
      role,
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
