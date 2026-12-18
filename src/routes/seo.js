// Page SEO tags and 301 redirects.
import { Router } from 'express';
import { ah, bad, notFound, newId, str, markChanged } from '../util.js';
import { slashPaths } from '../publish/build.js';

const PATH_RE = /^\/[A-Za-z0-9\-._~/%()]*$/;

export function seoRoutes({ db }) {
  const r = Router();
  const pages = db.collection('pages');
  const redirects = db.collection('redirects');

  r.get('/pages', ah(async (_req, res) => {
    res.json({ items: await pages.find({}, { sort: { order: 1 } }) });
  }));

  r.put('/pages/:id', ah(async (req, res) => {
    const cur = await pages.findOne({ _id: req.params.id });
    if (!cur) throw notFound('Page');
    const b = req.body;
    const set = {
      title: str(b.title, 120),
      description: str(b.description, 320),
      ogImage: str(b.ogImage, 300),
      updatedAt: new Date(),
    };
    if (!cur.optional && (!set.title || !set.description)) throw bad('Title and description are required');
    if (Boolean(set.title) !== Boolean(set.description)) throw bad('Fill in both the title and the description, or leave both empty');
    if (set.ogImage && !/^https:\/\//.test(set.ogImage)) throw bad('Sharing image must be a full https:// address');
    const doc = await pages.updateOne({ _id: cur._id }, set);
    await markChanged(db, `Updated SEO tags: ${cur.name}`);
    res.json(doc);
  }));

  r.get('/redirects', ah(async (_req, res) => {
    const manual = await redirects.find({}, { sort: { order: 1 } });
    const blogs = await db.collection('blogs').find({});
    const taken = new Set(manual.map((x) => x.source));
    const automatic = slashPaths(blogs).map((p) => ({ source: p.slice(0, -1), destination: p, statusCode: 301 })).filter((x) => !taken.has(x.source));
    res.json({ items: manual, automatic });
  }));

  const validate = async (b, exceptId) => {
    const source = str(b.source, 300);
    let destination = str(b.destination, 400);
    if (!PATH_RE.test(source) || source === '/') throw bad('Old URL must start with / (for example /old-page)');
    if (/^https?:\/\/(www\.)?tescostructures\.com/i.test(destination)) destination = destination.replace(/^https?:\/\/(www\.)?tescostructures\.com/i, '') || '/';
    if (!(PATH_RE.test(destination) || /^https:\/\//.test(destination))) throw bad('New URL must start with / or https://');
    if (source === destination) throw bad('Old and new URL are the same');
    const clash = await redirects.findOne({ source });
    if (clash && clash._id !== exceptId) throw bad('A redirect for this old URL already exists');
    const loop = await redirects.findOne({ source: destination });
    if (loop && loop.destination === source) throw bad('This would create a redirect loop');
    return { source, destination, statusCode: 301 };
  };

  r.post('/redirects', ah(async (req, res) => {
    const data = await validate(req.body);
    const last = await redirects.find({}, { sort: { order: -1 }, limit: 1 });
    const doc = { _id: newId(), ...data, order: (last[0]?.order ?? 0) + 1, createdAt: new Date() };
    await redirects.insertOne(doc);
    await markChanged(db, `Added redirect ${data.source} → ${data.destination}`);
    res.status(201).json(doc);
  }));

  r.put('/redirects/:id', ah(async (req, res) => {
    const cur = await redirects.findOne({ _id: req.params.id });
    if (!cur) throw notFound('Redirect');
    const doc = await redirects.updateOne({ _id: cur._id }, { ...(await validate(req.body, cur._id)), updatedAt: new Date() });
    await markChanged(db, `Changed redirect ${doc.source} → ${doc.destination}`);
    res.json(doc);
  }));

  r.delete('/redirects/:id', ah(async (req, res) => {
    const cur = await redirects.findOne({ _id: req.params.id });
    if (!cur) throw notFound('Redirect');
    await redirects.deleteOne({ _id: cur._id });
    await markChanged(db, `Removed redirect ${cur.source}`);
    res.json({ ok: true });
  }));

  return r;
}
