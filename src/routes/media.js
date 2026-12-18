// Images waiting to be published, and blog image uploads.
import { Router } from 'express';
import { ah, bad, notFound, SLUG_RE } from '../util.js';
import { checkImage, toWebp, saveMedia, sitePath } from '../images.js';

const RECENT_MS = 3 * 60 * 60 * 1000; // published images stay previewable while Vercel deploys

// Public: lets the admin panel show an image before it is on the website.
export function mediaPublicRoutes({ db }) {
  const r = Router();
  r.get('/:id', ah(async (req, res) => {
    const doc = await db.collection('media').findOne({ _id: req.params.id });
    if (!doc) throw notFound('Image');
    res.setHeader('Content-Type', doc.contentType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.send(doc.data);
  }));
  return r;
}

export function mediaAdminRoutes({ db, upload }) {
  const r = Router();

  // { "/images/gallery/x.webp": "/api/media/<id>", ... } for images not live yet.
  r.get('/pending', ah(async (_req, res) => {
    const docs = await db.collection('media').find({}, { projection: { data: 0 } });
    const map = {};
    for (const d of docs) {
      if (!d.published || Date.now() - new Date(d.publishedAt).getTime() < RECENT_MS) map[sitePath(d.path)] = `/api/media/${d._id}`;
    }
    res.json(map);
  }));

  // Blog images: kind = card (listing thumbnail) or banner (header image).
  r.post('/blog-image', upload.single('image'), ah(async (req, res) => {
    checkImage(req.file);
    const slug = String(req.body.slug || '');
    if (!SLUG_RE.test(slug)) throw bad('Set the page URL of the blog before uploading images');
    const kind = req.body.kind === 'banner' ? 'inner' : 'outer';
    const img = await toWebp(req.file.buffer, { width: kind === 'inner' ? 1920 : 1200, quality: 82 });
    const repoPath = `public/images/blog-${slug}-${kind}.webp`;
    const doc = await saveMedia(db, repoPath, img.data);
    res.status(201).json({ path: sitePath(repoPath), preview: `/api/media/${doc._id}`, width: img.width, height: img.height });
  }));

  // Images inside the article text.
  r.post('/content-image', upload.single('image'), ah(async (req, res) => {
    checkImage(req.file);
    const slug = SLUG_RE.test(String(req.body.slug || '')) ? req.body.slug : 'blog';
    const img = await toWebp(req.file.buffer, { width: 1400, quality: 82 });
    const repoPath = `public/images/blog-content/${slug}-${Date.now().toString(36)}.webp`;
    const doc = await saveMedia(db, repoPath, img.data);
    res.status(201).json({ path: sitePath(repoPath), preview: `/api/media/${doc._id}`, width: img.width, height: img.height });
  }));

  return r;
}
