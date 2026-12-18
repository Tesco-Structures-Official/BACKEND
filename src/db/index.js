import { createMemoryDb } from './memory.js';
import { createMongoDb } from './mongo.js';

export async function connectDb(env = process.env) {
  const uri = env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not set. Use your MongoDB Atlas connection string, or "memory" to try the API without a database.');
  if (uri === 'memory') return createMemoryDb();
  return createMongoDb(uri, env.MONGODB_DB || 'tesco_website');
}
