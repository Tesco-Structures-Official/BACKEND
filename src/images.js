import sharp from 'sharp';
import { HttpError, newId } from './util.js';

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'];

export function checkImage(file) {
  if (!file) throw new HttpError(400, 'Choose an image to upload');
  if (!ALLOWED.includes(file.mimetype)) throw new HttpError(400, 'Use a JPG, PNG or WebP image');
}

// Resizes (never enlarges), fixes phone rotation and converts to WebP.
export async function toWebp(buffer, { width, quality }) {
  const { data, info } = await sharp(buffer, { failOn: 'error' })
    .rotate()
    .resize({ width, withoutEnlargement: true })
    .webp({ quality })
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

// Stores a processed image until it is published to the website repository.
// `path` is its place in the repo, e.g. public/images/gallery/x.webp.
// An unpublished image already waiting at the same path is replaced.
export async function saveMedia(db, path, data, contentType = 'image/webp') {
  const media = db.collection('media');
  await media.deleteMany({ path, published: false });
  const doc = {
    _id: newId(),
    path,
    contentType,
    data,
    size: data.length,
    published: false,
    createdAt: new Date(),
  };
  await media.insertOne(doc);
  return doc;
}

// Public URL path on the website for a repo path under public/.
export const sitePath = (repoPath) => repoPath.replace(/^public/, '');
