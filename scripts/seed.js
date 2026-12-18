// One-time import of the website's current content into the database:
// blogs, gallery photos, job openings, page SEO tags and redirects.
//
//   npm run seed                      (reads ../Frontend)
//   npm run seed -- "F:\path\to\Frontend"
//
// Collections that already hold data are left alone, so running it twice is safe.
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { connectDb } from '../src/db/index.js';
import { ensureAdmin } from '../src/auth.js';
import { seedFromFrontend } from '../src/seed.js';

const dir = path.resolve(process.argv[2] || path.join(process.cwd(), '..', 'Frontend'));
if (!fs.existsSync(path.join(dir, 'src', 'data', 'cms', 'blogs.json'))) {
  console.error(`Could not find src/data/cms/blogs.json in ${dir}. Pass the Frontend folder path.`);
  process.exit(1);
}
const db = await connectDb(process.env);
await ensureAdmin(db, process.env);
const report = await seedFromFrontend(db, dir);
for (const [name, n] of Object.entries(report)) console.log(`${name.padEnd(12)} ${n}`);
await db.close();
