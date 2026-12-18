// Blog posts. The website reads them from src/data/cms/blogs.json on publish.
import { Router } from 'express';
import { ah, bad, notFound, newId, str, SLUG_RE, SITE, displayDate, isoDay, markChanged } from '../util.js';

export const BLOG_CATEGORIES = ['PEB Structures', 'Tensile Structures', 'Roofing', 'Civil Engineering'];

function parseSchemas(value) {
  if (value === undefined || value === null || value === '') return [];
  let v = value;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { throw bad('Schema is not valid JSON. Paste the JSON-LD objects (without <script> tags).'); }
  }
  if (!Array.isArray(v)) v = [v];
  if (!v.every((s) => s && typeof s === 'object' && !Array.isArray(s))) throw bad('Each schema must be a JSON object');
  return v;
}

function clean(b, cur = {}) {
  const pick = (k, max) => str(b[k] !== undefined ? b[k] : cur[k], max);
  const out = {
    title: pick('title', 200),
    slug: pick('slug', 100),
    category: pick('category', 60),
    desc: pick('desc', 400),
    date: pick('date', 40) || displayDate(),
    image: pick('image', 300),
    innerImage: pick('innerImage', 300),
    metaTitle: pick('metaTitle', 120),
    metaDescription: pick('metaDescription', 300),
    canonical: pick('canonical', 300),
    html: b.html !== undefined ? String(b.html).slice(0, 400000) : cur.html || '',
    link: pick('link', 300),
    schemas: b.schemas !== undefined ? parseSchemas(b.schemas) : cur.schemas || [],
    status: ['published', 'draft'].includes(b.status) ? b.status : cur.status || 'draft',
  };
  if (!out.title) throw bad('Blog title is required');
  if (!out.category) throw bad('Choose a category');
  if (!out.link) {
    if (!SLUG_RE.test(out.slug)) throw bad('Page URL may only use lowercase letters, numbers and single hyphens (e.g. tensile-car-parking-shed)');
    if (!out.canonical) out.canonical = `${SITE}/blog/${out.slug}/`;
    if (!/^https:\/\/www\.tescostructures\.com\//.test(out.canonical)) throw bad('Canonical URL must start with https://www.tescostructures.com/');
    if (out.status === 'published') {
      if (!out.html.trim()) throw bad('Write the article before publishing');
      if (!out.image) throw bad('Add a blog card image before publishing');
    }
  } else {
    out.slug = '';
  }
  return out;
}

const summary = ({ html, schemas, ...rest }) => ({ ...rest, words: String(html || '').replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length, schemaCount: (schemas || []).length });

export function blogRoutes({ db }) {
  const r = Router();
  const col = db.collection('blogs');

  const slugTaken = async (slug, exceptId) => {
    if (!slug) return false;
    const other = await col.findOne({ slug });
    return other && other._id !== exceptId;
  };

  r.get('/', ah(async (_req, res) => {
    const items = await col.find({}, { sort: { order: 1 } });
    res.json({ items: items.map(summary), categories: BLOG_CATEGORIES });
  }));

  r.get('/:id', ah(async (req, res) => {
    const doc = await col.findOne({ _id: req.params.id });
    if (!doc) throw notFound('Blog');
    res.json(doc);
  }));

  r.post('/', ah(async (req, res) => {
    const data = clean(req.body);
    if (await slugTaken(data.slug)) throw bad('Another blog already uses this page URL');
    const all = await col.find({});
    const doc = {
      _id: newId(),
      id: Math.max(300, ...all.map((b) => Number(b.id) || 0)) + 1,
      ...data,
      order: Math.min(0, ...all.map((b) => b.order ?? 0)) - 1, // new posts go first
      lastmod: isoDay(),
      publishedSlug: data.status === 'published' ? data.slug : '',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await col.insertOne(doc);
    await markChanged(db, `${data.status === 'published' ? 'Published' : 'Drafted'} blog: ${data.title}`);
    res.status(201).json(doc);
  }));

  r.put('/:id', ah(async (req, res) => {
    const cur = await col.findOne({ _id: req.params.id });
    if (!cur) throw notFound('Blog');
    const data = clean(req.body, cur);
    if (await slugTaken(data.slug, cur._id)) throw bad('Another blog already uses this page URL');

    // A live post whose URL changes keeps its old links working through 301 redirects.
    const oldSlug = cur.publishedSlug || (cur.status === 'published' ? cur.slug : '');
    if (oldSlug && data.slug && oldSlug !== data.slug) {
      const redirects = db.collection('redirects');
      const to = `/blog/${data.slug}/`;
      const last = await redirects.find({}, { sort: { order: -1 }, limit: 1 });
      let order = (last[0]?.order ?? 0);
      for (const source of [`/blog/${oldSlug}/`, `/blog/${oldSlug}`]) {
        const existing = await redirects.findOne({ source });
        if (existing) await redirects.updateOne({ _id: existing._id }, { destination: to });
        else await redirects.insertOne({ _id: newId(), source, destination: to, statusCode: 301, order: ++order, createdAt: new Date() });
      }
    }
    const doc = await col.updateOne({ _id: cur._id }, {
      ...data,
      lastmod: isoDay(),
      publishedSlug: data.status === 'published' ? data.slug : cur.publishedSlug || '',
      updatedAt: new Date(),
    });
    await markChanged(db, `Updated blog: ${doc.title}`);
    res.json(doc);
  }));

  r.delete('/:id', ah(async (req, res) => {
    const cur = await col.findOne({ _id: req.params.id });
    if (!cur) throw notFound('Blog');
    await col.deleteOne({ _id: cur._id });
    await markChanged(db, `Deleted blog: ${cur.title}`);
    res.json({ ok: true });
  }));

  r.post('/reorder', ah(async (req, res) => {
    const ids = Array.isArray(req.body.ids) ? req.body.ids : [];
    for (const [i, id] of ids.entries()) await col.updateOne({ _id: String(id) }, { order: i + 1 });
    await markChanged(db, 'Changed the order of blogs');
    res.json({ ok: true });
  }));

  return r;
}
