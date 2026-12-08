import mongoose from 'mongoose';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Restaurant, User } from './models.js';

const EMBEDDED_PORT = 27018;
let embedded: { stop: () => Promise<unknown> } | null = null;

/**
 * Starts a local single-node MongoDB replica set (required for transactions).
 * Data persists in <project root>/.data/mongo, so accounts survive restarts.
 * The first run downloads the MongoDB binary (internet needed once).
 */
async function startEmbeddedMongo(): Promise<string> {
  const { MongoMemoryServer } = await import('mongodb-memory-server');
  const dbPath = fileURLToPath(new URL('../../../.data/mongo', import.meta.url));
  mkdirSync(dbPath, { recursive: true });
  console.log('[DB] Starting embedded MongoDB (first run downloads MongoDB, please wait)...');

  let server;
  try {
    server = await MongoMemoryServer.create({
      instance: { port: EMBEDDED_PORT, ip: '127.0.0.1', dbPath, storageEngine: 'wiredTiger', replSet: 'rs0' }
    });
  } catch (error) {
    console.error(`[DB] Embedded MongoDB could not start. Is port ${EMBEDDED_PORT} already used by an old KitchenPro process?`);
    console.error('[DB] Close old terminals / node processes and try again.');
    throw error;
  }
  embedded = server;

  // Initiate the replica set once; ignore "already initialized" on later runs.
  const client = new mongoose.mongo.MongoClient(`mongodb://127.0.0.1:${EMBEDDED_PORT}/?directConnection=true`);
  try {
    await client.connect();
    try {
      await client.db('admin').command({
        replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: `127.0.0.1:${EMBEDDED_PORT}` }] }
      });
    } catch (error: any) {
      if (error?.code !== 23 && error?.codeName !== 'AlreadyInitialized') throw error;
    }
    for (let i = 0; i < 60; i += 1) {
      const hello = await client.db('admin').command({ hello: 1 });
      if (hello.isWritablePrimary) break;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  } finally {
    await client.close();
  }
  console.log('[DB] Embedded MongoDB ready (replica set rs0).');
  return `mongodb://127.0.0.1:${EMBEDDED_PORT}/kitchenpro?replicaSet=rs0`;
}

export async function connectDatabase(uriFromEnv: string): Promise<string> {
  const uri = uriFromEnv === 'embedded' ? await startEmbeddedMongo() : uriFromEnv;
  mongoose.set('strictQuery', true);
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 20000 });
  } catch (error) {
    console.error('\n[DB] Could not connect to MongoDB.');
    console.error('[DB] Check MONGODB_URI. On MongoDB Atlas also allow access from anywhere (0.0.0.0/0) under Network Access, so Render can connect.');
    console.error('[DB] For local development you can set MONGODB_URI=embedded to use the built-in database.\n');
    throw error;
  }
  // Build indexes before the first transaction so registration never races index creation.
  await Promise.all([Restaurant.init(), User.init()]);
  return uri;
}

export async function disconnectDatabase() {
  await mongoose.disconnect().catch(() => undefined);
  if (embedded) await embedded.stop().catch(() => undefined);
}
