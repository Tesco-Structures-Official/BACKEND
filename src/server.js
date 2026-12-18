import 'dotenv/config';
import { connectDb } from './db/index.js';
import { ensureAdmin } from './auth.js';
import { createApp } from './app.js';
import { createGithub } from './publish/github.js';

const env = process.env;
const db = await connectDb(env);
await ensureAdmin(db, env);
const github = createGithub({ token: env.GITHUB_TOKEN, repo: env.GITHUB_REPO, branch: env.GITHUB_BRANCH || 'main' });
const app = createApp({ db, env, github });

const port = Number(env.PORT) || 5000;
app.listen(port, () => {
  console.log(`[api] Tesco Structures admin API on port ${port} (${db.kind} database, publishing ${github.configured ? 'on' : 'not set up'})`);
});
