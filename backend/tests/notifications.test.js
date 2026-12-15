import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import nock from 'nock';
import * as webpush from 'web-push';
import { MongoMemoryServer } from 'mongodb-memory-server';
import userModel from '../models/userModel.js';
import orderModel from '../models/orderModel.js';
import productModel from '../models/productModel.js';
import { ticketModel } from '../models/ticketModel.js';
import reviewModel from '../models/reviewModel.js';
import couponModel from '../models/couponModel.js';
import cmsModel from '../models/cmsModel.js';
import { userToken, envToken } from '../utils/authTokens.js';
import * as models from '../notifications/models.js';
import { recordEvent, drainOutboxes, expandEvents, eventLink } from '../notifications/events.js';
import { runDeliveries, reserveMarketingSlot } from '../notifications/worker.js';
import { scheduleReturnAlerts, scheduleDigest, expandCampaigns } from '../notifications/schedule.js';
import { digest, businessEvents } from '../notifications/outbox.js';
import { localTime, quietUntil, optedIn } from '../notifications/policy.js';
import { NOTIFICATION_CATALOG, NOTIFICATION_CATEGORIES } from '../../shared/notifications.js';
import { sendNotificationEmail, sendNotificationPush, scopedToken } from '../notifications/transport.js';
import { rejectUnsafeInput } from '../middleware/security.js';

Object.assign(process.env, { JWT_SECRET: 'notification-tests-only-secret-not-for-live-use', RESEND_API_KEY: 're_local', NODE_ENV: 'test', SHIPROCKET_WEBHOOK_SECRET: 'local-hook', RAZORPAY_KEY_ID: 'rzp_test_local', RAZORPAY_KEY_SECRET: 'local-secret', STRIPE_SECRET_KEY: 'sk_test_local' });
const { default: router } = await import('../notifications/routes.js');
const { default: orderRouter } = await import('../routes/orderRoute.js');
const { default: userRouter } = await import('../routes/userRoute.js');
let database, server, base, buyer, other, owner, warehouse, support;
const now = new Date('2026-12-10T06:30:00Z');
const request = async (audience, path, body, account = buyer, extra = {}) => {
  const response = await fetch(`${base}/api/notifications/${audience}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(account ? { token: userToken(account, audience === 'admin' ? 'admin' : 'customer') } : {}), ...extra }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
};
const makeOrder = (extra = {}) => orderModel.create({ userId: buyer._id, paymentMethod: 'COD', orderStatus: 'Processing', orderTotal: 500, date: now.getTime(), address: { name: 'Private buyer', address: 'Private address' }, items: [{ productId: new mongoose.Types.ObjectId(), quantity: 1, price: 500, name: 'PRIVATE PRODUCT', size: 'PRIVATE SIZE', image: 'private.png' }], ...extra });
const event = (name, extra = {}) => ({ _id: digest([name, extra.sourceId || 'test', extra.customerId || String(buyer._id)]), event: name, source: 'user', sourceId: String(buyer._id), customerId: String(buyer._id), data: {}, occurredAt: now, ...extra });
const expand = async () => { await drainOutboxes(); await expandEvents(now); };
const subscribe = async (account = buyer, audience = 'customer', endpoint = 'https://fcm.googleapis.com/fcm/send/local-test-device') => {
  const key = webpush.generateVAPIDKeys().publicKey;
  return request(audience, '/subscribe', { origin: audience === 'admin' ? 'https://admin.example.test' : 'https://shop.example.test', device: 'local-test-device-0001', subscription: { endpoint, keys: { p256dh: key, auth: randomBytes(16).toString('base64url') } } }, account);
};

before(async () => {
  nock.disableNetConnect(); nock.enableNetConnect(/127\.0\.0\.1/);
  database = await MongoMemoryServer.create(); await mongoose.connect(database.getUri(), { dbName: 'notification-tests' });
  for (const model of Object.values(models)) await model.init();
  const app = express(); app.use(express.json()); app.use(rejectUnsafeInput); app.use('/api/notifications', router); app.use('/api/order', orderRouter); app.use('/api/user', userRouter);
  app.use((error, _req, res, _next) => { console.error('Local notification test failure', error.name, error.message); res.status(500).json({ success: false, message: 'Local test error' }); });
  server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); base = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(async () => {
  nock.cleanAll(); process.env.NOTIFICATIONS_ENABLED = 'false';
  Object.assign(process.env, { NOTIFICATION_EMAIL_ENABLED: 'true', NOTIFICATION_EMAIL_FROM: 'test@notifications.test', NOTIFICATION_API_URL: 'https://api.example.test', STOREFRONT_URL: 'https://shop.example.test', ADMIN_URL: 'https://admin.example.test', NOTIFICATION_TIMEZONE: 'Asia/Kolkata', ADMIN_EMAIL: '', ADMIN_PASSWORD: '' });
  delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY;
  await Promise.all(Object.values(mongoose.connection.collections).map(collection => collection.deleteMany({})));
  [buyer, other, owner, warehouse, support] = await userModel.create([{ email: 'buyer@notification.test', name: 'Private Buyer', password: 'test' }, { email: 'other@notification.test', name: 'Other Buyer' }, { email: 'owner@notification.test', role: 'admin' }, { email: 'warehouse@notification.test', role: 'staff', permissions: ['/list', '/return-requests'] }, { email: 'support@notification.test', role: 'staff', permissions: ['/tickets'] }]);
  process.env.NOTIFICATIONS_ENABLED = 'true';
});
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); await mongoose.disconnect(); await database?.stop(); nock.cleanAll(); nock.enableNetConnect(); });

test('business writes atomically retain event envelopes and never expose them in customer JSON', async () => {
  const order = await makeOrder();
  assert.equal(order.toJSON().notificationOutbox, undefined);
  assert.equal(order.toObject().notificationOutbox, undefined);
  assert.equal((await orderModel.collection.findOne({ _id: order._id })).notificationOutbox.length, 2);
  await orderModel.updateOne({ _id: order._id }, { $set: { shiprocketStatus: 'AWB_ASSIGNED' } });
  const loaded = await orderModel.findById(order._id); loaded.shiprocketStatus = 'PICKED UP'; await loaded.save();
  assert.equal((await orderModel.collection.findOne({ _id: order._id })).notificationOutbox.length, 4);
  await expand(); await expand();
  assert.equal(await models.NotificationEvent.countDocuments({ sourceId: String(order._id) }), 4);
  assert.equal(await models.Notification.countDocuments({ recipient: String(buyer._id), event: 'shipping.packed' }), 1);
  assert.equal(await models.Notification.countDocuments({ recipient: String(buyer._id), event: 'shipping.dispatched' }), 1);
});

test('repeated verified courier webhooks and payment claims create one event per confirmed transition', async () => {
  const order = await makeOrder({ paymentMethod: 'Razorpay' });
  await Promise.all(Array.from({ length: 3 }, () => orderModel.findOneAndUpdate({ _id: order._id, payment: false }, { $set: { payment: true, orderStatus: 'Confirmed' } })));
  for (const current_status of ['AWB ASSIGNED', 'PICKED UP', 'PICKED UP', 'IN TRANSIT', 'IN TRANSIT', 'DELIVERED', 'DELIVERED']) {
    const response = await fetch(base + '/api/order/shiprocket-webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': 'local-hook' }, body: JSON.stringify({ order_id: String(order._id), current_status, current_timestamp: now.toISOString() }) });
    assert.equal(response.status, 200);
  }
  await expand();
  for (const name of ['payment.succeeded', 'shipping.dispatched', 'shipping.transit', 'shipping.delivered', 'admin.order']) assert.equal(await models.NotificationEvent.countDocuments({ event: name, sourceId: String(order._id) }), 1, name);
  const queue = await models.NotificationDelivery.find({ event: 'shipping.delivered', recipient: String(buyer._id), channel: 'email' }); assert.equal(queue.length, 1);
});

test('feed, read, pagination, preferences and audience isolation enforce authenticated ownership', async () => {
  await makeOrder(); await expand();
  assert.equal((await request('customer', '/feed', undefined, null)).status, 401);
  const feed = await request('customer', '/feed'); assert.equal(feed.data.unread, 1);
  const id = String(feed.data.items[0]._id);
  assert.equal((await request('customer', '/read', { id }, other)).status, 404);
  assert.equal((await request('admin', '/feed', undefined, buyer)).status, 401);
  assert.equal((await request('customer', '/feed?before=' + id, undefined, other)).status, 400);
  await request('customer', '/read', { all: true }); assert.equal((await request('customer', '/feed')).data.unread, 0);
  assert.equal((await request('admin', '/feed', undefined, owner)).data.unread, 1);
  assert.equal((await request('customer', '/preferences', { marketingEmail: 'yes' })).status, 400);
  assert.equal((await request('customer', '/preferences', { timezone: 'bad/timezone' })).status, 400);
  await request('customer', '/preferences', { marketingEmail: false, engagementPush: false });
  assert.equal((await request('customer', '/preferences')).data.preferences.marketingEmail, false);
  assert.equal((await request('customer', '/preferences', undefined, other)).data.preferences.marketingEmail, true);
  assert.equal(await models.NotificationConsent.countDocuments({ recipient: String(buyer._id) }), 2);
  assert.equal((await models.NotificationPreference.findOne({ recipient: String(buyer._id) }).select('+consentHistory')).consentHistory.length, 2);
});

test('customer channels default to enabled and queue and deliver without saving settings', async () => {
  const customer = (await request('customer', '/preferences')).data.preferences;
  const admin = (await request('admin', '/preferences', undefined, owner)).data.preferences;
  for (const field of ['marketingEmail', 'marketingPush', 'engagementEmail', 'engagementPush']) {
    assert.equal(customer[field], true, field);
    assert.equal(admin[field], true, field);
  }
  assert.equal(admin.sound, true);
  for (const category of NOTIFICATION_CATEGORIES) assert.deepEqual(customer.categories[category], { email: true, push: true });
  assert.equal(await models.NotificationPreference.countDocuments(), 0);
  assert.equal(await models.NotificationConsent.countDocuments(), 0);
  await subscribe();
  await recordEvent(event('marketing.sale')); await expandEvents(now);
  assert.equal(await models.NotificationDelivery.countDocuments({ channel: 'email' }), 1);
  assert.equal(await models.NotificationDelivery.countDocuments({ channel: 'push' }), 1);
  let emails = 0, pushes = 0;
  await runDeliveries({ now, email: async () => { emails++; return { status: 'accepted' }; }, push: async () => { pushes++; return { status: 'accepted' }; } });
  assert.equal(emails, 1); assert.equal(pushes, 1);
  assert.equal(await models.NotificationDelivery.countDocuments({ status: 'accepted' }), 2);
  assert.equal(await models.NotificationPreference.countDocuments(), 0);
});

test('partial preferences preserve customer defaults and honor saved and legacy opt-outs', async () => {
  await subscribe();
  await request('customer', '/preferences', { marketingEmail: false });
  const saved = (await request('customer', '/preferences')).data.preferences;
  assert.equal(saved.marketingEmail, false);
  for (const field of ['marketingPush', 'engagementEmail', 'engagementPush']) assert.equal(saved[field], true, field);
  assert.equal((await models.NotificationConsent.findOne({ recipient: String(buyer._id), channel: 'marketingEmail' })).enabled, false);
  const order = await makeOrder({ orderStatus: 'Delivered', deliveredAt: new Date(now - 6 * 86400000) });
  await recordEvent(event('review.request', { source: 'order', sourceId: String(order._id) }));
  await recordEvent(event('marketing.sale')); await expandEvents(now);
  assert.equal(await models.NotificationDelivery.countDocuments({ event: 'review.request' }), 2);
  assert.equal(await models.NotificationDelivery.countDocuments({ event: 'marketing.sale', channel: 'email' }), 0);
  assert.equal(await models.NotificationDelivery.countDocuments({ event: 'marketing.sale', channel: 'push' }), 1);
  await models.NotificationPreference.collection.insertOne({ recipient: String(other._id), audience: 'customer', marketingEmail: false, marketingPush: false, engagementEmail: false, engagementPush: false, categories: { shipping: { push: false } } });
  const legacy = (await request('customer', '/preferences', undefined, other)).data.preferences;
  for (const field of ['marketingEmail', 'marketingPush', 'engagementEmail', 'engagementPush']) assert.equal(legacy[field], false, field);
  assert.equal(legacy.categories.shipping.push, false);
  assert.equal(legacy.categories.shipping.email, true);
  assert.deepEqual(legacy.categories.orders, { email: true, push: true });
});

test('every catalog type defaults to enabled and partial admin settings preserve default sound', async () => {
  for (const [audience, account] of [['customer', buyer], ['admin', owner]]) {
    const { preferences } = (await request(audience, '/preferences', undefined, account)).data;
    for (const [event, definition] of Object.entries(NOTIFICATION_CATALOG).filter(([, definition]) => definition.audience === audience)) {
      for (const channel of definition.channels.filter(channel => channel !== 'bell')) {
        assert.equal(preferences.categories[definition.category][channel], true, `${event} ${channel}`);
        assert.equal(optedIn(definition, channel, null), true, `${event} ${channel} without settings`);
      }
    }
  }
  await request('admin', '/preferences', { timezone: 'UTC', categories: { stock: { email: false } } }, owner);
  const partial = (await request('admin', '/preferences', undefined, owner)).data.preferences;
  assert.equal(partial.sound, true);
  assert.deepEqual(partial.categories.stock, { email: false, push: true });
  assert.deepEqual(partial.categories.orders, { email: true, push: true });
  await request('admin', '/preferences', { sound: false }, owner);
  assert.equal((await request('admin', '/preferences', undefined, owner)).data.preferences.sound, false);
  await request('admin', '/preferences', { timezone: 'Asia/Kolkata' }, owner);
  assert.equal((await request('admin', '/preferences', undefined, owner)).data.preferences.sound, false);
});

test('admin permission routing, revocation and campaign authorization use current permissions', async () => {
  for (const name of ['admin.stock.low', 'admin.message', 'admin.order']) await recordEvent(event(name));
  await expandEvents();
  assert.deepEqual((await request('admin', '/feed', undefined, warehouse)).data.items.map(item => item.category), ['stock']);
  assert.deepEqual((await request('admin', '/feed', undefined, support)).data.items.map(item => item.category), ['support']);
  assert.equal((await request('admin', '/campaigns', undefined, support)).status, 403);
  await userModel.updateOne({ _id: warehouse._id }, { $set: { permissions: [] } });
  assert.equal((await request('admin', '/feed', undefined, warehouse)).data.unread, 0);
  assert.equal((await request('admin', '/campaigns', { kind: 'sale', segment: 'all' }, owner)).data.success, true);
});

test('device subscriptions switch accounts without exposing endpoints or keys, detach on logout, reject SSRF', async () => {
  assert.equal((await subscribe()).status, 200);
  await subscribe(other);
  assert.equal(await models.PushSubscription.countDocuments({ recipient: String(buyer._id), active: true }), 0);
  assert.equal(await models.PushSubscription.countDocuments({ recipient: String(other._id), active: true }), 1);
  const row = await models.PushSubscription.findOne().lean(); assert.equal(row.endpoint, undefined); assert.equal(row.keys, undefined);
  await request('customer', '/detach', { device: 'local-test-device-0001' }, buyer);
  assert.equal(await models.PushSubscription.countDocuments({ active: true }), 1);
  await request('customer', '/detach', { device: 'local-test-device-0001' }, other);
  assert.equal(await models.PushSubscription.countDocuments({ active: true }), 0);
  assert.equal((await subscribe(buyer, 'customer', 'http://127.0.0.1/private')).status, 400);
  assert.equal((await subscribe(buyer, 'customer', 'https://example.test/private')).status, 400);
});

test('production storefront subscriptions accept the Febeul apex and www origins', async () => {
  const previousEnvironment = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    for (const [configured, origin] of [['https://febeul.com', 'https://www.febeul.com'], ['https://www.febeul.com', 'https://febeul.com']]) {
      process.env.STOREFRONT_URL = configured;
      const response = await request('customer', '/subscribe', { origin, device: 'local-origin-test-0001', subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/local-origin-test', keys: { p256dh: webpush.generateVAPIDKeys().publicKey, auth: randomBytes(16).toString('base64url') } } }, buyer, { Origin: origin });
      assert.equal(response.status, 200);
      assert.equal((await models.PushSubscription.findOne({ recipient: String(buyer._id), active: true })).origin, origin);
    }
  } finally { process.env.NODE_ENV = previousEnvironment; }
});

test('storefront origin aliases reject lookalikes, mismatched headers and admin crossover', async () => {
  process.env.STOREFRONT_URL = 'https://www.febeul.com';
  const payload = origin => ({ origin, device: 'local-origin-test-0001', subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/local-origin-test', keys: { p256dh: webpush.generateVAPIDKeys().publicKey, auth: randomBytes(16).toString('base64url') } } });
  assert.equal((await request('customer', '/subscribe', payload('https://febeul.com.attacker.test'), buyer, { Origin: 'https://febeul.com.attacker.test' })).status, 400);
  assert.equal((await request('customer', '/subscribe', payload('https://www.febeul.com'), buyer, { Origin: 'https://febeul.com' })).status, 400);
  assert.equal((await request('admin', '/subscribe', payload('https://www.febeul.com'), owner, { Origin: 'https://www.febeul.com' })).status, 400);
  assert.equal(await models.PushSubscription.countDocuments(), 0);
});

test('admin page counts cover all unread history and remain independent of feed filters and pagination', async () => {
  const recipient = String(owner._id), createdAt = new Date(Date.now() - 60000);
  const row = (key, link, extra = {}) => ({ recipient, audience: 'admin', eventKey: key, event: 'admin.order', category: 'orders', permission: '/orders', title: 'Activity update', body: 'Review this activity.', link, createdAt, ...extra });
  await models.Notification.insertMany([
    ...Array.from({ length: 26 }, (_, index) => row(`order-${index}`, `/orders?record=${new mongoose.Types.ObjectId()}`)),
    ...Array.from({ length: 3 }, (_, index) => row(`stock-${index}`, '/list', { category: 'stock', permission: '/list' })),
    row('return-1', '/return-requests?record=650000000000000000000011', { permission: '/return-requests' }),
    row('return-2', '/return-requests', { permission: '/return-requests' }),
    row('refund-1', '/refund-requests', { permission: '/refund-requests' }),
    row('review-1', '/reviews', { permission: '/reviews' }), row('review-2', '/reviews', { permission: '/reviews' }),
    row('ticket-1', '/tickets', { permission: '/tickets' }), row('test-1', '/notifications'),
    row('already-read', '/orders', { readAt: createdAt }),
    row('other-admin', '/orders', { recipient: String(other._id) }),
    row('customer-record', '/orders', { audience: 'customer' }),
  ]);
  const feed = await request('admin', '/feed', undefined, owner);
  assert.equal(feed.status, 200);
  assert.equal(feed.data.items.length, 20);
  assert.equal(feed.data.unread, 36);
  assert.deepEqual(feed.data.unreadByPage, { '/orders': 26, '/list': 3, '/return-requests': 2, '/refund-requests': 1, '/reviews': 2, '/tickets': 1, '/notifications': 1 });
  const filtered = await request('admin', '/feed?category=stock', undefined, owner);
  assert.equal(filtered.data.items.length, 3);
  assert.deepEqual(filtered.data.unreadByPage, feed.data.unreadByPage);
  const next = await request('admin', `/feed?before=${feed.data.next}`, undefined, owner);
  assert.deepEqual(next.data.unreadByPage, feed.data.unreadByPage);
  assert.equal((await request('admin', '/feed', undefined, null)).status, 401);
});

test('opening an activity page marks only that admin page read and preserves later arrivals and other audiences', async () => {
  const recipient = String(owner._id), createdAt = new Date(Date.now() - 60000);
  const row = (eventKey, link, extra = {}) => ({ recipient, audience: 'admin', eventKey, event: 'admin.order', permission: '/orders', category: 'orders', link, createdAt, ...extra });
  const [order, stock, later, someoneElse, customerRecord] = await models.Notification.insertMany([
    row('page-order', '/orders?record=650000000000000000000011'),
    row('page-stock', '/list', { permission: '/list' }),
    row('later-order', '/orders', { createdAt: new Date(Date.now() + 60000) }),
    row('other-owner', '/orders', { recipient: String(other._id) }),
    row('customer-audience', '/orders', { audience: 'customer' }),
  ]);
  for (const page of ['/notifications', '/orders/anything', 'https://example.test/orders', { $ne: null }]) {
    assert.equal((await request('admin', '/read-page', { page }, owner)).status, 400);
  }
  const result = await request('admin', '/read-page', { page: '/orders' }, owner);
  assert.equal(result.status, 200); assert.equal(result.data.updated, 1);
  assert.ok((await models.Notification.findById(order._id)).readAt);
  for (const untouched of [stock, later, someoneElse, customerRecord]) assert.equal((await models.Notification.findById(untouched._id)).readAt ?? null, null);
  const remaining = await request('admin', '/feed', undefined, owner);
  assert.deepEqual(remaining.data.unreadByPage, { '/orders': 1, '/list': 1 });
  assert.equal((await request('admin', '/read-page', { page: '/orders' }, owner)).data.updated, 0);
});

test('staff page counts and acknowledgements honor permissions and permission revocation', async () => {
  const recipient = String(support._id), createdAt = new Date(Date.now() - 60000);
  const row = (eventKey, link, permission) => ({ recipient, audience: 'admin', eventKey, event: 'admin.message', category: 'support', link, permission, createdAt });
  const [hidden] = await models.Notification.insertMany([
    row('hidden-order', '/orders', '/orders'), row('allowed-ticket-1', '/tickets?record=650000000000000000000011', '/tickets'), row('allowed-ticket-2', '/tickets', '/tickets'),
  ]);
  const feed = await request('admin', '/feed', undefined, support);
  assert.equal(feed.data.unread, 2);
  assert.deepEqual(feed.data.unreadByPage, { '/tickets': 2 });
  assert.equal((await request('admin', '/read-page', { page: '/orders' }, support)).status, 403);
  assert.equal((await request('admin', '/read-page', { page: '/tickets' }, support)).data.updated, 2);
  assert.equal((await models.Notification.findById(hidden._id)).readAt ?? null, null);
  await models.Notification.create(row('revoked-ticket', '/tickets', '/tickets'));
  await userModel.updateOne({ _id: support._id }, { $set: { permissions: [] } });
  assert.deepEqual((await request('admin', '/feed', undefined, support)).data.unreadByPage, {});
  assert.equal((await request('admin', '/read-page', { page: '/tickets' }, support)).status, 403);
});

test('transient provider failures retry three times with backoff and sanitized attempt logs', async () => {
  await recordEvent(event('account.profile')); await expandEvents();
  let calls = 0; const failing = async () => { calls++; const error = new Error('PRIVATE PROVIDER RESPONSE'); error.statusCode = 503; throw error; };
  for (const minute of [0, 1, 5]) await runDeliveries({ now: new Date(now.getTime() + minute * 60000), email: failing });
  const job = await models.NotificationDelivery.findOne(); assert.equal(calls, 3); assert.equal(job.status, 'failed'); assert.equal(job.attempts, 3);
  assert.equal(job.attemptHistory.length, 3); assert.equal(JSON.stringify(job).includes('PRIVATE PROVIDER RESPONSE'), false);
  await runDeliveries({ now: new Date(now.getTime() + 86400000), email: failing }); assert.equal(calls, 3);
});

test('404 and 410 permanently disable push devices; email fallback cannot duplicate an existing email', async () => {
  await subscribe(); await recordEvent(event('order.placed')); await expandEvents();
  const gone = async () => { const error = new Error(); error.statusCode = 410; throw error; };
  await runDeliveries({ now, push: gone, email: async () => ({ status: 'accepted', acceptedAt: now }) });
  assert.equal(await models.PushSubscription.countDocuments({ active: true }), 0);
  assert.equal(await models.NotificationDelivery.countDocuments({ event: 'order.placed', channel: 'email' }), 1);
  assert.equal((await models.NotificationDelivery.findOne({ channel: 'push' })).status, 'failed');
});

test('consent withdrawal and device opt-out cancel queued sends before provider I/O', async () => {
  await subscribe(); await request('customer', '/preferences', { marketingEmail: true, marketingPush: true });
  await recordEvent(event('marketing.sale')); await expandEvents();
  assert.equal(await models.NotificationDelivery.countDocuments(), 2);
  await request('customer', '/preferences', { marketingEmail: false, marketingPush: false });
  let calls = 0; await runDeliveries({ now, email: async () => { calls++; }, push: async () => { calls++; } });
  assert.equal(calls, 0); assert.equal(await models.NotificationDelivery.countDocuments({ status: 'cancelled' }), 2);
});

test('marketing quiet hours use configured timezone and concurrent workers reserve at most two daily deliveries', async () => {
  const night = new Date('2026-12-10T16:00:00Z');
  assert.equal(localTime(night).hour, 21); assert.equal(quietUntil(night).toISOString(), '2026-12-11T03:30:00.000Z');
  assert.equal(quietUntil(now), null);
  assert.equal(quietUntil(night, { timezone: 'UTC', quietStart: 21, quietEnd: 9 }), null);
  const jobs = Array.from({ length: 10 }, (_, index) => ({ _id: 'budget-' + index, recipient: String(buyer._id) }));
  const results = await Promise.all(jobs.map(job => reserveMarketingSlot(job, now, {})));
  assert.equal(results.filter(Boolean).length, 2);
  const record = await models.NotificationBudget.findOne(); assert.equal(record.slots.length, 2);
  assert.ok(await reserveMarketingSlot({ _id: record.slots[0], recipient: String(buyer._id) }, now, {}));
});

test('overnight push is deferred and rechecks consent when the quiet window ends', async () => {
  await subscribe(); await request('customer', '/preferences', { marketingPush: true });
  await recordEvent(event('marketing.sale')); await expandEvents();
  let calls = 0; const night = new Date('2026-12-10T16:00:00Z');
  await runDeliveries({ now: night, push: async () => { calls++; return { status: 'accepted' }; } });
  const job = await models.NotificationDelivery.findOne(); assert.equal(calls, 0); assert.equal(job.dueAt.toISOString(), '2026-12-11T03:30:00.000Z'); assert.equal(job.attempts, 0);
  await request('customer', '/preferences', { marketingPush: false });
  await runDeliveries({ now: new Date('2026-12-11T03:31:00Z'), push: async () => { calls++; } }); assert.equal(calls, 0);
});

test('critical and lost alerts use confirmed pickup, deduplicate, stop after receipt, and never issue refunds', async () => {
  const order = await makeOrder({ refundDetails: { requestType: 'return', status: 'pending', returnTracking: { pickupDate: new Date(now - 51 * 86400000) } } });
  await scheduleReturnAlerts(now); await scheduleReturnAlerts(now); await expand();
  for (const name of ['admin.critical', 'admin.lost']) assert.equal(await models.NotificationEvent.countDocuments({ event: name }), 1);
  const original = await orderModel.findById(order._id); assert.equal(original.refundDetails.status, 'pending'); assert.equal(original.refundDetails.amount, 0);
  const customerFeed = (await request('customer', '/feed')).data;
  assert.doesNotMatch(JSON.stringify(customerFeed), /Critical Return|Lost Return|Courier Claim|Investigation|admin\.critical|admin\.lost/);
  original.refundDetails.returnTracking.receivedDate = now; original.refundDetails.returnTracking.lateDeliveredAt = now; original.refundDetails.returnTracking.lateMarkedBy = 'Warehouse operator';
  original.refundDetails.returnTracking.history.push({ status: 'LATE_RECEIVED', by: 'Warehouse operator', date: now }); await original.save();
  await expand();
  assert.equal(await models.Notification.countDocuments({ event: 'admin.recovered', recipient: String(owner._id) }), 1);
  let criticalSends = 0; await runDeliveries({ now, email: async job => { if (['admin.critical', 'admin.lost'].includes(job.event)) criticalSends++; return { status: 'accepted' }; } });
  assert.equal(criticalSends, 0);
  assert.equal((await orderModel.findById(order._id)).refundDetails.returnTracking.history.at(-1).by, 'Warehouse operator');
});

test('scheduled reminders cancel stale carts, submitted reviews, changed coupons and removed wishlist variants', async () => {
  const product = await productModel.create({ name: 'PRIVATE PRODUCT', description: 'Test', category: 'Test', date: now.getTime(), variations: [{ sku: 'TEST', color: 'Test', sizes: [{ size: 'M', stock: 5, price: 100 }] }] });
  await userModel.updateOne({ _id: buyer._id }, { $set: { cartData: [{ product: product._id, size: 'M', quantity: 1, color: 'Test' }], wishlistItems: [{ product: product._id, sku: 'TEST' }] } });
  await request('customer', '/preferences', { engagementEmail: true, marketingEmail: true });
  const current = await userModel.findById(buyer._id).lean();
  const order = await makeOrder({ orderStatus: 'Delivered', deliveredAt: new Date(now - 6 * 86400000) });
  const coupon = await couponModel.create({ code: 'TEST', discountType: 'fixed', discountValue: 10, expiryDate: new Date(now.getTime() + 86400000) });
  await recordEvent(event('cart.1h', { data: { cartHash: digest(current.cartData), cartAt: now.getTime() + 1 } }));
  await recordEvent(event('wishlist.stock', { source: 'product', sourceId: String(product._id), data: { sku: 'TEST', size: 'M' } }));
  await recordEvent(event('review.request', { source: 'order', sourceId: String(order._id) }));
  await recordEvent(event('marketing.coupon', { source: 'coupon', sourceId: String(coupon._id), data: { expiry: coupon.expiryDate } }));
  await expand();
  await userModel.updateOne({ _id: buyer._id }, { $set: { cartData: [], wishlistItems: [] } });
  await reviewModel.create({ userId: buyer._id, productId: order.items[0].productId, rating: 5, comment: 'Test' });
  await couponModel.updateOne({ _id: coupon._id }, { $set: { expiryDate: new Date(now.getTime() + 10 * 86400000) } });
  let sends = 0; await runDeliveries({ now, email: async job => { if (['cart.1h', 'wishlist.stock', 'review.request', 'marketing.coupon'].includes(job.event)) sends++; return { status: 'accepted' }; } });
  assert.equal(sends, 0);
});

test('9 a.m. digest follows Asia/Kolkata rather than UTC and reports confirmed revenue without refunding', async () => {
  await makeOrder({ paymentMethod: 'Razorpay', payment: true, date: Date.parse('2026-12-10T02:00:00Z') });
  await scheduleDigest(new Date('2026-12-10T02:30:00Z')); assert.equal(await models.NotificationEvent.countDocuments({ event: 'admin.digest' }), 0);
  await scheduleDigest(new Date('2026-12-10T03:30:00Z')); await scheduleDigest(new Date('2026-12-10T03:59:00Z'));
  const records = await models.NotificationEvent.find({ event: 'admin.digest' }); assert.equal(records.length, 1); assert.match(records[0].data.summary, /confirmed prepaid revenue INR 500.00/);
});

test('existing branded email templates are reused with stable provider idempotency and accurate accepted state', async () => {
  await cmsModel.create({ name: 'notificationUpdateEmail', content: { mode: 'html', subject: 'CUSTOM {{notificationTitle}}', html: '<h1>EXISTING BRAND</h1><p>{{notificationBody}}</p><a href="{{notificationUrl}}">Open</a>' } });
  await recordEvent(event('account.profile')); await expandEvents();
  let sent, idempotency;
  nock('https://api.resend.com').post('/emails').reply(function (_uri, body) { sent = body; idempotency = this.req.headers['idempotency-key']; return [200, { id: 'email_local' }]; });
  await runDeliveries({ now });
  assert.match(sent.html, /EXISTING BRAND/); assert.match(sent.subject, /^CUSTOM/); assert.match(idempotency, /^notification\//);
  const job = await models.NotificationDelivery.findOne(); assert.equal(job.status, 'accepted'); assert.equal(job.providerId, 'email_local'); assert.equal(job.deliveredAt, undefined);
  assert.doesNotMatch(JSON.stringify(job), /PRIVATE PRODUCT|Private address|password|otp/);
});

test('missing live provider configuration records disabled status and sends nothing', async () => {
  process.env.NOTIFICATION_EMAIL_ENABLED = 'false';
  await recordEvent(event('account.profile')); await expandEvents(); await runDeliveries({ now });
  assert.equal((await models.NotificationDelivery.findOne()).status, 'disabled');
  assert.equal((await sendNotificationPush({}, {}, {})).status, 'disabled');
});

test('standards-based push encrypts a neutral payload and records provider acceptance', async () => {
  const vapid = webpush.generateVAPIDKeys(); Object.assign(process.env, { VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: 'mailto:push@notification.test' });
  await subscribe(); const subscription = await models.PushSubscription.findOne().select('+endpoint +keys').lean();
  const message = event('order.placed');
  let encrypted;
  nock('https://fcm.googleapis.com').post('/fcm/send/local-test-device').reply((_uri, body) => { encrypted = body; return [201, '']; });
  const result = await sendNotificationPush({ _id: digest('push-test'), event: message.event, audience: 'customer', recipient: String(buyer._id) }, message, subscription, now);
  assert.equal(result.status, 'accepted'); assert.ok(encrypted); assert.doesNotMatch(String(encrypted), /Private Buyer|PRIVATE PRODUCT|Private address/);
});

test('email unsubscribe requires a scoped action and queued campaigns recheck consent', async () => {
  assert.equal(await models.NotificationPreference.countDocuments(), 0);
  const token = scopedToken('unsubscribe', { recipient: String(buyer._id), audience: 'customer', category: 'marketing', channel: 'email' });
  const view = await fetch(`${base}/api/notifications/unsubscribe?token=${token}`); assert.equal(view.status, 200);
  assert.equal((await request('customer', '/preferences')).data.preferences.marketingEmail, true);
  const submitted = await fetch(base + '/api/notifications/unsubscribe', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }) }); assert.equal(submitted.status, 200);
  assert.equal((await request('customer', '/preferences')).data.preferences.marketingEmail, false);
  assert.equal((await request('customer', '/preferences')).data.preferences.marketingPush, true);
  assert.equal((await request('customer', '/preferences')).data.preferences.engagementEmail, true);
  assert.equal((await models.NotificationConsent.findOne({ source: 'email-unsubscribe' })).enabled, false);
  await recordEvent(event('marketing.sale')); await expandEvents(now);
  assert.equal(await models.NotificationDelivery.countDocuments({ event: 'marketing.sale', channel: 'email' }), 0);
});

test('neutral catalog and click destinations exclude internal customer milestones and arbitrary redirects', async () => {
  const order = await makeOrder(); await expand();
  const row = await models.NotificationDelivery.findOne({ recipient: String(buyer._id), channel: 'email' });
  const token = scopedToken('click', { delivery: row._id, recipient: String(buyer._id), audience: 'customer', link: 'https://evil.test' });
  const response = await fetch(`${base}/api/notifications/click?token=${token}`, { redirect: 'manual' });
  assert.equal(response.status, 303); assert.equal(response.headers.get('location'), `https://shop.example.test/order-detail/${order._id}`);
  assert.doesNotMatch(JSON.stringify((await request('customer', '/feed')).data), /PRIVATE PRODUCT|PRIVATE SIZE|Private address/);
  assert.equal(eventLink(event('admin.lost', { source: 'order', sourceId: String(order._id) }), 'admin'), `/return-requests?record=${order._id}`);
});

test('stock crossings, customer support messages and low reviews map to existing persisted workflows', async () => {
  const product = await productModel.create({ name: 'PRIVATE', description: 'Test', category: 'Test', date: now.getTime(), variations: [{ sku: 'TEST', sizes: [{ size: 'M', price: 100, stock: 11 }] }] });
  product.variations[0].sizes[0].stock = 10; await product.save(); await product.save();
  product.variations[0].sizes[0].stock = 0; await product.save();
  const ticket = await ticketModel.create({ user: buyer._id, ticketNumber: 'TEST-001', subject: 'Private complaint', description: 'Private details', messages: [] });
  ticket.messages.push({ sender: 'user', message: 'Private message' }); await ticket.save();
  await reviewModel.create({ userId: buyer._id, productId: product._id, rating: 1, comment: 'Private review' });
  await expand();
  assert.equal(await models.NotificationEvent.countDocuments({ event: 'admin.stock.low' }), 1); assert.equal(await models.NotificationEvent.countDocuments({ event: 'admin.stock.out' }), 1);
  assert.equal(await models.NotificationEvent.countDocuments({ event: 'admin.message' }), 2); assert.equal(await models.NotificationEvent.countDocuments({ event: 'admin.review.low' }), 1);
  assert.doesNotMatch(JSON.stringify(await models.Notification.find().lean()), /Private complaint|Private details|Private message|Private review/);
  assert.deepEqual(businessEvents('order', { shiprocketStatus: 'IN_TRANSIT' }, { shiprocketStatus: 'IN_TRANSIT' }), []);
});

test('campaign expansion deduplicates recipients and supports existing segmentation', async () => {
  await request('customer', '/preferences', { marketingEmail: true });
  const response = await request('admin', '/campaigns', { kind: 'collection', segment: 'all' }, owner);
  assert.equal(response.status, 200);
  await expandCampaigns(now); await expandCampaigns(now); await expandEvents();
  assert.equal(await models.NotificationDelivery.countDocuments({ recipient: String(buyer._id), campaignId: response.data.campaign._id }), 1);
  const result = await request('admin', '/campaigns', undefined, owner); assert.equal(result.data.campaigns.length, 1);
});

test('parallel workers lease one delivery and a template edit cannot change its retry payload', async () => {
  await recordEvent(event('account.profile')); await expandEvents(now);
  let sends = 0;
  await Promise.all(Array.from({ length: 4 }, () => runDeliveries({ now, email: async () => { sends++; await new Promise(resolve => setTimeout(resolve, 40)); return { status: 'accepted' }; } })));
  assert.equal(sends, 1);
  await models.NotificationDelivery.deleteMany({});
  await recordEvent(event('account.address')); await expandEvents(now);
  const bodies = [];
  nock('https://api.resend.com').post('/emails').reply((_uri, body) => { bodies.push(body); return [503, { name: 'application_error' }]; });
  await runDeliveries({ now });
  await cmsModel.create({ name: 'notificationUpdateEmail', content: { mode: 'html', subject: 'EDITED', html: '<p>{{notificationBody}}</p><a href="{{notificationUrl}}">Updated design</a>' } });
  nock('https://api.resend.com').post('/emails').reply((_uri, body) => { bodies.push(body); return [200, { id: 'retry-confirmed' }]; });
  await runDeliveries({ now: new Date(now.getTime() + 60000) });
  assert.equal(bodies.length, 2); assert.deepEqual(bodies[0], bodies[1]);
  const job = await models.NotificationDelivery.findOne(); assert.equal(job.status, 'accepted'); assert.equal(job.emailPayload, undefined);
});

test('backend pagination, mark-all cutoff and dual-role audiences keep their scopes', async () => {
  for (let index = 0; index < 25; index++) await models.Notification.create({ recipient: String(owner._id), audience: 'customer', eventKey: 'page-' + index, event: 'account.profile', title: 'Account update', createdAt: new Date(now - index * 1000) });
  await models.Notification.create({ recipient: String(owner._id), audience: 'admin', eventKey: 'admin-test', event: 'admin.order', title: 'New order' });
  const first = await request('customer', '/feed', undefined, owner); assert.equal(first.data.items.length, 20); assert.equal(first.data.unread, 25);
  const second = await request('customer', '/feed?before=' + first.data.next, undefined, owner); assert.equal(second.data.items.length, 5);
  assert.equal((await request('admin', '/feed', undefined, owner)).data.unread, 1);
  await request('customer', '/read', { all: true }, owner);
  assert.equal((await request('admin', '/feed', undefined, owner)).data.unread, 1);
  assert.equal((await request('customer', '/feed', undefined, owner)).data.unread, 0);
});

test('authentication codes and password resets never become events, feed entries or jobs', async () => {
  buyer.otp = 'PRIVATE_AUTH_CODE'; buyer.password = 'new-password-hash'; await buyer.save();
  await expand();
  assert.equal(await models.NotificationEvent.countDocuments({ customerId: String(buyer._id) }), 0);
  assert.equal(await models.NotificationDelivery.countDocuments({ recipient: String(buyer._id) }), 0);
  for (const status of ['CRITICAL_RETURN', 'INVESTIGATION_OPEN', 'LOST_RETURN', 'COURIER_CLAIM_PENDING']) {
    const order = await makeOrder({ refundDetails: { requestType: 'return', status: 'pending', returnTracking: { manualStatus: status } } });
    const response = await fetch(`${base}/api/order/${order._id}`, { headers: { token: userToken(buyer) } });
    assert.equal(response.status, 200); assert.doesNotMatch(await response.text(), /CRITICAL_RETURN|INVESTIGATION_OPEN|LOST_RETURN|COURIER_CLAIM_PENDING|notificationOutbox|PRIVATE_AUTH_CODE/);
  }
});

test('simultaneous profile updates deduplicate while different wishlist SKUs keep distinct events', async () => {
  const staleBuyer = await userModel.findById(buyer._id);
  await Promise.all([1, 2].map(() => userModel.findOneAndUpdate({ _id: buyer._id }, { $set: { name: 'Updated buyer' } })));
  await expand(); assert.equal(await models.NotificationEvent.countDocuments({ event: 'account.profile' }), 1);
  staleBuyer.wishlistItems.push({ product: new mongoose.Types.ObjectId(), sku: 'TEST' }); await staleBuyer.save();
  await expand(); assert.equal(await models.NotificationEvent.countDocuments({ event: 'account.profile' }), 1);
  const product = await productModel.create({ name: 'Private', description: 'Test', category: 'Test', date: now.getTime(), variations: ['ONE', 'TWO'].map(sku => ({ sku, color: sku, sizes: [{ size: 'M', price: 100, stock: 0 }] })) });
  for (const variation of product.variations) variation.sizes[0].stock = 5;
  await product.save(); await expand();
  assert.equal(await models.NotificationEvent.countDocuments({ event: 'wishlist.stock', sourceId: String(product._id) }), 2);
  assert.equal(await models.NotificationEvent.countDocuments({ event: 'admin.stock.out', sourceId: String(product._id) }), 2);
  for (const variation of product.variations) variation.sizes[0].stock = 11;
  await product.save();
  for (const variation of product.variations) variation.sizes[0].stock = 10;
  await product.save(); await expand();
  assert.equal(await models.NotificationEvent.countDocuments({ event: 'admin.stock.low', sourceId: String(product._id) }), 2);
  const adminTicket = await ticketModel.create({ user: buyer._id, ticketNumber: 'ADMIN-INITIATED', subject: 'Test', description: 'Admin reached out', messages: [{ sender: 'admin', message: 'Hello' }] });
  await expand(); assert.equal(await models.NotificationEvent.countDocuments({ event: 'admin.message', sourceId: String(adminTicket._id) }), 0);
});

test('environment owner canonicalization is limited to notification routes and shares the existing owner feed', async () => {
  process.env.ADMIN_EMAIL = owner.email; process.env.ADMIN_PASSWORD = 'local-env-owner';
  await makeOrder(); await expand();
  const token = envToken({ email: owner.email, password: 'local-env-owner', role: 'admin' });
  const response = await request('admin', '/feed', undefined, null, { token });
  assert.equal(response.status, 200); assert.equal(response.data.items.filter(item => item.event === 'admin.order').length, 1);
  assert.equal(await models.Notification.countDocuments({ audience: 'admin', recipient: String(owner._id), event: 'admin.order' }), 1);
});
