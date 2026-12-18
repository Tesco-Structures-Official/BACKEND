// Job openings shown in the "Now Hiring" section of the Careers page.
import { Router } from 'express';
import { ah, bad, notFound, newId, str, bool, markChanged } from '../util.js';

// The Careers page styles these three categories; each has its own icon and colour.
export const JOB_CATEGORIES = {
  Executive: { icon: 'Building', iconColor: '#ff7e00' },
  Engineering: { icon: 'Briefcase', iconColor: 'var(--primary-green)' },
  Management: { icon: 'CheckCircle2', iconColor: '#2575fc' },
};

function clean(b, existing = {}) {
  const job = {
    title: str(b.title ?? existing.title, 120),
    category: str(b.category ?? existing.category, 40),
    location: str(b.location ?? existing.location, 80),
    type: str(b.type ?? existing.type, 40) || 'Full-time',
    desc: str(b.desc ?? existing.desc, 600),
    isOpen: bool(b.isOpen, existing.isOpen ?? true),
  };
  if (!job.title) throw bad('Job title is required');
  if (!JOB_CATEGORIES[job.category]) throw bad('Choose Executive, Engineering or Management');
  Object.assign(job, JOB_CATEGORIES[job.category]);
  if (!job.location) throw bad('Location is required');
  if (!job.desc) throw bad('Add a short description');
  return job;
}

export function jobRoutes({ db }) {
  const r = Router();
  const col = db.collection('jobs');

  r.get('/', ah(async (_req, res) => {
    const jobs = await col.find({}, { sort: { order: 1 } });
    const apps = await db.collection('applications').find({});
    const count = (title) => apps.filter((a) => a.role === title).length;
    res.json({ items: jobs.map((j) => ({ ...j, applications: count(j.title) })), categories: Object.keys(JOB_CATEGORIES) });
  }));

  r.post('/', ah(async (req, res) => {
    const job = clean(req.body);
    const last = await col.find({}, { sort: { order: -1 }, limit: 1 });
    const doc = { _id: newId(), jobId: `job-${Date.now().toString(36)}`, ...job, order: (last[0]?.order ?? 0) + 1, createdAt: new Date() };
    await col.insertOne(doc);
    await markChanged(db, `Added job opening: ${job.title}`);
    res.status(201).json(doc);
  }));

  r.put('/:id', ah(async (req, res) => {
    const cur = await col.findOne({ _id: req.params.id });
    if (!cur) throw notFound('Job opening');
    const doc = await col.updateOne({ _id: cur._id }, { ...clean(req.body, cur), updatedAt: new Date() });
    await markChanged(db, `Updated job opening: ${doc.title}`);
    res.json(doc);
  }));

  r.delete('/:id', ah(async (req, res) => {
    const cur = await col.findOne({ _id: req.params.id });
    if (!cur) throw notFound('Job opening');
    await col.deleteOne({ _id: cur._id });
    await markChanged(db, `Removed job opening: ${cur.title}`);
    res.json({ ok: true });
  }));

  r.post('/reorder', ah(async (req, res) => {
    const ids = Array.isArray(req.body.ids) ? req.body.ids : [];
    for (const [i, id] of ids.entries()) await col.updateOne({ _id: String(id) }, { order: i + 1 });
    await markChanged(db, 'Changed the order of job openings');
    res.json({ ok: true });
  }));

  return r;
}
