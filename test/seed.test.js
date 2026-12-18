import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createMemoryDb } from '../src/db/memory.js';
import { seedFromFrontend } from '../src/seed.js';

const FE = process.env.FRONTEND_DIR || path.resolve('..', 'Frontend');

test('seed imports everything, and a second run (or a run after a half-finished one) adds only what is missing', async () => {
  const db = createMemoryDb();
  const first = await seedFromFrontend(db, FE);
  assert.match(first.blogs, /^29 imported$/);
  // simulate the earlier run that stopped after the first 23 blogs
  const half = createMemoryDb();
  const blogs = (await db.collection('blogs').find({}, { sort: { order: 1 } })).slice(0, 23);
  for (const b of blogs) await half.collection('blogs').insertOne(b);
  const rerun = await seedFromFrontend(half, FE);
  assert.equal(rerun.blogs, '6 imported, 23 already there');
  assert.equal(await half.collection('blogs').count({}), 29);
  assert.equal(rerun.gallery, '6 imported');
  const again = await seedFromFrontend(half, FE);
  assert.equal(again.blogs, '0 imported, 29 already there');
  assert.equal(await half.collection('redirects').count({}), 60);
});
