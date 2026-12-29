import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import nock from 'nock';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { SearchDiscoveryUrl, SearchDiscoveryClock } from '../searchDiscovery/models.js';
import { reconcileDiscovery, submitDiscovery, discoveryFingerprints, loadDiscoverySnapshot, indexNowEnabled } from '../searchDiscovery/worker.js';
import { publicCatalog } from '../../shared/storefrontSeo.js';
import { publicDiscovery } from '../../shared/storefrontDiscovery.js';
import productModel from '../models/productModel.js';
import cmsModel from '../models/cmsModel.js';
import policyModel from '../models/policyModel.js';
import userModel from '../models/userModel.js';
import cmsRouter from '../routes/cmsRoute.js';
import productRouter from '../routes/productRoute.js';
import { userToken } from '../utils/authTokens.js';
import { productDetails } from './helpers/productFixture.js';
import { AnalyticsEvent } from '../analytics/models.js';
import { aiReferralReport } from '../analytics/reports.js';

process.env.JWT_SECRET = 'search-discovery-tests-only-not-a-live-secret';
const now = new Date('2026-12-29T06:30:00Z'), id = '507f1f77bcf86cd799439011';
const product = { _id: id, name: 'Test satin pajamas', description: 'Published description', category: 'PAJAMAS', fabric: 'Satin', variations: [{ sku: 'ROSE', color: 'Rose', images: ['https://images.example/rose.webp'], sizes: [{ size: 'M', price: 1299, mrp: 1499, stock: 3 }] }] };
const snapshot = (products = [product]) => ({ catalog: publicCatalog(products), discovery: publicDiscovery({ policies: [] }) });
let database, server, base, owner;
before(async () => {
  nock.disableNetConnect(); nock.enableNetConnect(/127\.0\.0\.1/);
  database = await MongoMemoryServer.create(); await mongoose.connect(database.getUri());
  await Promise.all([SearchDiscoveryUrl.init(), SearchDiscoveryClock.init(), AnalyticsEvent.init()]);
  const app = express(); app.use(express.json()); app.use('/api/cms', cmsRouter); app.use('/api/product', productRouter);
  app.use((error, _req, res, _next) => res.status(500).json({ success: false, message: error.name }));
  server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); base = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(async () => {
  nock.cleanAll(); Object.assign(process.env, { NOTIFICATIONS_ENABLED: 'false', INDEXNOW_ENABLED: 'true', INDEXNOW_KEY: 'local-test-proof-12345678', NODE_ENV: 'test' });
  await Promise.all(Object.values(mongoose.connection.collections).map(collection => collection.deleteMany({})));
  owner = await userModel.create({ email: 'owner@discovery.test', role: 'admin' });
});
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); await mongoose.disconnect(); await database?.stop(); nock.cleanAll(); nock.enableNetConnect(); });

test('initial reconciliation, repeated snapshots and competing instances retain one job per public URL', async () => {
  await Promise.all(Array.from({ length: 3 }, () => reconcileDiscovery({ now, snapshot: snapshot() })));
  const fingerprints = discoveryFingerprints(snapshot().catalog, snapshot().discovery);
  assert.equal(await SearchDiscoveryUrl.countDocuments(), fingerprints.size);
  assert.equal((await reconcileDiscovery({ now, snapshot: snapshot() })).changed, 0);
  assert.ok(await SearchDiscoveryUrl.exists({ _id: `https://www.febeul.com/product/${id}` }));
  assert.equal(await SearchDiscoveryUrl.countDocuments({ revision: { $ne: 1 } }), 0);
});
test('real public changes are queued while unchanged stock quantity and creator metadata do not cause submissions', async () => {
  await reconcileDiscovery({ now, snapshot: snapshot() });
  const lessStock = structuredClone(product); lessStock.variations[0].sizes[0].stock = 2; lessStock.creator = { email: 'private@test.local' };
  assert.equal((await reconcileDiscovery({ now, snapshot: snapshot([lessStock]) })).changed, 0);
  const soldOut = structuredClone(product); soldOut.variations[0].sizes[0].stock = 0;
  assert.ok((await reconcileDiscovery({ now, snapshot: snapshot([soldOut]) })).changed > 0);
  assert.equal((await SearchDiscoveryUrl.findById(`https://www.febeul.com/product/${id}`)).revision, 2);
});
test('unpublishing, deletion and private catalog transitions queue only a previously public URL removal', async () => {
  await reconcileDiscovery({ now, snapshot: snapshot() });
  await reconcileDiscovery({ now, snapshot: snapshot([{ ...product, isLuxePrive: true }, { ...product, _id: '507f1f77bcf86cd799439012', isActive: false }]) });
  const removed = await SearchDiscoveryUrl.findById(`https://www.febeul.com/product/${id}`);
  assert.equal(removed.visible, false); assert.equal(removed.fingerprint, 'removed'); assert.equal(removed.status, 'pending');
  assert.equal(await SearchDiscoveryUrl.countDocuments({ _id: /439012/ }), 0);
  assert.equal((await reconcileDiscovery({ now, snapshot: snapshot([]) })).changed, 0);
});
test('IndexNow submits canonical host URLs, key proof location, and records acceptance without claiming indexing', async () => {
  await reconcileDiscovery({ now, snapshot: snapshot() }); let payload;
  const result = await submitDiscovery({ now, fetcher: async (url, request) => { assert.equal(url, 'https://api.indexnow.org/indexnow'); payload = JSON.parse(request.body); return { status: 202 }; } });
  assert.ok(result.accepted); assert.equal(payload.host, 'www.febeul.com'); assert.equal(payload.keyLocation, 'https://www.febeul.com/local-test-proof-12345678.txt');
  assert.ok(payload.urlList.every(url => url.startsWith('https://www.febeul.com/') && !/\?|\/auth|\/cart/.test(url)));
  assert.equal(await SearchDiscoveryUrl.countDocuments({ status: 'accepted' }), payload.urlList.length);
  assert.equal((await SearchDiscoveryClock.findById('worker')).lastResponseCode, 202);
});
test('persistent leases recover a stopped worker and prevent overlapping submissions', async () => {
  await reconcileDiscovery({ now, snapshot: snapshot() });
  await SearchDiscoveryUrl.updateMany({}, { $set: { status: 'sending', lease: 'stopped-worker', leaseUntil: new Date(+now - 1) } });
  let sends = 0;
  const fetcher = async () => { sends++; return { status: 200 }; };
  await Promise.all([submitDiscovery({ now, fetcher }), submitDiscovery({ now, fetcher })]);
  assert.equal(sends, 1); assert.equal(await SearchDiscoveryUrl.countDocuments({ status: 'sending' }), 0);
});
test('source updates during provider I/O retain the new pending revision instead of losing it', async () => {
  await reconcileDiscovery({ now, snapshot: snapshot() });
  await submitDiscovery({ now, fetcher: async () => { await reconcileDiscovery({ now, snapshot: snapshot([{ ...product, name: 'Edited public product' }]) }); return { status: 200 }; } });
  const changed = await SearchDiscoveryUrl.findById(`https://www.febeul.com/product/${id}`);
  assert.equal(changed.revision, 2); assert.equal(changed.status, 'pending');
  await submitDiscovery({ now: new Date(+now + 121000), fetcher: async () => ({ status: 200 }) });
  assert.equal((await SearchDiscoveryUrl.findById(changed._id)).status, 'accepted');
});
test('transient, blocked-key and permanent responses have bounded retries and truthful status codes', async () => {
  await reconcileDiscovery({ now, snapshot: snapshot() });
  await submitDiscovery({ now, fetcher: async () => ({ status: 429 }) });
  const retry = await SearchDiscoveryUrl.findOne(); assert.equal(retry.status, 'retry'); assert.equal(+retry.dueAt, +now + 60000);
  await submitDiscovery({ now: new Date(+now + 61000), fetcher: async () => ({ status: 403 }) });
  assert.equal((await SearchDiscoveryUrl.findOne()).responseCode, 403);
  await SearchDiscoveryUrl.updateMany({}, { $set: { attempts: 7, dueAt: now } });
  await submitDiscovery({ now, fetcher: async () => { throw new Error('Network unavailable'); } });
  assert.equal(await SearchDiscoveryUrl.countDocuments({ status: 'failed' }), await SearchDiscoveryUrl.countDocuments());
});
test('disabled rollout and invalid proof values never contact IndexNow', async () => {
  await reconcileDiscovery({ now, snapshot: snapshot() }); process.env.INDEXNOW_ENABLED = 'false';
  assert.deepEqual(await submitDiscovery({ now, fetcher: () => assert.fail('Disabled') }), { disabled: true });
  process.env.INDEXNOW_ENABLED = 'true'; process.env.INDEXNOW_KEY = 'not a proof key';
  assert.equal(indexNowEnabled(), false); await submitDiscovery({ now, fetcher: () => assert.fail('Invalid key') });
});
test('public discovery exposes only real policy content and public social identities', async () => {
  await policyModel.create({ policyName: 'ReturnRefund', pageTitle: 'Published returns', content: [{ title: 'Saved terms', content: [{ type: 'paragraph', text: 'Published item rules.' }] }], creator: { name: 'Private operator', email: 'private@discovery.test' } });
  await cmsModel.create({ name: 'socialSettings', content: { links: [{ url: 'https://www.instagram.com/febeul.official', label: 'Instagram' }] }, creator: { email: 'private@discovery.test' } });
  const response = await fetch(base + '/api/cms/storefront_discovery'); const data = await response.json();
  assert.equal(response.status, 200); assert.equal(data.content.policies[0].path, '/ReturnRefund'); assert.equal(data.content.policies[0].content[0].content[0].text, 'Published item rules.');
  assert.deepEqual(data.content.sameAs, ['https://www.instagram.com/febeul.official']);
  assert.doesNotMatch(JSON.stringify(data), /private@|creator|Private operator/);
  const source = await loadDiscoverySnapshot(); assert.equal(source.discovery.policies.length, 1);
});
test('merchant feed review is authenticated, validated and preserved by older product clients', async () => {
  const item = await productModel.create({ ...product, date: +now, ...productDetails, merchantFeedStatus: 'pending' });
  const form = status => {
    const body = new FormData();
    for (const [key, value] of Object.entries({ ...productDetails, productId: String(item._id), name: product.name, description: product.description, category: 'PAJAMAS', isActive: 'true', variations: JSON.stringify(product.variations), ...(status === undefined ? {} : { merchantFeedStatus: status }) })) body.append(key, value);
    return body;
  };
  assert.equal((await fetch(base + '/api/product/update', { method: 'POST', body: form('approved') })).status, 401);
  const headers = { token: userToken(owner, 'admin') };
  const updated = await fetch(base + '/api/product/update', { method: 'POST', headers, body: form('approved') }); assert.equal((await updated.json()).success, true);
  assert.equal((await productModel.findById(item._id)).merchantFeedStatus, 'approved');
  await fetch(base + '/api/product/update', { method: 'POST', headers, body: form(undefined) }); assert.equal((await productModel.findById(item._id)).merchantFeedStatus, 'approved');
  assert.equal((await fetch(base + '/api/product/update', { method: 'POST', headers, body: form('automatic-unreviewed') })).status, 400);
});
test('AI referral reporting counts consented sessions and real purchase events without identifying conversations', async () => {
  const expiresAt = new Date(Date.now() + 86400000), timestamp = new Date();
  const event = (sessionId, name, extra = {}) => ({ eventId: randomUUID(), visitorId: randomUUID(), sessionId, name, consentVersion: 'v1', timestamp, expiresAt, path: '/products', ...extra });
  await AnalyticsEvent.create([event('chatgpt-session', 'page_view', { referral: 'chatgpt.com' }), event('chatgpt-session', 'purchase', { referral: 'chatgpt.com' }), event('gemini-session', 'page_view', { referral: 'gemini.google.com' }), event('unknown-session', 'page_view'), event('campaign-session', 'page_view', { utm_source: 'claude' })]);
  const rows = await aiReferralReport({ start: new Date(+timestamp - 1000), end: new Date(+timestamp + 1000) });
  assert.equal(rows.length, 3); assert.equal(rows.find(row => row._id === 'ChatGPT').purchasingSessions, 1); assert.equal(rows.find(row => row._id === 'Gemini').sessions, 1);
  assert.doesNotMatch(JSON.stringify(rows), /chatgpt-session|gemini-session|visitorId|sessionId|conversation/i);
});
