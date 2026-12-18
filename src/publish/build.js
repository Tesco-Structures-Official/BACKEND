// Turns the admin data into the files the website is built from.
// Pure functions (no database or network), so they are easy to test.
import { SITE } from '../util.js';

// Pages that are prerendered to static HTML and use trailing-slash URLs.
export const STATIC_PAGES = [
  '/',
  '/peb-contractors-in-chennai',
  '/tensile-roofing-chennai',
  '/civil-construction-services',
  '/architectural-design-structural-consultancy-chennai',
  '/roofing-solutions-chennai',
  '/about-us',
  '/careers',
  '/gallery',
];
// Pages without a trailing slash that are prerendered once they have SEO tags.
export const OPTIONAL_PAGES = ['/blog', '/contact'];

const BLOG_FIELDS = ['id', 'category', 'slug', 'title', 'desc', 'date', 'image', 'innerImage', 'metaTitle', 'metaDescription', 'canonical', 'schemas', 'html', 'link'];

const json = (v) => JSON.stringify(v, null, 2) + '\n';
const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
const isEmpty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

export function publishedBlogs(blogs) {
  return blogs.filter((b) => b.status === 'published').sort(byOrder);
}

export function blogsJson(blogs) {
  return json(publishedBlogs(blogs).map((b) => {
    const out = {};
    for (const f of BLOG_FIELDS) if (!isEmpty(b[f])) out[f] = b[f];
    return out;
  }));
}

export function galleryJson(photos) {
  return json(photos.filter((p) => p.visible).sort(byOrder).map((p) => ({
    file: p.file, title: p.title, category: p.category, alt: p.alt, width: p.width, height: p.height,
  })));
}

export function jobsJson(jobs) {
  return json(jobs.filter((j) => j.isOpen).sort(byOrder).map((j) => ({
    id: j.jobId, title: j.title, category: j.category, location: j.location, type: j.type,
    desc: j.desc, icon: j.icon, iconColor: j.iconColor,
  })));
}

const SEO_FIELDS = ['title', 'description', 'ogImage'];

export function seoJson(pages) {
  const out = {};
  for (const p of [...pages].sort(byOrder)) {
    if (!p.title || !p.description) continue; // a page is only overridden once both are set
    const entry = {};
    for (const f of SEO_FIELDS) if (p[f]) entry[f] = p[f];
    out[p.path] = entry;
  }
  return json(out);
}

// Every URL that gets a /x/ -> /x/index.html rewrite and an automatic /x -> /x/ redirect.
export function slashPaths(blogs) {
  const pages = STATIC_PAGES.filter((p) => p !== '/').map((p) => `${p}/`);
  const posts = publishedBlogs(blogs).filter((b) => b.slug).map((b) => `/blog/${b.slug}/`);
  return [...pages, ...posts];
}

// Optional pages that will be prerendered (they have both a title and a description).
export function prerenderedOptional(pages) {
  const set = new Set(pages.filter((p) => p.title && p.description).map((p) => p.path));
  return OPTIONAL_PAGES.filter((p) => set.has(p));
}

export function vercelJson(existingText, { redirects, blogs, pages }) {
  const base = existingText ? JSON.parse(existingText) : {};
  const manual = [...redirects].sort(byOrder).map((r) => ({ source: r.source, destination: r.destination, statusCode: r.statusCode || 301 }));
  const taken = new Set(manual.map((r) => r.source));
  const auto = slashPaths(blogs)
    .map((p) => ({ source: p.slice(0, -1), destination: p, statusCode: 301 }))
    .filter((r) => !taken.has(r.source));
  const rewrites = [
    ...slashPaths(blogs).map((p) => ({ source: p, destination: `${p}index.html` })),
    ...prerenderedOptional(pages).map((p) => ({ source: p, destination: `${p}/index.html` })),
    { source: '/admin', destination: '/admin/index.html' },
    { source: '/admin/(.*)', destination: '/admin/index.html' },
    { source: '/(.*)', destination: '/app.html' },
  ];
  return json({ ...base, redirects: [...manual, ...auto], rewrites });
}

const BLOG_SECTION_START = /\n?[ \t]*<!-- ===== Blog posts[\s\S]*?(?=\n[ \t]*<!-- ===== Other)/;

// Rewrites the blog entries of sitemap.xml and keeps every other entry as it is.
export function sitemapXml(existingText, blogs) {
  const posts = publishedBlogs(blogs).filter((b) => b.slug);
  const group = (b) => (/peb/i.test(b.category) ? 'PEB' : 'Tensile / Roofing');
  const sections = [];
  for (const name of ['Tensile / Roofing', 'PEB']) {
    const list = posts.filter((b) => group(b) === name);
    if (!list.length) continue;
    sections.push(`  <!-- ===== Blog posts — ${name} ===== -->`);
    for (const b of list) {
      sections.push('  <url>', `    <loc>${SITE}/blog/${b.slug}/</loc>`, `    <lastmod>${b.lastmod}</lastmod>`, '    <priority>0.6</priority>', '  </url>');
    }
    sections.push('');
  }
  const block = '\n' + sections.join('\n');
  const nl = existingText.includes('\r\n') ? '\r\n' : '\n';
  const text = existingText.replace(/\r\n/g, '\n');
  if (!BLOG_SECTION_START.test(text)) throw new Error('sitemap.xml: blog section not found');
  return text.replace(BLOG_SECTION_START, block).replace(/\n/g, nl);
}

export function buildSiteFiles({ blogs, gallery, jobs, pages, redirects, existing }) {
  const sitemap = sitemapXml(existing.sitemapXml, blogs);
  return {
    'src/data/cms/blogs.json': blogsJson(blogs),
    'src/data/cms/gallery.json': galleryJson(gallery),
    'src/data/cms/jobs.json': jobsJson(jobs),
    'src/data/cms/seo.json': seoJson(pages),
    'vercel.json': vercelJson(existing.vercelJson, { redirects, blogs, pages }),
    'public/sitemap.xml': sitemap,
    'sitemap.xml': sitemap,
  };
}
