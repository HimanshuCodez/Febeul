import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import * as notificationModels from '../notifications/models.js';

// Exercise the real CLI against a disposable MongoDB, never the project's .env.
const execute = promisify(execFile);
const backendRoot = fileURLToPath(new URL('../', import.meta.url));
const sourceCollections = ['orders', 'users', 'products', 'tickets', 'reviews'];
let database, client, db, uri;
const runIndexes = () => execute(process.execPath, ['notifications/cli.js', '--indexes'], {
  cwd: backendRoot,
  timeout: 30000,
  env: {
    ...process.env,
    DOTENV_CONFIG_PATH: path.join(os.tmpdir(), `missing-notification-indexes-${process.pid}.env`),
    MONGODB_URI: uri,
    NODE_ENV: 'test',
    // Even if rollout is enabled, index setup must not process notification jobs.
    NOTIFICATIONS_ENABLED: 'true',
    NOTIFICATION_EMAIL_ENABLED: 'false',
    JWT_SECRET: 'notification-indexes-tests-only-secret',
    RESEND_API_KEY: 're_local', STRIPE_SECRET_KEY: 'sk_test_local',
    RAZORPAY_KEY_ID: 'rzp_test_local', RAZORPAY_KEY_SECRET: 'local-secret',
  },
});

before(async () => {
  database = await MongoMemoryServer.create();
  uri = database.getUri().replace(/\/$/, '');
  client = await new mongoose.mongo.MongoClient(uri).connect();
  db = client.db('e-commerce');
});
beforeEach(async () => { await db.dropDatabase(); });
after(async () => { await client?.close(); await database?.stop(); });

test('notification CLI succeeds with duplicate legacy fields, preserves records and indexes, and can be rerun', async () => {
  for (const name of sourceCollections) await db.createCollection(name);
  await db.collection('users').insertMany([
    { email: 'first@indexes.test', mobile: 'duplicate-test-phone', notificationOutbox: [{ _id: 'pending-fixture-event', event: 'account.signup' }] },
    { email: 'second@indexes.test', mobile: 'duplicate-test-phone' },
  ]);
  await db.collection('orders').insertMany([{ orderItemId: 'duplicate-test-order' }, { orderItemId: 'duplicate-test-order' }]);
  await db.collection('tickets').insertMany([{ ticketNumber: 'duplicate-test-ticket' }, { ticketNumber: 'duplicate-test-ticket' }]);
  await db.collection('users').createIndex({ email: 1 }, { unique: true });
  await db.collection('orders').createIndex({ date: -1 }, { name: 'existing_order_date' });
  const before = new Map();
  for (const name of sourceCollections) before.set(name, {
    records: await db.collection(name).find({}).sort({ _id: 1 }).toArray(),
    indexes: await db.collection(name).listIndexes().toArray(),
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await runIndexes();
    assert.match(result.stdout, /Additive notification indexes created\./);
    for (const name of sourceCollections) {
      assert.deepEqual(await db.collection(name).find({}).sort({ _id: 1 }).toArray(), before.get(name).records, `${name} records must be preserved`);
      const indexes = await db.collection(name).listIndexes().toArray();
      assert.deepEqual(indexes.filter(index => !Object.hasOwn(index.key, 'notificationOutbox.0') && index.name !== 'notification_promotion_purchase_history'), before.get(name).indexes, `${name} legacy indexes must not be changed`);
      if (name === 'orders') assert.deepEqual(indexes.find(index => index.name === 'notification_promotion_purchase_history').key, { userId: 1, date: -1 });
      assert.equal(indexes.filter(index => index.key['notificationOutbox.0'] === 1).length, 1);
    }
    for (const model of Object.values(notificationModels)) {
      const indexes = await db.collection(model.collection.name).listIndexes().toArray();
      for (const [keys, options] of model.schema.indexes()) {
        const created = indexes.find(index => JSON.stringify(index.key) === JSON.stringify(keys));
        assert.ok(created, `${model.modelName} needs ${JSON.stringify(keys)}`);
        assert.equal(Boolean(created.unique), Boolean(options.unique));
        if (options.expireAfterSeconds !== undefined) assert.equal(created.expireAfterSeconds, options.expireAfterSeconds);
      }
    }
    assert.equal(await db.collection('notificationevents').countDocuments(), 0, 'index setup must not drain business outboxes');
    assert.equal(await db.collection('notificationdeliveries').countDocuments(), 0, 'index setup must not queue or send notifications');
  }
});

test('invalid notification duplicates still fail the CLI and preserve the affected records', async () => {
  const collection = db.collection('notifications');
  await collection.insertMany([
    { recipient: 'fixture-buyer', audience: 'customer', eventKey: 'duplicate-fixture-event' },
    { recipient: 'fixture-buyer', audience: 'customer', eventKey: 'duplicate-fixture-event' },
  ]);
  const before = await collection.find({}).sort({ _id: 1 }).toArray();
  await assert.rejects(runIndexes, error => {
    assert.equal(error.code, 1);
    assert.match(error.stderr, /E11000/);
    return true;
  });
  assert.deepEqual(await collection.find({}).sort({ _id: 1 }).toArray(), before);
});
