// Enquiries and job applications: list, filter, update status/notes, delete, export.
import { Router } from 'express';
import { ah, bad, notFound, str, toCsv } from '../util.js';

const ist = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

const KINDS = {
  enquiries: {
    label: 'Enquiry',
    statuses: ['new', 'contacted', 'quoted', 'won', 'lost'],
    search: ['name', 'phone', 'email', 'location', 'message', 'serviceLabel'],
    filters: ['status', 'service', 'source'],
    csv: [
      { label: 'Received', get: (r) => ist(r.createdAt) },
      { label: 'Name', key: 'name' }, { label: 'Phone', key: 'phone' }, { label: 'Email', key: 'email' },
      { label: 'Service', key: 'serviceLabel' }, { label: 'Location', key: 'location' },
      { label: 'Message', key: 'message' }, { label: 'Form', key: 'source' }, { label: 'Page', key: 'page' },
      { label: 'Status', key: 'status' }, { label: 'Notes', key: 'notes' },
    ],
  },
  applications: {
    label: 'Application',
    statuses: ['new', 'shortlisted', 'interview', 'hired', 'rejected'],
    search: ['name', 'phone', 'email', 'role', 'location', 'message', 'experience'],
    filters: ['status', 'role'],
    csv: [
      { label: 'Received', get: (r) => ist(r.createdAt) },
      { label: 'Name', key: 'name' }, { label: 'Phone', key: 'phone' }, { label: 'Email', key: 'email' },
      { label: 'Applied for', key: 'role' }, { label: 'Location', key: 'location' },
      { label: 'Experience', key: 'experience' }, { label: 'Message', key: 'message' },
      { label: 'Resume', get: (r) => (r.resume ? r.resume.filename : '') },
      { label: 'Status', key: 'status' }, { label: 'Notes', key: 'notes' },
    ],
  },
};

export function inboxRoutes({ db }, kind) {
  const cfg = KINDS[kind];
  const col = db.collection(kind);
  const r = Router();

  const query = async (q) => {
    const filter = {};
    for (const f of cfg.filters) if (q[f] && q[f] !== 'all') filter[f] = String(q[f]);
    let rows = await col.find(filter, { sort: { createdAt: -1 } });
    const days = Number(q.days);
    if (days > 0) {
      const since = Date.now() - days * 86400000;
      rows = rows.filter((x) => new Date(x.createdAt).getTime() >= since);
    }
    const text = str(q.q, 100).toLowerCase();
    if (text) rows = rows.filter((x) => cfg.search.some((k) => String(x[k] || '').toLowerCase().includes(text)));
    return rows;
  };

  r.get('/', ah(async (req, res) => {
    const rows = await query(req.query);
    const all = await col.find({});
    const counts = Object.fromEntries(cfg.statuses.map((s) => [s, all.filter((x) => x.status === s).length]));
    counts.all = all.length;
    res.json({ items: rows, counts, statuses: cfg.statuses });
  }));

  r.get('/export.csv', ah(async (req, res) => {
    const rows = await query(req.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="tesco-${kind}-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(toCsv(rows, cfg.csv));
  }));

  r.patch('/:id', ah(async (req, res) => {
    const set = {};
    if (req.body.status !== undefined) {
      if (!cfg.statuses.includes(req.body.status)) throw bad('Unknown status');
      set.status = req.body.status;
    }
    if (req.body.notes !== undefined) set.notes = str(req.body.notes, 4000);
    set.updatedAt = new Date();
    const doc = await col.updateOne({ _id: req.params.id }, set);
    if (!doc) throw notFound(cfg.label);
    res.json(doc);
  }));

  if (kind === 'applications') {
    r.get('/:id/resume', ah(async (req, res) => {
      const file = await db.collection('resumes').findOne({ _id: req.params.id });
      if (!file) throw notFound('Resume');
      res.setHeader('Content-Type', file.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(file.filename)}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(file.data);
    }));
  }

  r.delete('/:id', ah(async (req, res) => {
    if (!(await col.deleteOne({ _id: req.params.id }))) throw notFound(cfg.label);
    if (kind === 'applications') await db.collection('resumes').deleteMany({ applicationId: req.params.id });
    res.json({ ok: true });
  }));

  return r;
}
