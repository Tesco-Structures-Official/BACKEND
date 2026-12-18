// In-memory store with the same small interface as ./mongo.js.
// Used by the automated tests and for trying the API without a database
// (start with MONGODB_URI=memory). Nothing is kept after a restart.
import { matches, sortDocs, clone } from './query.js';

class MemoryCollection {
  constructor() {
    this.docs = new Map();
  }
  async find(filter = {}, { sort, limit, skip, projection } = {}) {
    let out = [...this.docs.values()].filter((d) => matches(d, filter));
    if (sort) out = sortDocs(out, sort);
    if (skip) out = out.slice(skip);
    if (limit) out = out.slice(0, limit);
    return out.map((d) => clone(d, projection));
  }
  async findOne(filter = {}) {
    for (const d of this.docs.values()) if (matches(d, filter)) return clone(d);
    return null;
  }
  async count(filter = {}) {
    let n = 0;
    for (const d of this.docs.values()) if (matches(d, filter)) n++;
    return n;
  }
  async insertOne(doc) {
    if (this.docs.has(doc._id)) throw Object.assign(new Error('duplicate _id'), { code: 11000 });
    this.docs.set(doc._id, clone(doc));
    return clone(doc);
  }
  async updateOne(filter, set) {
    const cur = await this.findOne(filter);
    if (!cur) return null;
    const next = { ...cur, ...clone(set) };
    this.docs.set(cur._id, next);
    return clone(next);
  }
  async deleteOne(filter) {
    const cur = await this.findOne(filter);
    if (!cur) return 0;
    this.docs.delete(cur._id);
    return 1;
  }
  async deleteMany(filter = {}) {
    let n = 0;
    for (const d of [...this.docs.values()]) if (matches(d, filter)) { this.docs.delete(d._id); n++; }
    return n;
  }
}

export function createMemoryDb() {
  const cols = new Map();
  return {
    kind: 'memory',
    collection(name) {
      if (!cols.has(name)) cols.set(name, new MemoryCollection());
      return cols.get(name);
    },
    async close() {},
  };
}
