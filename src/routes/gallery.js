// Gallery photos for tescostructures.com/gallery/.
// Uploads are converted to a 1920px WebP plus a 900px thumbnail, like the
// photos already on the site, and go live with the next publish.
import { Router } from 'express';
import { ah, bad, notFound, newId, str, bool, slugify, markChanged } from '../util.js';
import { checkImage, toWebp, saveMedia } from '../images.js';

export const GALLERY_CATEGORIES = ['Tensile Structure', 'Car Parking', 'Car Porch', 'Entrance Canopy', 'Landscape Shade', 'Rooftop Structure', 'PEB Building', 'Roofing', 'Civil Construction'];

export function galleryRoutes({ db, upload }) {
  const r = Router();
  const col = db.collection('gallery');

  r.get('/', ah(async (_req, res) => {
    res.json({ items: await col.find({}, { sort: { order: 1 } }), categories: GALLERY_CATEGORIES });
  }));

  // One photo per request; the admin panel sends several in a row.
  r.post('/', upload.single('photo'), ah(async (req, res) => {
    checkImage(req.file);
    const title = str(req.body.title, 120) || req.file.originalname.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
    let base = slugify(req.body.title || title) || 'project-photo';
    const used = new Set((await col.find({})).map((p) => p.file));
    let file = base;
    for (let n = 2; used.has(file); n++) file = `${base}-${n}`;

    const full = await toWebp(req.file.buffer, { width: 1920, quality: 84 });
    const thumb = await toWebp(req.file.buffer, { width: 900, quality: 80 });
    await saveMedia(db, `public/images/gallery/${file}.webp`, full.data);
    await saveMedia(db, `public/images/gallery/${file}-thumb.webp`, thumb.data);

    const first = await col.find({}, { sort: { order: 1 }, limit: 1 });
    const doc = {
      _id: newId(),
      file,
      title,
      category: str(req.body.category, 60) || 'Tensile Structure',
      alt: str(req.body.alt, 200) || title,
      width: full.width,
      height: full.height,
      visible: true,
      order: bool(req.body.first) ? (first[0]?.order ?? 1) - 1 : Date.now(),
      createdAt: new Date(),
    };
    await col.insertOne(doc);
    // keep orders small and tidy
    const all = await col.find({}, { sort: { order: 1 } });
    for (const [i, p] of all.entries()) if (p.order !== i + 1) await col.updateOne({ _id: p._id }, { order: i + 1 });
    await markChanged(db, `Added gallery photo: ${title}`);
    res.status(201).json(await col.findOne({ _id: doc._id }));
  }));

  r.put('/:id', ah(async (req, res) => {
    const cur = await col.findOne({ _id: req.params.id });
    if (!cur) throw notFound('Photo');
    const set = {
      title: str(req.body.title ?? cur.title, 120),
      category: str(req.body.category ?? cur.category, 60),
      alt: str(req.body.alt ?? cur.alt, 200),
      visible: bool(req.body.visible, cur.visible),
      updatedAt: new Date(),
    };
    if (!set.title) throw bad('Photo title is required');
    if (!set.alt) set.alt = set.title;

    // Until a photo is published, its file name follows its title (better for image SEO).
    const media = db.collection('media');
    const fullPath = (f) => `public/images/gallery/${f}.webp`;
    const thumbPath = (f) => `public/images/gallery/${f}-thumb.webp`;
    if (set.title !== cur.title && (await media.findOne({ path: fullPath(cur.file), published: false }))) {
      const base = slugify(set.title) || cur.file;
      const used = new Set((await col.find({})).filter((p) => p._id !== cur._id).map((p) => p.file));
      let file = base;
      for (let n = 2; used.has(file); n++) file = `${base}-${n}`;
      if (file !== cur.file) {
        for (const [from, to] of [[fullPath(cur.file), fullPath(file)], [thumbPath(cur.file), thumbPath(file)]]) {
          const m = await media.findOne({ path: from, published: false });
          if (m) { await media.deleteMany({ path: to, published: false }); await media.updateOne({ _id: m._id }, { path: to }); }
        }
        set.file = file;
      }
    }
    const doc = await col.updateOne({ _id: cur._id }, set);
    await markChanged(db, `${set.visible === cur.visible ? 'Edited' : set.visible ? 'Showed' : 'Hid'} gallery photo: ${doc.title}`);
    res.json(doc);
  }));

  r.delete('/:id', ah(async (req, res) => {
    const cur = await col.findOne({ _id: req.params.id });
    if (!cur) throw notFound('Photo');
    await col.deleteOne({ _id: cur._id });
    await db.collection('media').deleteMany({ path: { $in: [`public/images/gallery/${cur.file}.webp`, `public/images/gallery/${cur.file}-thumb.webp`] }, published: false });
    await markChanged(db, `Removed gallery photo: ${cur.title}`);
    res.json({ ok: true });
  }));

  r.post('/reorder', ah(async (req, res) => {
    const ids = Array.isArray(req.body.ids) ? req.body.ids : [];
    for (const [i, id] of ids.entries()) await col.updateOne({ _id: String(id) }, { order: i + 1 });
    await markChanged(db, 'Changed the order of gallery photos');
    res.json({ ok: true });
  }));

  return r;
}
