import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import mongoose from 'mongoose';
import nock from 'nock';
import * as webpush from 'web-push';
import { MongoMemoryServer } from 'mongodb-memory-server';
import userModel from '../models/userModel.js';
import orderModel from '../models/orderModel.js';
import * as models from '../notifications/models.js';
import { userToken } from '../utils/authTokens.js';
import { rejectUnsafeInput } from '../middleware/security.js';
import { promotionDefaults, validatePromotionSettings, validatePromotionCampaign, randomizedSlots, promotionWindow, matchesPromotionAudience } from '../notifications/promotionPolicy.js';
import { ensurePromotionDay, schedulePromotions, runPromotionDeliveries } from '../notifications/promotions.js';
import { runDeliveries } from '../notifications/worker.js';
import { sendNotificationPush, readScopedToken, scopedToken } from '../notifications/transport.js';
import { eventLink, queueDelivery } from '../notifications/events.js';

Object.assign(process.env, { JWT_SECRET: 'promotions-isolated-tests-not-a-live-secret', NODE_ENV: 'test', STOREFRONT_URL: 'https://shop.example.test', ADMIN_URL: 'https://admin.example.test', NOTIFICATION_TIMEZONE: 'Asia/Kolkata', NOTIFICATION_API_URL: 'https://api.example.test' });
const { default: router } = await import('../notifications/routes.js');
const execute = promisify(execFile), now = new Date('2026-12-28T04:30:00Z'), afterSlot = new Date(+now + 1000);
const vapid = webpush.generateVAPIDKeys();
let database, server, base, buyer, owner, staff, mailStaff;
const request = async (path, body, account = owner, audience = 'admin') => {
  const response = await fetch(`${base}/api/notifications/${audience}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(account ? { token: userToken(account, audience === 'admin' ? 'admin' : 'customer') } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
};
const campaignData = overrides => ({ name: 'Admin offer', title: 'Explore the collection', message: 'Find your next favourite style.', image: '', destination: '/products/nightwear?sort=new', startAt: new Date(+now - 86400000).toISOString(), endAt: new Date(+now + 86400000).toISOString(), audience: 'all', priority: 1, status: 'active', ...overrides });
const campaign = overrides => models.PromotionCampaign.create(campaignData(overrides));
const subscribe = async (account = buyer, suffix = 'one') => request('/subscribe', { device: `promotion-test-device-${suffix}`, origin: 'https://shop.example.test', subscription: { endpoint: `https://fcm.googleapis.com/fcm/send/promotion-test-${suffix}`, keys: { p256dh: vapid.publicKey, auth: randomBytes(16).toString('base64url') } } }, account, 'customer');
const configure = overrides => models.PromotionSettings.create({ _id: 'global', ...promotionDefaults(), enabled: true, ...overrides });
async function fixedPlan(slots = [now]) {
  const settings = await models.PromotionSettings.findById('global').lean();
  return models.PromotionDay.create({ _id: '2026-12-28', timezone: settings.timezone, slots, settings });
}
async function prepare(overrides = {}) { await configure(overrides); await campaign(); await subscribe(); await fixedPlan(); await schedulePromotions({ now }); }
const accepted = async (_job, _event, _subscription, date) => ({ status: 'accepted', acceptedAt: date });
const child = (action, date = afterSlot) => execute(process.execPath, [fileURLToPath(new URL('./fixtures/promotion-worker.mjs', import.meta.url)), database.getUri(), action, date.toISOString()], { timeout: 30000 });

before(async () => {
  nock.disableNetConnect(); nock.enableNetConnect(/127\.0\.0\.1/);
  database = await MongoMemoryServer.create(); await mongoose.connect(database.getUri());
  for (const model of Object.values(models)) await model.init();
  const app = express(); app.use(express.json()); app.use(rejectUnsafeInput); app.use('/api/notifications', router);
  app.use((error, _req, res, _next) => res.status(500).json({ success: false, message: `Test failure: ${error.name}` }));
  server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); base = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(async () => {
  nock.cleanAll(); process.env.NOTIFICATIONS_ENABLED = 'false';
  await Promise.all(Object.values(mongoose.connection.collections).map(collection => collection.deleteMany({})));
  [buyer, owner, staff, mailStaff] = await userModel.create([{ email: 'buyer@promotions.test' }, { email: 'owner@promotions.test', role: 'admin' }, { email: 'staff@promotions.test', role: 'staff', permissions: ['/push-notifications'] }, { email: 'mail@promotions.test', role: 'staff', permissions: ['/send-mail'] }]);
  process.env.NOTIFICATIONS_ENABLED = 'true';
  delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY;
});
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); await mongoose.disconnect(); await database?.stop(); nock.cleanAll(); nock.enableNetConnect(); });

test('management is authenticated, explicitly authorized, and configurable before service rollout', async () => {
  for (const path of ['/settings', '/campaigns', '/analytics', '/history']) {
    assert.equal((await request('/promotions' + path, undefined, null)).status, 401);
    assert.equal((await request('/promotions' + path, undefined, buyer)).status, 401);
    assert.equal((await request('/promotions' + path, undefined, mailStaff)).status, 403);
    assert.equal((await request('/promotions' + path, undefined, staff)).status, 200);
  }
  assert.equal((await request('/promotions/campaigns', campaignData(), mailStaff)).status, 403);
  process.env.NOTIFICATIONS_ENABLED = 'false';
  const result = await request('/promotions/settings');
  assert.equal(result.status, 200); assert.equal(result.data.settings.enabled, false);
  assert.equal(result.data.settings.minDaily, 3); assert.equal(result.data.settings.maxDaily, 4);
  assert.equal(result.data.readiness.notificationsEnabled, false);
  assert.doesNotMatch(JSON.stringify(result.data), /PRIVATE_KEY|endpoint|sessionHash/);
});

test('settings reject infeasible frequency, timezone, invalid hours, and unsafe data', async () => {
  for (const values of [{ minDaily: 5, maxDaily: 4 }, { timezone: 'invalid/time' }, { startHour: 23, endHour: 9 }, { maxDaily: 24 }, { enabled: 'true' }, { minIntervalMinutes: 0 }, { cooldownHours: 0 }]) assert.equal((await request('/promotions/settings', values)).status, 400);
  assert.equal((await request('/promotions/settings', { enabled: { $ne: false } })).status, 400);
  const result = await request('/promotions/settings', { enabled: true, minDaily: 3, maxDaily: 4, timezone: 'Asia/Kolkata' });
  assert.equal(result.status, 200); assert.equal(result.data.settings.enabled, true);
  assert.equal(result.data.settings.minIntervalMinutes, 90);
});

test('campaign CRUD, activation, pause, deletion, validation, and retained historical records', async () => {
  for (const override of [{ title: '<script>alert(1)</script>' }, { destination: '//evil.test' }, { destination: '/products/../profile' }, { destination: '/products?redirect=%2f%2fevil.test' }, { destination: 'https://evil.test/products' }, { image: 'http://localhost/image' }, { endAt: 'invalid' }, { priority: 0 }, { audience: 'everyone' }]) assert.equal((await request('/promotions/campaigns', campaignData(override))).status, 400);
  const created = await request('/promotions/campaigns', campaignData({ destination: 'https://shop.example.test/product/650000000000000000000011' }));
  assert.equal(created.status, 201); const id = created.data.campaign._id;
  assert.equal(created.data.campaign.destination, '/product/650000000000000000000011');
  assert.equal((await request(`/promotions/campaigns/${id}`, campaignData({ name: 'Edited campaign' }))).data.campaign.name, 'Edited campaign');
  assert.equal((await request(`/promotions/campaigns/${id}/status`, { status: 'paused' })).data.campaign.status, 'paused');
  assert.equal((await request(`/promotions/campaigns/${id}/status`, { status: 'active' })).data.campaign.status, 'active');
  assert.equal((await request(`/promotions/campaigns/${id}/status`, { status: 'deleted' })).status, 200);
  assert.equal((await request('/promotions/campaigns')).data.campaigns.length, 0);
  assert.ok(await models.PromotionCampaign.findById(id));
  assert.equal((await request(`/promotions/campaigns/${id}/status`, { status: 'active' })).status, 404);
});

test('random slots always respect count, interval bounds, allowed hours, timezone, and DST', () => {
  for (const timezone of ['Asia/Kolkata', 'America/New_York', 'Europe/London', 'Pacific/Auckland']) {
    for (const day of ['2026-12-28', '2026-03-08', '2026-11-01']) for (let run = 0; run < 30; run++) {
      const settings = { ...promotionDefaults(), timezone }, slots = randomizedSlots(day, settings);
      assert.ok(slots.length >= 3 && slots.length <= 4);
      const window = promotionWindow(slots[0], settings);
      assert.equal(window.day, day);
      for (let index = 0; index < slots.length; index++) {
        assert.ok(slots[index] >= window.start && slots[index] < window.end);
        if (index) assert.ok(slots[index] - slots[index - 1] >= 90 * 60000 && slots[index] - slots[index - 1] <= 240 * 60000);
      }
    }
  }
  assert.throws(() => validatePromotionSettings({ maxIntervalMinutes: 20 }));
  assert.throws(() => validatePromotionCampaign(campaignData({ message: '' })));
});

test('daily schedule is created once under concurrent workers and survives restart and config changes', async () => {
  await configure();
  const results = await Promise.all(Array.from({ length: 5 }, () => ensurePromotionDay(now)));
  assert.equal(await models.PromotionDay.countDocuments(), 1);
  assert.deepEqual(results.map(row => row.slots.map(Number)), Array(5).fill(results[0].slots.map(Number)));
  await models.PromotionSettings.updateOne({ _id: 'global' }, { $set: { minDaily: 1, maxDaily: 1 } });
  assert.deepEqual((await ensurePromotionDay(now)).slots.map(Number), results[0].slots.map(Number));
  await models.PromotionDispatch.deleteOne({ _id: '2026-12-28:0' });
  await ensurePromotionDay(now);
  assert.equal(await models.PromotionDispatch.countDocuments(), results[0].slots.length);
});

test('subscription register, device rotation, removal, and promotional opt-outs are respected', async () => {
  await configure(); await campaign();
  assert.equal((await subscribe()).status, 200);
  await subscribe(buyer, 'two');
  assert.equal(await models.PushSubscription.countDocuments({ active: true }), 2);
  const second = await models.PushSubscription.findOne({ device: 'promotion-test-device-two' });
  await models.PushSubscription.updateOne({ _id: second._id }, { $set: { device: 'promotion-test-device-one' } });
  await subscribe();
  assert.equal(await models.PushSubscription.countDocuments({ active: true }), 1);
  await request('/preferences', { marketingPush: false }, buyer, 'customer');
  await fixedPlan(); await schedulePromotions({ now });
  assert.equal(await models.NotificationDelivery.countDocuments({ automation: true }), 0);
  await request('/detach', { device: 'promotion-test-device-one' }, buyer, 'customer');
  assert.equal(await models.PushSubscription.countDocuments({ active: true }), 0);
});

test('one job per user per slot, with one active device, and concurrent instances send only once', async () => {
  await prepare(); await subscribe(buyer, 'two');
  await Promise.all(Array.from({ length: 3 }, () => schedulePromotions({ now })));
  assert.equal(await models.NotificationDelivery.countDocuments({ automation: true }), 1);
  let sends = 0;
  await Promise.all(Array.from({ length: 3 }, () => runPromotionDeliveries({ now: afterSlot, push: async (...args) => { sends++; return accepted(...args); } })));
  assert.equal(sends, 1); assert.equal(await models.NotificationDelivery.countDocuments({ status: 'accepted' }), 1);
  await runDeliveries({ now: afterSlot, push: () => { throw new Error('Legacy worker must not claim automated jobs'); } });
});

test('audience cohorts use real purchases and global plus campaign audience intersection', async () => {
  const old = new Date(+now - 60 * 86400000);
  const accounts = await userModel.create([{ email: 'new@promotions.test' }, { email: 'active@promotions.test' }, { email: 'inactive@promotions.test' }, { email: 'never@promotions.test' }]);
  await userModel.collection.updateMany({ _id: { $in: accounts.slice(1).map(row => row._id) } }, { $set: { createdAt: old } });
  await orderModel.collection.insertMany([{ userId: accounts[1]._id, payment: true, paymentMethod: 'Razorpay', date: +now - 86400000 }, { userId: accounts[2]._id, payment: false, paymentMethod: 'COD', date: +old }, { userId: accounts[3]._id, payment: false, paymentMethod: 'Razorpay', date: +old }]);
  await configure({ audience: 'customers' }); await campaign({ audience: 'inactive' });
  for (let index = 0; index < accounts.length; index++) await subscribe(accounts[index], `cohort-${index}`);
  await fixedPlan(); await schedulePromotions({ now });
  const jobs = await models.NotificationDelivery.find({ automation: true }).lean();
  assert.deepEqual(jobs.map(row => row.recipient), [String(accounts[2]._id)]);
  assert.equal(jobs[0].globalAudience, 'customers');
  assert.equal((await request('/promotions/history?audience=customers')).data.items.length, 1);
  assert.equal(matchesPromotionAudience('new', { createdAt: now }, null, now), true);
  assert.equal(matchesPromotionAudience('never-purchased', {}, null, now), true);
});

test('campaign cooldown and per-user interval prevent repeats and catch-up bursts', async () => {
  await prepare(); await runPromotionDeliveries({ now: afterSlot, push: accepted });
  const later = new Date(+now + 3 * 3600000);
  await models.PromotionDay.updateOne({ _id: '2026-12-28' }, { $push: { slots: later } });
  await schedulePromotions({ now: later });
  assert.equal(await models.NotificationDelivery.countDocuments({ automation: true }), 1, 'same campaign is in cooldown');
  await campaign({ name: 'Second template' });
  await models.PromotionDispatch.updateOne({ _id: '2026-12-28:1' }, { $set: { status: 'pending', processedAfter: '' } });
  await schedulePromotions({ now: later });
  await runPromotionDeliveries({ now: new Date(+later + 1000), push: accepted });
  assert.equal(await models.NotificationDelivery.countDocuments({ status: 'accepted' }), 2);
});

test('four eligible campaigns can reach four pushes without changing legacy marketing limits', async () => {
  await configure({ minDaily: 4, maxDaily: 4 }); await subscribe();
  for (let index = 0; index < 4; index++) await campaign({ name: `Template ${index}` });
  const slots = [0, 2, 4, 6].map(hours => new Date(+now + hours * 3600000)); await fixedPlan(slots);
  for (const time of slots) { await schedulePromotions({ now: time }); await runPromotionDeliveries({ now: new Date(+time + 1000), push: accepted }); }
  const jobs = await models.NotificationDelivery.find({ status: 'accepted' }).lean();
  assert.equal(jobs.length, 4); assert.equal(new Set(jobs.map(job => job.campaignId)).size, 4);
  assert.equal((await models.NotificationBudget.findOne({ _id: `promotion:${buyer._id}:2026-12-28` })).slots.length, 4);
});

test('worker honors withdrawn consent, campaign dates, pauses, deletion, blocked accounts, and device changes', async () => {
  await prepare();
  await request('/preferences', { marketingPush: false }, buyer, 'customer');
  await runPromotionDeliveries({ now: afterSlot, push: () => assert.fail('Opt-out must prevent delivery') });
  assert.equal((await models.NotificationDelivery.findOne({ automation: true })).status, 'cancelled');
  await models.NotificationPreference.deleteMany({});
  await models.NotificationDelivery.updateMany({}, { $set: { status: 'pending' } });
  const template = await models.PromotionCampaign.findOne();
  await request(`/promotions/campaigns/${template._id}/status`, { status: 'paused' });
  assert.equal((await models.NotificationDelivery.findOne({ automation: true })).errorCode, 'CAMPAIGN_PAUSED');
  await models.NotificationDelivery.updateMany({}, { $set: { status: 'pending' } });
  await runPromotionDeliveries({ now: afterSlot, push: () => assert.fail('Paused campaign must not send') });
  assert.equal((await models.NotificationDelivery.findOne()).status, 'cancelled');
});

test('quiet hours, missed slots, disabled automation, and allowed-hour changes never cause late sends', async () => {
  await prepare();
  await models.NotificationPreference.create({ recipient: String(buyer._id), audience: 'customer', quietStart: 9, quietEnd: 12 });
  await runPromotionDeliveries({ now: afterSlot, push: () => assert.fail('Quiet hours must be respected') });
  assert.equal((await models.NotificationDelivery.findOne()).status, 'skipped');
  const late = new Date(+now + 3600000);
  await schedulePromotions({ now: late });
  await models.PromotionSettings.updateOne({ _id: 'global' }, { $set: { enabled: false } });
  await runPromotionDeliveries({ now: late, push: () => assert.fail('Disabled automation must not send') });
  await models.PromotionSettings.updateOne({ _id: 'global' }, { $set: { enabled: true, startHour: 12 } });
  await runPromotionDeliveries({ now: afterSlot, push: () => assert.fail('Outside allowed hours') });
});

test('expired endpoints are deactivated while other recipients continue and explicit transient failures retry', async () => {
  await prepare();
  const other = await userModel.create({ email: 'other@promotions.test' }); await subscribe(other, 'other');
  await models.PromotionDispatch.updateOne({ _id: '2026-12-28:0' }, { $set: { status: 'pending', processedAfter: '' } }); await schedulePromotions({ now });
  await runPromotionDeliveries({ now: afterSlot, push: async (job, ...args) => { if (job.recipient === String(buyer._id)) throw Object.assign(new Error('Expired'), { statusCode: 410 }); return accepted(job, ...args); } });
  assert.equal(await models.PushSubscription.countDocuments({ recipient: String(buyer._id), active: true }), 0);
  assert.equal(await models.NotificationDelivery.countDocuments({ status: 'failed', errorCode: 'HTTP_410' }), 1);
  assert.equal(await models.NotificationDelivery.countDocuments({ status: 'accepted' }), 1);
  await models.NotificationDelivery.updateOne({ recipient: String(other._id) }, { $set: { status: 'pending', attempts: 0 } });
  await runPromotionDeliveries({ now: afterSlot, push: async () => { throw Object.assign(new Error('Provider unavailable'), { statusCode: 503 }); } });
  assert.equal((await models.NotificationDelivery.findOne({ recipient: String(other._id) })).status, 'retry');
  await runPromotionDeliveries({ now: new Date(+afterSlot + 61000), push: accepted });
  assert.equal((await models.NotificationDelivery.findOne({ recipient: String(other._id) })).attempts, 2);
});

test('ambiguous failures and interrupted provider calls are never automatically resent', async () => {
  await prepare(); let calls = 0;
  await runPromotionDeliveries({ now: afterSlot, push: async () => { calls++; throw new Error('Connection reset after write'); } });
  assert.equal((await models.NotificationDelivery.findOne()).status, 'uncertain');
  await runPromotionDeliveries({ now: new Date(+afterSlot + 60000), push: async () => { calls++; return { status: 'accepted' }; } });
  assert.equal(calls, 1);
  await models.NotificationDelivery.updateMany({}, { $set: { status: 'sending', lease: 'dead-process', leaseUntil: new Date(+now - 1) } });
  await runPromotionDeliveries({ now: afterSlot, push: () => assert.fail('Ambiguous crash must not resend') });
  assert.equal((await models.NotificationDelivery.findOne()).errorCode, 'PROVIDER_RESULT_UNKNOWN');
});

test('separate processes recover expansion cursors and safely compete for persistent delivery jobs', async () => {
  await configure(); await campaign(); await fixedPlan();
  const users = Array.from({ length: 230 }, (_, index) => ({ _id: new mongoose.Types.ObjectId(), email: `batch-${index}@promotions.test`, role: 'user', createdAt: now }));
  await userModel.collection.insertMany(users);
  await models.PushSubscription.insertMany(users.map((user, index) => ({ endpointHash: `batch-${index}`, recipient: String(user._id), audience: 'customer', active: true, endpoint: `https://fcm.googleapis.com/fcm/send/batch-${index}`, keys: { p256dh: vapid.publicKey, auth: randomBytes(16).toString('base64url') }, updatedAt: now })));
  await child('schedule', now);
  assert.equal(await models.NotificationDelivery.countDocuments({ automation: true }), 100);
  await child('schedule', now); await child('schedule', now); await child('schedule', now);
  assert.equal(await models.NotificationDelivery.countDocuments({ automation: true }), 230);
  assert.equal((await models.PromotionDispatch.findOne()).status, 'queued');
  for (let round = 0; round < 2; round++) await Promise.all([child('deliver'), child('deliver')]);
  assert.equal(await models.NotificationDelivery.countDocuments({ status: 'accepted' }), 230);
  assert.equal(await mongoose.connection.collection('testproviderattempts').countDocuments(), 230);
});

test('batched audience expansion avoids a per-recipient user, order, or preference read', async () => {
  await configure(); await campaign(); await fixedPlan();
  const users = Array.from({ length: 40 }, (_, index) => ({ _id: new mongoose.Types.ObjectId(), email: `query-${index}@promotions.test`, role: 'user', createdAt: now }));
  await userModel.collection.insertMany(users);
  await models.PushSubscription.insertMany(users.map((user, index) => ({ endpointHash: `query-${index}`, recipient: String(user._id), audience: 'customer', active: true })));
  const reads = [];
  mongoose.set('debug', (collection, method) => { if (['find', 'findOne', 'aggregate'].includes(method)) reads.push(`${collection}:${method}`); });
  try { await schedulePromotions({ now }); }
  finally { mongoose.set('debug', false); }
  assert.equal(reads.filter(row => row === 'users:find').length, 1);
  assert.equal(reads.filter(row => row === 'orders:aggregate').length, 1);
  assert.equal(reads.filter(row => row === 'notificationpreferences:find').length, 1);
  assert.equal(await models.NotificationDelivery.countDocuments({ automation: true }), 40);
});

test('transport sends admin content, scoped clicks, campaign image, safe destination, and bounded TTL', async () => {
  await prepare(); Object.assign(process.env, { VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: 'mailto:test@example.test' });
  const job = await models.NotificationDelivery.findOne().lean(), event = await models.NotificationEvent.findById(job.eventKey).lean(), subscription = await models.PushSubscription.findById(job.subscription).select('+endpoint +keys').lean();
  event.data.image = 'https://images.example.test/banner.webp';
  assert.equal(eventLink(event, 'customer'), '/products/nightwear?sort=new');
  const provider = nock('https://fcm.googleapis.com').post('/fcm/send/promotion-test-one').matchHeader('TTL', value => Number(value) <= 900).reply(201);
  assert.equal((await sendNotificationPush(job, event, subscription, afterSlot)).status, 'accepted');
  assert.ok(provider.isDone());
  const token = scopedToken('push-click', { delivery: job._id, subscription: String(subscription._id), recipient: job.recipient, audience: 'customer' });
  assert.equal(readScopedToken(token, 'push-click').delivery, job._id);
  const response = await fetch(base + '/api/notifications/push-click', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
  assert.equal(response.status, 200); assert.ok((await models.NotificationDelivery.findById(job._id)).clickedAt);
  assert.equal((await fetch(base + '/api/notifications/push-click', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: token + 'invalid' }) })).status, 400);
});

test('analytics and filterable history report accepted, failed, unknown, and reliable clicks without private subscriptions', async () => {
  await prepare(); await runPromotionDeliveries({ now: afterSlot, push: accepted });
  const stats = await request('/promotions/analytics');
  assert.equal(stats.status, 200); assert.equal(stats.data.analytics.activeSubscribedUsers, 1); assert.equal(stats.data.analytics.activeSubscriptions, 1);
  assert.equal(stats.data.analytics.counts.accepted, 1);
  assert.equal((await request('/promotions/history?status=accepted')).data.items.length, 1);
  assert.equal((await request('/promotions/history?status=failed')).data.items.length, 0);
  assert.equal((await request('/promotions/history?audience=unknown')).status, 400);
  assert.doesNotMatch(JSON.stringify((await request('/promotions/history')).data), /endpoint|sessionHash|p256dh|privateKey/);
});

test('recipient blocking, device rebinding, campaign expiry, and global disable cancel pending sends', async () => {
  await prepare();
  const reset = () => models.NotificationDelivery.updateMany({}, { $set: { status: 'pending' } });
  const noPush = () => assert.fail('Ineligible recipients must never reach the provider');
  await userModel.updateOne({ _id: buyer._id }, { $set: { isBlocked: true } });
  await runPromotionDeliveries({ now: afterSlot, push: noPush });
  assert.equal((await models.NotificationDelivery.findOne()).status, 'cancelled');
  await userModel.updateOne({ _id: buyer._id }, { $set: { isBlocked: false } }); await reset();
  await models.PushSubscription.updateMany({}, { $set: { recipient: String(owner._id) } });
  await runPromotionDeliveries({ now: afterSlot, push: noPush });
  assert.equal((await models.NotificationDelivery.findOne()).errorCode, 'DEVICE_DISABLED');
  await models.PushSubscription.updateMany({}, { $set: { recipient: String(buyer._id) } }); await reset();
  await models.PromotionCampaign.updateMany({}, { $set: { endAt: now } });
  await runPromotionDeliveries({ now: afterSlot, push: noPush });
  assert.equal((await models.NotificationDelivery.findOne()).status, 'cancelled');
  await reset(); await request('/promotions/settings', { enabled: false });
  assert.equal((await models.NotificationDelivery.findOne()).errorCode, 'AUTOMATION_DISABLED');
});

test('explicit transient errors stop after three attempts and a missed pending slot is skipped on restart', async () => {
  await prepare(); let calls = 0;
  const failed = async () => { calls++; throw Object.assign(new Error('Rejected'), { statusCode: 503 }); };
  for (const minutes of [0, 2, 7]) await runPromotionDeliveries({ now: new Date(+afterSlot + minutes * 60000), push: failed });
  const job = await models.NotificationDelivery.findOne();
  assert.equal(calls, 3); assert.equal(job.attempts, 3); assert.equal(job.status, 'failed');
  await models.NotificationDelivery.updateMany({}, { $set: { status: 'pending' } });
  const late = new Date(+now + 16 * 60000);
  await runPromotionDeliveries({ now: late, push: () => assert.fail('Missed slot must not be replayed') });
  assert.equal((await models.NotificationDelivery.findOne()).status, 'skipped');
  await models.PromotionDispatch.updateMany({}, { $set: { status: 'pending' } });
  await schedulePromotions({ now: late });
  assert.equal((await models.PromotionDispatch.findOne()).errorCode, 'MISSED_SLOT');
});

test('minimum delivery spacing and atomic daily cap also protect recovered duplicate expansion windows', async () => {
  await prepare({ maxDaily: 1, minDaily: 1 });
  const source = await models.NotificationDelivery.findOne().lean();
  await models.NotificationBudget.create({ _id: `promotion:${buyer._id}:2026-12-28`, slots: ['already-counted'], expiresAt: new Date(+now + 86400000) });
  await runPromotionDeliveries({ now: afterSlot, push: () => assert.fail('Daily cap reached') });
  assert.equal((await models.NotificationDelivery.findOne()).errorCode, 'DAILY_LIMIT');
  await models.NotificationBudget.deleteMany({});
  await models.PromotionUserState.updateOne({ _id: String(buyer._id) }, { $set: { activeJob: 'previous-job', lastAttemptAt: new Date(+now - 60000), campaigns: {} } });
  await models.NotificationDelivery.updateOne({ _id: source._id }, { $set: { status: 'pending' } });
  await runPromotionDeliveries({ now: afterSlot, push: () => assert.fail('Spacing must prevent catch-up burst') });
  assert.equal((await models.NotificationDelivery.findOne()).errorCode, 'COOLDOWN_OR_INTERVAL');
});

test('opt-out fences a job already prepared by another worker before provider I/O', async () => {
  await prepare();
  const original = models.PromotionUserState.findOneAndUpdate;
  let withdrawn = false, sends = 0;
  models.PromotionUserState.findOneAndUpdate = async function (...args) {
    if (!withdrawn) { withdrawn = true; await request('/preferences', { marketingPush: false }, buyer, 'customer'); }
    return original.apply(this, args);
  };
  try { await runPromotionDeliveries({ now: afterSlot, push: async () => { sends++; return { status: 'accepted' }; } }); }
  finally { models.PromotionUserState.findOneAndUpdate = original; }
  assert.equal(sends, 0); assert.equal((await models.NotificationDelivery.findOne()).errorCode, 'CONSENT_WITHDRAWN');
});

test('history paginates stable equal timestamps and rejects invalid dates and cursors', async () => {
  await prepare();
  const original = await models.NotificationDelivery.findOne().lean();
  await models.NotificationDelivery.insertMany(Array.from({ length: 27 }, (_, index) => ({ ...original, _id: String(index + 1).padStart(64, '0'), eventKey: `history-fixture-${index}`, createdAt: now, updatedAt: now })));
  const first = await request('/promotions/history?audience=all');
  assert.equal(first.data.items.length, 25); assert.ok(first.data.next);
  const second = await request('/promotions/history?audience=all&before=' + first.data.next);
  assert.equal(second.data.items.length, 3);
  assert.equal(new Set([...first.data.items, ...second.data.items].map(row => row._id)).size, 28);
  for (const query of ['from=2026-99-99', 'from=2026-02-30', 'before=invalid', 'status=displayed']) assert.equal((await request('/promotions/history?' + query)).status, 400);
});

test('concurrent partial setting edits persist a complete valid configuration', async () => {
  await configure();
  const results = await Promise.all([request('/promotions/settings', { minDaily: 4 }), request('/promotions/settings', { maxDaily: 3 })]);
  assert.ok(results.every(result => result.status === 200 || result.status === 400));
  const settings = await models.PromotionSettings.findById('global').lean();
  assert.ok(settings.minDaily <= settings.maxDaily);
  assert.doesNotThrow(() => validatePromotionSettings({}, settings));
});

async function manualPromotion(key) {
  const event = await models.NotificationEvent.create({ _id: key, event: 'marketing.sale', source: 'user', sourceId: String(buyer._id), customerId: String(buyer._id), data: {}, occurredAt: now, expandedAt: now });
  const subscription = await models.PushSubscription.findOne({ recipient: String(buyer._id), active: true });
  await queueDelivery(event.toObject(), String(buyer._id), 'push', subscription._id);
}

test('existing sale pushes and automatic campaigns share the configured daily push maximum', async () => {
  await configure({ minDaily: 4, maxDaily: 4 }); await subscribe();
  for (let index = 0; index < 4; index++) await campaign({ name: `Shared cap template ${index}` });
  const slots = [1, 3, 5, 7].map(hours => new Date(+now + hours * 3600000)); await fixedPlan(slots);
  await manualPromotion('existing-sale-one'); await manualPromotion('existing-sale-two');
  let sends = 0;
  const push = async (...args) => { sends++; return accepted(...args); };
  await runDeliveries({ now: afterSlot, push });
  assert.equal(sends, 2);
  for (const time of slots) { await schedulePromotions({ now: time }); await runPromotionDeliveries({ now: new Date(+time + 1000), push }); }
  assert.equal(sends, 4);
  assert.equal(await models.NotificationDelivery.countDocuments({ automation: true, status: 'accepted' }), 2);
  assert.equal((await models.NotificationBudget.findById(`promotion:${buyer._id}:2026-12-28`)).slots.length, 4);
});

test('concurrent legacy and automated workers cannot exceed a shared promotional push cap', async () => {
  await prepare(); await manualPromotion('simultaneous-sale');
  await models.NotificationBudget.create({ _id: `promotion:${buyer._id}:2026-12-28`, slots: ['earlier-one', 'earlier-two', 'earlier-three'], expiresAt: new Date(+now + 86400000) });
  let sends = 0;
  const push = async (...args) => { sends++; return accepted(...args); };
  await Promise.all([runDeliveries({ now: afterSlot, push }), runPromotionDeliveries({ now: afterSlot, push })]);
  assert.equal(sends, 1);
  assert.equal((await models.NotificationBudget.findById(`promotion:${buyer._id}:2026-12-28`)).slots.length, 4);
});
