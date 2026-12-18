// Publishing: writes the website's content files and new images to the
// GitHub repository in one commit. Vercel then rebuilds tescostructures.com.
import { Router } from 'express';
import { ah, HttpError, newId } from '../util.js';
import { buildSiteFiles } from '../publish/build.js';

export function publishRoutes({ db, github }) {
  const r = Router();
  const meta = db.collection('meta');
  const media = db.collection('media');
  let running = false;

  const status = async () => {
    const m = (await meta.findOne({ _id: 'publish' })) || {};
    const images = await media.count({ published: false });
    return {
      configured: github.configured,
      pending: m.pending || [],
      pendingImages: images,
      hasChanges: (m.pending || []).length > 0 || images > 0,
      lastPublishedAt: m.lastPublishedAt || null,
      lastCommit: m.lastCommit || null,
      lastBy: m.lastBy || null,
    };
  };

  r.get('/', ah(async (_req, res) => res.json(await status())));

  r.get('/log', ah(async (_req, res) => {
    res.json({ items: await db.collection('publishLog').find({}, { sort: { at: -1 }, limit: 30 }) });
  }));

  r.post('/', ah(async (req, res) => {
    if (running) throw new HttpError(409, 'A publish is already running. Please wait a moment.');
    running = true;
    try {
      const [blogs, gallery, jobs, pages, redirects, waiting] = await Promise.all([
        db.collection('blogs').find({}),
        db.collection('gallery').find({}),
        db.collection('jobs').find({}),
        db.collection('pages').find({}),
        db.collection('redirects').find({}),
        media.find({ published: false }),
      ]);
      const existing = {
        vercelJson: await github.getText('vercel.json'),
        sitemapXml: await github.getText('public/sitemap.xml'),
      };
      const files = buildSiteFiles({ blogs, gallery, jobs, pages, redirects, existing });
      for (const m of waiting) files[m.path] = m.data;

      const m = (await meta.findOne({ _id: 'publish' })) || { pending: [] };
      const lines = (m.pending || []).map((p) => `- ${p.text}`).slice(0, 40);
      const message = `Admin panel: website update\n\n${lines.join('\n') || '- Content refresh'}\n\nPublished by ${req.admin.email}`;
      const result = await github.commit(files, message);

      const now = new Date();
      for (const w of waiting) await media.updateOne({ _id: w._id }, { published: true, publishedAt: now });
      // Images published more than a week ago are on the website now; free the space.
      const old = await media.find({ published: true }, { projection: { data: 0 } });
      for (const o of old) if (now - new Date(o.publishedAt) > 7 * 86400000) await media.deleteOne({ _id: o._id });

      const record = { lastPublishedAt: now.toISOString(), lastCommit: result.sha, lastBy: req.admin.email, pending: [] };
      if (await meta.findOne({ _id: 'publish' })) await meta.updateOne({ _id: 'publish' }, record);
      else await meta.insertOne({ _id: 'publish', ...record });
      await db.collection('publishLog').insertOne({
        _id: newId(), at: now, by: req.admin.email, commit: result.sha, changed: result.changed,
        changes: (m.pending || []).map((p) => p.text), images: waiting.length,
      });
      res.json({ ok: true, changed: result.changed, commit: result.sha, ...(await status()) });
    } finally {
      running = false;
    }
  }));

  return r;
}
