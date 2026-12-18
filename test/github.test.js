import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGithub } from '../src/publish/github.js';

// A fake GitHub REST API good enough for the calls the client makes.
function fakeGithub({ conflictOnce = false } = {}) {
  const state = { head: 'c1', trees: { c1: 't1' }, blobs: [], commits: [], conflict: conflictOnce, calls: [] };
  const json = (status, body) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const fetchImpl = async (url, opts) => {
    const u = new URL(url);
    const p = u.pathname.replace('/repos/Tesco-Structures-Official/FRONTEND', '');
    const body = opts.body ? JSON.parse(opts.body) : null;
    state.calls.push(`${opts.method} ${p}`);
    assert.equal(opts.headers.Authorization, 'Bearer tok');
    if (opts.method === 'GET' && p === '/contents/vercel.json') return json(200, { content: Buffer.from('{"a":1}').toString('base64') });
    if (opts.method === 'GET' && p === '/git/ref/heads/main') return json(200, { object: { sha: state.head } });
    if (opts.method === 'GET' && p.startsWith('/git/commits/')) return json(200, { tree: { sha: state.trees[p.split('/').pop()] } });
    if (opts.method === 'POST' && p === '/git/blobs') { state.blobs.push(body); return json(201, { sha: `b${state.blobs.length}` }); }
    if (opts.method === 'POST' && p === '/git/trees') return json(201, { sha: body.tree.length ? `t${Date.now()}${Math.random()}` : body.base_tree });
    if (opts.method === 'POST' && p === '/git/commits') { const sha = `c${state.commits.length + 2}`; state.commits.push(body); state.trees[sha] = body.tree; return json(201, { sha }); }
    if (opts.method === 'PATCH' && p === '/git/refs/heads/main') {
      if (state.conflict) { state.conflict = false; state.head = 'cX'; state.trees.cX = 'tX'; return json(422, { message: 'Update is not a fast forward' }); }
      assert.equal(body.force, false);
      state.head = body.sha;
      return json(200, {});
    }
    return json(404, { message: 'not found' });
  };
  return { state, fetchImpl };
}

test('reads a file', async () => {
  const { fetchImpl } = fakeGithub();
  const gh = createGithub({ token: 'tok', repo: 'Tesco-Structures-Official/FRONTEND', fetchImpl });
  assert.equal(await gh.getText('vercel.json'), '{"a":1}');
});

test('commits text and images as one commit', async () => {
  const { state, fetchImpl } = fakeGithub();
  const gh = createGithub({ token: 'tok', repo: 'Tesco-Structures-Official/FRONTEND', fetchImpl });
  const res = await gh.commit({ 'src/data/cms/blogs.json': '[]\n', 'public/images/x.webp': Buffer.from([1, 2, 3]) }, 'msg');
  assert.equal(res.changed, true);
  assert.equal(state.commits.length, 1);
  assert.deepEqual(state.commits[0].parents, ['c1']);
  assert.equal(state.blobs[0].encoding, 'utf-8');
  assert.equal(state.blobs[1].encoding, 'base64');
  assert.equal(state.head, res.sha);
});

test('retries on top of a push that happened meanwhile', async () => {
  const { state, fetchImpl } = fakeGithub({ conflictOnce: true });
  const gh = createGithub({ token: 'tok', repo: 'Tesco-Structures-Official/FRONTEND', fetchImpl });
  const res = await gh.commit({ 'a.txt': 'x' }, 'msg');
  assert.equal(state.commits.length, 2);
  assert.deepEqual(state.commits[1].parents, ['cX'], 'second try builds on the newer commit');
  assert.equal(state.head, res.sha);
});

test('not configured gives a clear message', async () => {
  const gh = createGithub({});
  assert.equal(gh.configured, false);
  await assert.rejects(gh.commit({}, 'x'), /GITHUB_TOKEN/);
});
