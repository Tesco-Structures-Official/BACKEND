// End-to-end tests of the API on the in-memory database, with GitHub faked.
// Run: npm test   (FRONTEND_DIR points at the website folder for seeding)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { createMemoryDb } from '../src/db/memory.js';
import { ensureAdmin } from '../src/auth.js';
import { createApp } from '../src/app.js';
import { seedFromFrontend } from '../src/seed.js';

const FE = process.env.FRONTEND_DIR || path.resolve('..', 'Frontend');
const env = { JWT_SECRET: 'test-secret-test-secret-123', ADMIN_EMAIL: 'admin@tescostructures.com', ADMIN_PASSWORD: 'Str0ngPass!', CORS_ORIGINS: 'https://www.tescostructures.com' };

// Fake GitHub: serves the website's files and records commits.
const repo = {
  'vercel.json': fs.readFileSync(path.join(FE, 'vercel.json'), 'utf8'),
  'public/sitemap.xml': fs.readFileSync(path.join(FE, 'public/sitemap.xml'), 'utf8'),
};
const commits = [];
const github = {
  configured: true,
  async getText(p) { return repo[p]; },
  async commit(files, message) { commits.push({ files, message }); return { sha: `sha${commits.length}`, changed: true }; },
};

let server, base, token;
const call = async (method, url, body, { auth = true, form } = {}) => {
  const headers = {};
  if (auth) headers.Authorization = `Bearer ${token}`;
  if (body && !form) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + url, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data, headers: res.headers };
};
const photo = async (w = 2400, h = 1600) => sharp({ create: { width: w, height: h, channels: 3, background: '#6a8' } }).jpeg().toBuffer();

before(async () => {
  const db = createMemoryDb();
  await ensureAdmin(db, env);
  await seedFromFrontend(db, FE);
  const app = createApp({ db, env, github });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('sign in: wrong password refused, right one gives a token', async () => {
  assert.equal((await call('POST', '/api/auth/login', { email: env.ADMIN_EMAIL, password: 'nope' }, { auth: false })).status, 401);
  const ok = await call('POST', '/api/auth/login', { email: 'ADMIN@tescostructures.com', password: env.ADMIN_PASSWORD }, { auth: false });
  assert.equal(ok.status, 200);
  token = ok.data.token;
  assert.equal((await call('GET', '/api/admin/dashboard', null, { auth: false })).status, 401);
  assert.equal((await call('GET', '/api/auth/me')).data.email, env.ADMIN_EMAIL);
});

test('website forms are saved as enquiries and applications', async () => {
  const e = await call('POST', '/api/public/enquiry', { name: 'Ravi', phone: '9876543210', email: 'ravi@example.com', service: 'tensile', location: 'Chennai', message: 'Car parking shed', source: 'estimate', page: '/tensile-roofing-chennai/' }, { auth: false });
  assert.equal(e.status, 201);
  assert.equal((await call('POST', '/api/public/enquiry', { name: '', phone: '1' }, { auth: false })).status, 400);
  assert.equal((await call('POST', '/api/public/enquiry', { name: 'Bot', phone: '1', botcheck: 'on' }, { auth: false })).status, 200);
  const a = await call('POST', '/api/public/application', { name: 'Divya', phone: '9000000000', email: 'divya@example.com', service: 'Sales Coordinator', experience: '2 years' }, { auth: false });
  assert.equal(a.status, 201);

  const list = await call('GET', '/api/admin/enquiries');
  assert.equal(list.data.items.length, 1, 'bot submission is not stored');
  assert.equal(list.data.items[0].serviceLabel, 'Tensile Roofing');
  const id = list.data.items[0]._id;
  assert.equal((await call('PATCH', `/api/admin/enquiries/${id}`, { status: 'quoted', notes: 'Sent quote' })).data.status, 'quoted');
  assert.equal((await call('PATCH', `/api/admin/enquiries/${id}`, { status: 'maybe' })).status, 400);
  assert.equal((await call('GET', '/api/admin/enquiries?status=new')).data.items.length, 0);
  assert.equal((await call('GET', '/api/admin/enquiries?q=parking')).data.items.length, 1);
  const csv = await call('GET', '/api/admin/enquiries/export.csv');
  assert.match(csv.data.toString(), /Ravi,9876543210/);

  const apps = await call('GET', '/api/admin/applications');
  assert.equal(apps.data.items[0].role, 'Sales Coordinator');
  const jobs = await call('GET', '/api/admin/jobs');
  assert.equal(jobs.data.items.find((j) => j.title === 'Sales Coordinator').applications, 1);
});

test('resume upload, validation, download and duplicate protection', async () => {
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(2000, 32), Buffer.from('\n%%EOF')]);
  const form = (file, type, name, extra = {}) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ name: 'Karthik', phone: '9888877777', email: 'karthik@example.com', service: 'Business Development Manager', experience: '3 years', ...extra })) f.append(k, v);
    if (file) f.append('resume', new Blob([file], { type }), name);
    return f;
  };
  const ok = await call('POST', '/api/public/application', null, { auth: false, form: form(pdf, 'application/pdf', 'Karthik CV.pdf') });
  assert.equal(ok.status, 201);
  assert.equal((await call('POST', '/api/public/application', null, { auth: false, form: form(Buffer.from('MZ'), 'application/x-msdownload', 'cv.exe', { phone: '9000000001' }) })).status, 400);
  assert.equal((await call('POST', '/api/public/application', null, { auth: false, form: form(Buffer.alloc(5 * 1024 * 1024 + 10), 'application/pdf', 'big.pdf', { phone: '9000000002' }) })).status, 400);

  const again = await call('POST', '/api/public/application', null, { auth: false, form: form(pdf, 'application/pdf', 'Karthik CV.pdf') });
  assert.equal(again.data.duplicate, true, 'same applicant + role within 10 min stored once');

  const apps = (await call('GET', '/api/admin/applications?q=karthik')).data.items;
  assert.equal(apps.length, 1);
  assert.equal(apps[0].resume.filename, 'Karthik CV.pdf');
  assert.equal((await call('GET', `/api/admin/applications/${apps[0]._id}/resume`, null, { auth: false })).status, 401, 'resumes need sign-in');
  const dl = await call('GET', `/api/admin/applications/${apps[0]._id}/resume`);
  assert.equal(dl.status, 200);
  assert.ok(dl.data.equals(pdf), 'downloaded file is byte-identical');
  assert.match(dl.headers.get('content-disposition'), /attachment/);
  assert.match((await call('GET', '/api/admin/applications/export.csv')).data.toString(), /Karthik CV\.pdf/);

  const e1 = await call('POST', '/api/public/enquiry', { name: 'Dup', phone: '9111122222', message: 'Same message' }, { auth: false });
  const e2 = await call('POST', '/api/public/enquiry', { name: 'Dup', phone: '9111122222', message: 'Same message' }, { auth: false });
  assert.equal(e1.status, 201);
  assert.equal(e2.data.duplicate, true);
  const e3 = await call('POST', '/api/public/enquiry', { name: 'Dup', phone: '9111122222', message: 'A different question' }, { auth: false });
  assert.equal(e3.status, 201, 'a different message is a new enquiry');
  assert.equal((await call('POST', '/api/public/enquiry', { name: 'X', email: 'not-an-email' }, { auth: false })).status, 400);

  await call('DELETE', `/api/admin/applications/${apps[0]._id}`);
  assert.equal((await call('GET', `/api/admin/applications/${apps[0]._id}/resume`)).status, 404, 'resume deleted with its application');
  for (const x of (await call('GET', '/api/admin/enquiries?q=Dup')).data.items) await call('DELETE', `/api/admin/enquiries/${x._id}`);
});

test('dashboard counts', async () => {
  const d = (await call('GET', '/api/admin/dashboard')).data;
  assert.equal(d.blogs.published, 23);
  assert.equal(d.gallery.visible, 6);
  assert.equal(d.seo.redirects, 91);
  assert.equal(d.seo.pagesComplete, 9);
  assert.equal(d.seo.pagesTotal, 11);
  assert.equal(d.applications.new, 1);
});

test('blogs: create draft, validation, publish, rename keeps old URL working', async () => {
  assert.equal((await call('POST', '/api/admin/blogs', { title: 'X', category: 'Tensile Structures', slug: 'Bad Slug' })).status, 400);
  assert.equal((await call('POST', '/api/admin/blogs', { title: 'X', category: 'PEB Structures', slug: 'peb-builders-in-chennai' })).status, 400, 'slug taken');
  const draft = await call('POST', '/api/admin/blogs', { title: 'Tensile Shade for Schools', category: 'Tensile Structures', slug: 'tensile-shade-for-schools', desc: 'Short summary', status: 'draft' });
  assert.equal(draft.status, 201);
  assert.equal(draft.data.canonical, 'https://www.tescostructures.com/blog/tensile-shade-for-schools/');
  const id = draft.data._id;
  assert.equal((await call('PUT', `/api/admin/blogs/${id}`, { status: 'published' })).status, 400, 'needs article and image');
  assert.equal((await call('PUT', `/api/admin/blogs/${id}`, { schemas: '{not json' })).status, 400);

  const form = new FormData();
  form.append('slug', 'tensile-shade-for-schools');
  form.append('kind', 'card');
  form.append('image', new Blob([await photo()], { type: 'image/jpeg' }), 'card.jpg');
  const up = await call('POST', '/api/admin/media/blog-image', null, { form });
  assert.equal(up.status, 201);
  assert.equal(up.data.path, '/images/blog-tensile-shade-for-schools-outer.webp');
  assert.equal(up.data.width, 1200);

  const pub = await call('PUT', `/api/admin/blogs/${id}`, { status: 'published', image: up.data.path, html: '<p>Hello</p>', schemas: '[{"@context":"https://schema.org","@type":"Article"}]' });
  assert.equal(pub.status, 200);
  assert.equal(pub.data.schemas.length, 1);

  const renamed = await call('PUT', `/api/admin/blogs/${id}`, { slug: 'tensile-shade-structures-for-schools', canonical: 'https://www.tescostructures.com/blog/tensile-shade-structures-for-schools/' });
  assert.equal(renamed.status, 200);
  const red = await call('GET', '/api/admin/seo/redirects');
  const r = red.data.items.find((x) => x.source === '/blog/tensile-shade-for-schools/');
  assert.equal(r.destination, '/blog/tensile-shade-structures-for-schools/');
  assert.ok(red.data.automatic.some((x) => x.source === '/blog/tensile-shade-structures-for-schools'));

  const list = await call('GET', '/api/admin/blogs');
  assert.equal(list.data.items[0]._id, id, 'new post listed first');
  assert.equal(list.data.items[0].html, undefined, 'list leaves out article text');
});

test('gallery: upload makes full + thumbnail WebP, edit, hide, reorder, preview', async () => {
  const form = new FormData();
  form.append('title', 'Warehouse PEB Shed');
  form.append('category', 'PEB Building');
  form.append('photo', new Blob([await photo(3000, 2000)], { type: 'image/jpeg' }), 'IMG_2041.jpg');
  const up = await call('POST', '/api/admin/gallery', null, { form });
  assert.equal(up.status, 201);
  assert.equal(up.data.file, 'warehouse-peb-shed');
  assert.deepEqual([up.data.width, up.data.height], [1920, 1280]);

  const bad = new FormData();
  bad.append('photo', new Blob(['hello'], { type: 'text/plain' }), 'x.txt');
  assert.equal((await call('POST', '/api/admin/gallery', null, { form: bad })).status, 400);

  const pending = (await call('GET', '/api/admin/media/pending')).data;
  const thumbUrl = pending['/images/gallery/warehouse-peb-shed-thumb.webp'];
  assert.ok(thumbUrl);
  const img = await call('GET', thumbUrl, null, { auth: false });
  assert.equal(img.headers.get('content-type'), 'image/webp');
  assert.equal((await sharp(img.data).metadata()).width, 900);

  // A photo uploaded as IMG_1234.jpg takes its file name from the title given before publishing.
  const raw = new FormData();
  raw.append('photo', new Blob([await photo(1200, 800)], { type: 'image/jpeg' }), 'IMG_1234.jpg');
  const r1 = await call('POST', '/api/admin/gallery', null, { form: raw });
  assert.equal(r1.data.file, 'img-1234');
  const renamed = await call('PUT', `/api/admin/gallery/${r1.data._id}`, { title: 'Tensile Walkway Canopy' });
  assert.equal(renamed.data.file, 'tensile-walkway-canopy');
  const pend = (await call('GET', '/api/admin/media/pending')).data;
  assert.ok(pend['/images/gallery/tensile-walkway-canopy-thumb.webp'] && !pend['/images/gallery/img-1234.webp']);
  await call('DELETE', `/api/admin/gallery/${r1.data._id}`);
  assert.ok(!(await call('GET', '/api/admin/media/pending')).data['/images/gallery/tensile-walkway-canopy.webp'], 'deleting removes its waiting images');
  const published = (await call('GET', '/api/admin/gallery')).data.items.find((p) => p.file === 'tensile-stadium-grandstand-roof');
  assert.equal((await call('PUT', `/api/admin/gallery/${published._id}`, { title: 'Stadium Roof' })).data.file, 'tensile-stadium-grandstand-roof', 'live photos keep their file');
  await call('PUT', `/api/admin/gallery/${published._id}`, { title: published.title });

  const items = (await call('GET', '/api/admin/gallery')).data.items;
  assert.equal(items.length, 7);
  const hid = await call('PUT', `/api/admin/gallery/${items[0]._id}`, { visible: false });
  assert.equal(hid.data.visible, false);
  const ids = items.map((p) => p._id).reverse();
  await call('POST', '/api/admin/gallery/reorder', { ids });
  assert.equal((await call('GET', '/api/admin/gallery')).data.items[0]._id, ids[0]);
});

test('jobs and page SEO', async () => {
  assert.equal((await call('POST', '/api/admin/jobs', { title: 'Site Engineer', category: 'Sales', location: 'Chennai', desc: 'x' })).status, 400);
  const j = await call('POST', '/api/admin/jobs', { title: 'Site Engineer', category: 'Engineering', location: 'Chennai', type: 'Full-time', desc: 'Supervise PEB erection on site.' });
  assert.equal(j.status, 201);
  assert.equal(j.data.icon, 'Briefcase');

  const pages = (await call('GET', '/api/admin/seo/pages')).data.items;
  const blog = pages.find((p) => p.path === '/blog');
  assert.equal(blog.title, '');
  assert.equal((await call('PUT', `/api/admin/seo/pages/${blog._id}`, { title: 'Blog | Tesco Structures' })).status, 400, 'both or neither');
  assert.equal((await call('PUT', `/api/admin/seo/pages/${blog._id}`, { title: 'Construction Blog | Tesco Structures', description: 'PEB, tensile and roofing guides from Tesco Structures, Chennai.' })).status, 200);
  const home = pages.find((p) => p.path === '/');
  assert.equal((await call('PUT', `/api/admin/seo/pages/${home._id}`, { title: '', description: '' })).status, 400, 'core pages keep tags');
});

test('redirects: validation and CRUD', async () => {
  assert.equal((await call('POST', '/api/admin/seo/redirects', { source: 'old', destination: '/x/' })).status, 400);
  assert.equal((await call('POST', '/api/admin/seo/redirects', { source: '/civil', destination: '/x/' })).status, 400, 'duplicate');
  const r = await call('POST', '/api/admin/seo/redirects', { source: '/old-tensile', destination: 'https://www.tescostructures.com/tensile-roofing-chennai/' });
  assert.equal(r.status, 201);
  assert.equal(r.data.destination, '/tensile-roofing-chennai/');
  assert.equal((await call('POST', '/api/admin/seo/redirects', { source: '/tensile-roofing-chennai/', destination: '/old-tensile' })).status, 400, 'loop');
  assert.equal((await call('DELETE', `/api/admin/seo/redirects/${r.data._id}`)).status, 200);
});

test('publish writes the website files and images in one commit', async () => {
  const st = (await call('GET', '/api/admin/publish')).data;
  assert.ok(st.hasChanges);
  assert.ok(st.pendingImages >= 3);
  const res = await call('POST', '/api/admin/publish');
  assert.equal(res.status, 200);
  const { files, message } = commits.at(-1);
  assert.match(message, /Published by admin@tescostructures.com/);

  const blogs = JSON.parse(files['src/data/cms/blogs.json']);
  assert.equal(blogs[0].slug, 'tensile-shade-structures-for-schools');
  assert.equal(blogs.length, 30);
  assert.ok(!('status' in blogs[0]) && !('_id' in blogs[0]), 'admin-only fields stay out');

  const gallery = JSON.parse(files['src/data/cms/gallery.json']);
  assert.equal(gallery.length, 6, 'hidden photo left out');
  assert.ok(Buffer.isBuffer(files['public/images/gallery/warehouse-peb-shed.webp']));
  assert.ok(Buffer.isBuffer(files['public/images/blog-tensile-shade-for-schools-outer.webp']));

  const jobs = JSON.parse(files['src/data/cms/jobs.json']);
  assert.equal(jobs.at(-1).title, 'Site Engineer');

  const seo = JSON.parse(files['src/data/cms/seo.json']);
  assert.equal(seo['/blog'].title, 'Construction Blog | Tesco Structures');

  const vercel = JSON.parse(files['vercel.json']);
  const rw = vercel.rewrites.map((x) => x.source);
  assert.ok(rw.includes('/blog/tensile-shade-structures-for-schools/'));
  assert.ok(rw.includes('/blog'), 'blog listing prerendered once it has SEO tags');
  assert.equal(rw.at(-1), '/(.*)');
  assert.ok(vercel.redirects.some((x) => x.source === '/blog/tensile-shade-structures-for-schools' && x.destination === '/blog/tensile-shade-structures-for-schools/'));
  assert.match(files['public/sitemap.xml'], /blog\/tensile-shade-structures-for-schools\//);
  assert.equal(files['public/sitemap.xml'], files['sitemap.xml']);

  const after = (await call('GET', '/api/admin/publish')).data;
  assert.equal(after.hasChanges, false);
  assert.equal(after.lastCommit, 'sha1');
  assert.ok((await call('GET', '/api/admin/media/pending')).data['/images/gallery/warehouse-peb-shed.webp'], 'still previewable while Vercel deploys');
});

test('password change', async () => {
  assert.equal((await call('POST', '/api/auth/password', { currentPassword: 'wrong', newPassword: 'NewPass123' })).status, 400);
  assert.equal((await call('POST', '/api/auth/password', { currentPassword: env.ADMIN_PASSWORD, newPassword: 'NewPass123' })).status, 200);
  assert.equal((await call('POST', '/api/auth/login', { email: env.ADMIN_EMAIL, password: 'NewPass123' }, { auth: false })).status, 200);
});
