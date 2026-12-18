// Small helpers shared by the in-memory store: filter matching, sorting, copying.
// Filters support plain equality, { $in: [...] } and { $ne: value }.

export function matches(doc, filter) {
  for (const [key, cond] of Object.entries(filter || {})) {
    const val = doc[key];
    if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date) && !Buffer.isBuffer(cond)) {
      if ('$in' in cond && !cond.$in.includes(val)) return false;
      if ('$ne' in cond && val === cond.$ne) return false;
    } else if (val !== cond) {
      return false;
    }
  }
  return true;
}

export function sortDocs(docs, sort) {
  const keys = Object.entries(sort);
  return [...docs].sort((a, b) => {
    for (const [k, dir] of keys) {
      const x = a[k], y = b[k];
      if (x === y) continue;
      if (x === undefined || x === null) return 1;
      if (y === undefined || y === null) return -1;
      return (x < y ? -1 : 1) * dir;
    }
    return 0;
  });
}

export function clone(doc, projection) {
  if (doc === null || doc === undefined) return doc;
  const copy = {};
  for (const [k, v] of Object.entries(doc)) {
    if (projection && projection[k] === 0) continue;
    copy[k] = Buffer.isBuffer(v) ? Buffer.from(v) : v instanceof Date ? new Date(v) : structuredClone(v);
  }
  return copy;
}
