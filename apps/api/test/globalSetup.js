import { MongoMemoryReplSet } from 'mongodb-memory-server';

// A single-node replica set, because booking uses multi-document transactions.
// Locally, MONGOMS_SYSTEM_BINARY=$(which mongod) reuses an installed mongod instead of downloading one.
export default async function setup({ provide }) {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  provide('mongoUri', replSet.getUri());
  return async () => {
    await replSet.stop();
  };
}
