import { Router } from 'express';
import { ah } from '../util.js';
import { publishedBlogs, slashPaths } from '../publish/build.js';

export function dashboardRoutes({ db }) {
  const r = Router();
  r.get('/', ah(async (_req, res) => {
    const [enquiries, applications, blogs, gallery, pages, redirects, jobs] = await Promise.all(
      ['enquiries', 'applications', 'blogs', 'gallery', 'pages', 'redirects', 'jobs'].map((c) => db.collection(c).find({})),
    );
    const live = publishedBlogs(blogs).filter((b) => b.slug);
    const monthAgo = Date.now() - 30 * 86400000;
    const taken = new Set(redirects.map((x) => x.source));
    const autoCount = slashPaths(blogs).filter((p) => !taken.has(p.slice(0, -1))).length;
    res.json({
      enquiries: {
        new: enquiries.filter((e) => e.status === 'new').length,
        last30: enquiries.filter((e) => new Date(e.createdAt).getTime() >= monthAgo).length,
        total: enquiries.length,
      },
      applications: { new: applications.filter((a) => a.status === 'new').length, total: applications.length },
      blogs: { published: live.length, drafts: blogs.filter((b) => b.status === 'draft').length },
      gallery: { visible: gallery.filter((g) => g.visible).length, total: gallery.length },
      jobs: { open: jobs.filter((j) => j.isOpen).length },
      seo: {
        pagesComplete: pages.filter((p) => p.title && p.description).length,
        pagesTotal: pages.length,
        blogsComplete: live.filter((b) => b.metaTitle && b.metaDescription && b.canonical).length,
        blogsTotal: live.length,
        redirects: redirects.length + autoCount,
      },
      recentEnquiries: [...enquiries].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 5),
    });
  }));
  return r;
}
