// Minimal GitHub client: reads files and writes many files as ONE commit.
// Pushing the commit to the website repository makes Vercel rebuild the site.
import { HttpError } from '../util.js';

export function createGithub({ token, repo, branch = 'main', fetchImpl = fetch }) {
  if (!token || !repo) {
    return {
      configured: false,
      async getText() { throw new HttpError(503, 'Publishing is not set up yet: add GITHUB_TOKEN and GITHUB_REPO to the API settings.'); },
      async commit() { throw new HttpError(503, 'Publishing is not set up yet: add GITHUB_TOKEN and GITHUB_REPO to the API settings.'); },
    };
  }
  const api = async (method, path, body) => {
    const res = await fetchImpl(`https://api.github.com/repos/${repo}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'tesco-structures-admin',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const err = new HttpError(502, `GitHub ${method} ${path} failed (${res.status}): ${text.slice(0, 300)}`);
      err.githubStatus = res.status;
      throw err;
    }
    return res.status === 204 ? null : res.json();
  };

  return {
    configured: true,
    async getText(path) {
      const data = await api('GET', `/contents/${encodeURI(path)}?ref=${encodeURIComponent(branch)}`);
      return Buffer.from(data.content, 'base64').toString('utf8');
    },
    // files: { 'path/in/repo': string | Buffer }. Returns { sha, changed }.
    async commit(files, message) {
      for (let attempt = 1; ; attempt++) {
        const ref = await api('GET', `/git/ref/heads/${encodeURIComponent(branch)}`);
        const parentSha = ref.object.sha;
        const parent = await api('GET', `/git/commits/${parentSha}`);
        const tree = [];
        for (const [path, content] of Object.entries(files)) {
          const blob = Buffer.isBuffer(content)
            ? await api('POST', '/git/blobs', { content: content.toString('base64'), encoding: 'base64' })
            : await api('POST', '/git/blobs', { content, encoding: 'utf-8' });
          tree.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
        }
        const newTree = await api('POST', '/git/trees', { base_tree: parent.tree.sha, tree });
        if (newTree.sha === parent.tree.sha) return { sha: parentSha, changed: false };
        const commit = await api('POST', '/git/commits', { message, tree: newTree.sha, parents: [parentSha] });
        try {
          await api('PATCH', `/git/refs/heads/${encodeURIComponent(branch)}`, { sha: commit.sha, force: false });
          return { sha: commit.sha, changed: true };
        } catch (err) {
          // Someone pushed in between (e.g. from VS Code): rebuild on top of it.
          if (err.githubStatus === 422 && attempt < 3) continue;
          throw err;
        }
      }
    },
  };
}
