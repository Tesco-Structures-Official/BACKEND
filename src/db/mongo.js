// MongoDB Atlas store. Same small interface as ./memory.js, so the routes
// never talk to the driver directly. Documents use string _id values.
import { MongoClient, Binary } from 'mongodb';

// Binary fields (uploaded images) come back as BSON Binary; hand out Buffers.
function fromDb(doc) {
  if (!doc) return doc;
  for (const [k, v] of Object.entries(doc)) {
    if (v instanceof Binary) doc[k] = Buffer.from(v.buffer);
  }
  return doc;
}

class MongoCollection {
  constructor(col) {
    this.col = col;
  }
  async find(filter = {}, { sort, limit, skip, projection } = {}) {
    let cur = this.col.find(filter, projection ? { projection } : undefined);
    if (sort) cur = cur.sort(sort);
    if (skip) cur = cur.skip(skip);
    if (limit) cur = cur.limit(limit);
    return (await cur.toArray()).map(fromDb);
  }
  async findOne(filter = {}) {
    return fromDb(await this.col.findOne(filter));
  }
  async count(filter = {}) {
    return this.col.countDocuments(filter);
  }
  async insertOne(doc) {
    await this.col.insertOne(doc);
    return doc;
  }
  async updateOne(filter, set) {
    const res = await this.col.findOneAndUpdate(filter, { $set: set }, { returnDocument: 'after' });
    return fromDb(res);
  }
  async deleteOne(filter) {
    const res = await this.col.deleteOne(filter);
    return res.deletedCount;
  }
  async deleteMany(filter = {}) {
    const res = await this.col.deleteMany(filter);
    return res.deletedCount;
  }
}

// Creates an index, replacing an older one of the same name whose options differ.
async function ensureIndex(col, key, options) {
  try {
    await col.createIndex(key, options);
  } catch (err) {
    if (err.code !== 85 && err.code !== 86 && !/already exists|IndexOptionsConflict|IndexKeySpecsConflict/i.test(err.message)) throw err;
    await col.dropIndex(options.name);
    await col.createIndex(key, options);
  }
}

export async function createMongoDb(uri, dbName) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15000 });
  await client.connect();
  const db = client.db(dbName);
  // Blog page addresses must be unique; listing-only cards have an empty address and are left out.
  await ensureIndex(db.collection('blogs'), { slug: 1 }, { name: 'slug_1', unique: true, partialFilterExpression: { slug: { $gt: '' } } });
  await Promise.all([
    db.collection('redirects').createIndex({ source: 1 }, { unique: true }),
    db.collection('pages').createIndex({ path: 1 }, { unique: true }),
    db.collection('enquiries').createIndex({ createdAt: -1 }),
    db.collection('applications').createIndex({ createdAt: -1 }),
  ]);
  return {
    kind: 'mongo',
    collection: (name) => new MongoCollection(db.collection(name)),
    close: () => client.close(),
  };
}
