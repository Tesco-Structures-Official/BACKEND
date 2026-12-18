# Tesco Structures — admin API

The server behind **https://www.tescostructures.com/admin**. It stores website form submissions (enquiries and job applications), and it holds the editable website content: blogs, gallery photos, job openings, page SEO tags and redirects.

**Publish to website** writes that content into the website's GitHub repository as one commit. The files written are `src/data/cms/*.json`, `vercel.json`, the sitemaps and any new images. Vercel then rebuilds tescostructures.com, so every page keeps its prerendered SEO tags.

- Node 20+, Express, MongoDB Atlas (database `tesco_website`)
- One admin login (bcrypt + 12-hour JWT), rate-limited sign-in
- Images are resized and converted to WebP with `sharp`

## How it fits together

```
Website forms ──(copy of each submission)──▶ API on Render ◀── Admin panel (/admin)
                                                  │
                               "Publish to website" (one GitHub commit)
                                                  ▼
                          GitHub: Tesco-Structures-Official/FRONTEND
                                                  ▼
                               Vercel rebuilds tescostructures.com
```

## Set up (once)

### 1. MongoDB Atlas
Use your existing Atlas cluster. The API creates and uses a separate database called `tesco_website`.
- Under **Network Access**, allow `0.0.0.0/0`, because Render's addresses change.
- Copy the connection string (`mongodb+srv://…`).

### 2. GitHub token for publishing
1. Go to GitHub → Settings → Developer settings → **Fine-grained tokens** → Generate new token.
2. **Repository access:** only `Tesco-Structures-Official/FRONTEND`.
3. **Permissions:** Repository permissions → **Contents: Read and write**.
4. Copy the token.

### 3. Put this folder on GitHub and deploy on Render
1. Create a repository, for example `Tesco-Structures-Official/BACKEND`, and push this `Backend` folder to it.
2. On Render: New → **Web Service** → pick that repository.
   - Build command: `npm install`
   - Start command: `npm start`
   - Instance type: Free works. A paid Starter instance avoids the ~50-second wake-up after 15 idle minutes.
3. Add the **Environment** variables from `.env.example`:
   | Variable | Value |
   |---|---|
   | `MONGODB_URI` | your Atlas connection string |
   | `MONGODB_DB` | `tesco_website` |
   | `JWT_SECRET` | a long random string (40+ characters) |
   | `ADMIN_EMAIL` | the admin login email |
   | `ADMIN_PASSWORD` | first password (change it later in Settings) |
   | `CORS_ORIGINS` | `https://www.tescostructures.com,https://tescostructures.com` |
   | `GITHUB_TOKEN` | the token from step 2 |
   | `GITHUB_REPO` | `Tesco-Structures-Official/FRONTEND` |
   | `GITHUB_BRANCH` | `main` |
4. Deploy, then open `https://<your-service>.onrender.com/api/health`. It should show `{"ok":true,"db":"mongo"}`.

### 4. Import the website's current content (once)
From this `Backend` folder on your computer, with a `.env` file holding the same `MONGODB_URI`, `MONGODB_DB`, `ADMIN_EMAIL` and `ADMIN_PASSWORD`:

```bash
npm install
npm run seed            # reads ../Frontend
```

This imports 29 blog cards (23 articles), 6 gallery photos, 11 job openings, 11 pages' SEO tags and 60 redirects. Running it again skips anything already imported.

### 5. Tell the website where the API is
In Vercel → the website project → Settings → **Environment Variables**, add:

```
VITE_ADMIN_API_URL = https://<your-service>.onrender.com
```

Then redeploy the website. After that:
- the admin panel works at https://www.tescostructures.com/admin
- each Contact, Site Estimate and Careers form also lands in the admin panel. The emails through Web3Forms keep working exactly as before.

## Day-to-day
- Edits in the admin panel are saved straight away, but the website only changes when you press **Publish to website**. Vercel then needs about 2–3 minutes.
- If you also push from VS Code, run `git pull` first. Publishing makes commits on `main`.
- Enquiries and applications are live as soon as a visitor submits a form. They don't need publishing.

## Local development
```bash
cp .env.example .env     # fill in; MONGODB_URI=memory runs without a database
npm install
npm run dev              # API on http://localhost:5000
npm test                 # API tests (in-memory database, GitHub faked)
```
For the admin panel locally, run `npm run dev:admin` in the Frontend folder with `VITE_ADMIN_API_URL=http://localhost:5000`, and open http://localhost:5174/admin/.

## API overview
| Area | Endpoints |
|---|---|
| Public (website forms) | `POST /api/public/enquiry`, `POST /api/public/application` |
| Sign-in | `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/password` |
| Admin (signed in) | `/api/admin/dashboard`, `enquiries`, `applications`, `jobs`, `blogs`, `gallery`, `media`, `seo/pages`, `seo/redirects`, `publish` |
