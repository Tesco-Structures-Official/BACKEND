import fs from 'node:fs';
import path from 'node:path';
import { newId, isoDay } from './util.js';
import { STATIC_PAGES, OPTIONAL_PAGES } from './publish/build.js';
import { JOB_CATEGORIES } from './routes/jobs.js';

export const PAGE_NAMES = {
  '/': 'Home',
  '/peb-contractors-in-chennai/': 'PEB Contractors',
  '/tensile-roofing-chennai/': 'Tensile Roofing',
  '/civil-construction-services/': 'Civil Construction',
  '/architectural-design-structural-consultancy-chennai/': 'Architectural Design',
  '/roofing-solutions-chennai/': 'Roofing Solutions',
  '/about-us/': 'About Us',
  '/careers/': 'Careers',
  '/gallery/': 'Gallery',
  '/blog': 'Blog listing',
  '/contact': 'Contact',
};

const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8');

// Imports the website's current content. Safe to run more than once.
export async function seedFromFrontend(db, dir) {
  const report = {};
  // Adds only what is missing, matched on each item's own key, so it is safe to run again
  // (also after an earlier run stopped half way). Items already there are never changed.
  const fill = async (name, key, docs) => {
    const col = db.collection(name);
    const have = new Set((await col.find({})).map((d) => String(d[key])));
    let added = 0;
    for (const d of docs) {
      if (have.has(String(d[key]))) continue;
      await col.insertOne(d);
      have.add(String(d[key]));
      added++;
    }
    report[name] = `${added} imported${docs.length - added ? `, ${docs.length - added} already there` : ''}`;
  };
  const now = new Date();

  // Blogs (+ lastmod dates from the sitemap)
  const sitemap = read(dir, 'public/sitemap.xml');
  const lastmods = {};
  for (const m of sitemap.matchAll(/<loc>[^<]*\/blog\/([^/<]+)\/<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)) lastmods[m[1]] = m[2];
  const blogs = JSON.parse(read(dir, 'src/data/cms/blogs.json'));
  await fill('blogs', 'id', blogs.map((b, i) => ({
    _id: newId(),
    ...b,
    slug: b.slug || '',
    schemas: b.schemas || [],
    html: b.html || '',
    link: b.link || '',
    status: 'published',
    publishedSlug: b.slug || '',
    order: i + 1,
    lastmod: lastmods[b.slug] || isoDay(),
    createdAt: now,
    updatedAt: now,
  })));

  const gallery = JSON.parse(read(dir, 'src/data/cms/gallery.json'));
  await fill('gallery', 'file', gallery.map((p, i) => ({ _id: newId(), ...p, visible: true, order: i + 1, createdAt: now })));

  const jobs = JSON.parse(read(dir, 'src/data/cms/jobs.json'));
  await fill('jobs', 'jobId', jobs.map((j, i) => ({
    _id: newId(), jobId: j.id, title: j.title, category: j.category, location: j.location, type: j.type,
    desc: j.desc, ...(JOB_CATEGORIES[j.category] || { icon: j.icon, iconColor: j.iconColor }), isOpen: true, order: i + 1, createdAt: now,
  })));

  const seo = JSON.parse(read(dir, 'src/data/cms/seo.json'));
  const pagePaths = [...STATIC_PAGES.map((p) => (p === '/' ? '/' : `${p}/`)), ...OPTIONAL_PAGES];
  await fill('pages', 'path', pagePaths.map((p, i) => ({
    _id: newId(), path: p, name: PAGE_NAMES[p] || p, optional: OPTIONAL_PAGES.includes(p),
    title: seo[p]?.title || '', description: seo[p]?.description || '', ogImage: seo[p]?.ogImage || '',
    order: i + 1, updatedAt: now,
  })));

  // Redirects: everything except the automatic /page -> /page/ ones, which are
  // generated on publish for every page and blog.
  const vercel = JSON.parse(read(dir, 'vercel.json'));
  const isAuto = (r) => r.destination === `${r.source}/` && (pagePaths.includes(r.destination) || /^\/blog\/[^/]+\/$/.test(r.destination));
  await fill('redirects', 'source', (vercel.redirects || []).filter((r) => !isAuto(r)).map((r, i) => ({
    _id: newId(), source: r.source, destination: r.destination, statusCode: r.statusCode || 301, order: i + 1, createdAt: now,
  })));

  return report;
}
