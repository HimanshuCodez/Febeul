import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { validNotificationLink } from '../../shared/notifications.js';
const script = readFileSync(new URL('../../frontend/public/notification-sw.js', import.meta.url), 'utf8');
function worker() {
  const handlers = {}, cache = new Map(), shown = [], opened = [], clicks = [], clients = [];
  const self = { location: { origin: 'https://shop.example.test' }, addEventListener: (name, fn) => { handlers[name] = fn; }, skipWaiting() {}, clients: { claim() {}, async matchAll() { return clients; }, async openWindow(url) { opened.push(url); } }, registration: { async getNotifications() { return shown; }, async showNotification(title, options) { shown.push({ title, ...options, close() { this.closed = true; } }); } } };
  vm.runInNewContext(script, { self, URL, Response, caches: { async open() { return { async match(key) { return cache.get(key)?.clone(); }, async put(key, response) { cache.set(key, response.clone()); } }; } }, async fetch(url) { clicks.push(url); } });
  const trigger = async (name, event) => { const pending = []; handlers[name]({ ...event, waitUntil(promise) { pending.push(promise); } }); await Promise.all(pending); };
  const bind = value => trigger('message', { source: { url: self.location.origin + '/profile' }, data: { type: 'febeul-notification-session', audience: 'customer', binding: value } });
  const push = data => trigger('push', { data: { json: () => data } });
  return { bind, push, trigger, shown, opened, clicks, clients };
}
const payload = { audience: 'customer', binding: 'session-a', body: 'Your order has an update.', link: '/order-detail/650000000000000000000011', tag: 'local-test', api: 'https://api.example.test', clickToken: 'scoped-token' };
test('service worker suppresses old account pushes and clears already displayed notifications on logout or switching', async () => {
  const app = worker();
  await app.push(payload); assert.equal(app.shown.length, 0);
  await app.bind('session-a'); await app.push(payload); assert.equal(app.shown.length, 1);
  await app.bind('session-b'); assert.equal(app.shown[0].closed, true);
  await app.push(payload); assert.equal(app.shown.length, 1);
  await app.trigger('notificationclick', { notification: app.shown[0] }); assert.equal(app.opened.length, 0); assert.equal(app.clicks.length, 0);
  await app.push({ ...payload, binding: 'session-b' }); assert.equal(app.shown.length, 2);
  await app.bind(null); await app.push({ ...payload, binding: 'session-b' }); assert.equal(app.shown.length, 2);
});
test('service worker accepts only same-origin allowlisted destinations and records scoped clicks', async () => {
  const app = worker(); await app.bind('session-a');
  for (const link of ['//evil.test/order', 'https://evil.test/order', '/api/user/profile', '/order-detail/../profile', '/orders']) await app.push({ ...payload, link });
  assert.equal(app.shown.length, 0);
  await app.push(payload); await app.trigger('notificationclick', { notification: app.shown[0] });
  assert.deepEqual(app.opened, ['https://shop.example.test' + payload.link]);
  assert.deepEqual(app.clicks, ['https://api.example.test/api/notifications/push-click']);
});
test('admin and storefront service workers stay identical and never intercept application fetches', () => {
  assert.equal(readFileSync(new URL('../../admin/public/notification-sw.js', import.meta.url), 'utf8'), script);
  assert.doesNotMatch(script, /addEventListener\(['"]fetch/);
});

test('customer history destinations display a push and open history while invalid routes remain blocked', async () => {
  const app = worker(); await app.bind('session-a');
  for (const link of ['/notifications', '/notifications?category=orders']) {
    assert.equal(validNotificationLink(link, 'customer'), true);
    await app.push({ ...payload, link });
    await app.trigger('notificationclick', { notification: app.shown.at(-1) });
  }
  assert.equal(app.shown.length, 2);
  assert.deepEqual(app.opened, ['https://shop.example.test/notifications', 'https://shop.example.test/notifications?category=orders']);
  for (const link of ['/notifications/../orders', '/notifications.evil', '//evil.test/notifications', 'https://evil.test/notifications']) {
    assert.equal(validNotificationLink(link, 'customer'), false);
    await app.push({ ...payload, link });
  }
  assert.equal(app.shown.length, 2);
});

test('accepted pushes request normal notification sound and immediately notify open app windows', async () => {
  const app = worker(), messages = [];
  app.clients.push({ postMessage: message => messages.push({ ...message }) });
  await app.bind('session-a');
  await app.push(payload);
  assert.equal(app.shown[0].silent, false);
  assert.deepEqual(messages, [{ type: 'febeul-notification-received', audience: 'customer' }]);
  await app.bind('session-b');
  await app.push(payload);
  assert.equal(messages.length, 1, 'an old account push cannot refresh the new session');
});

test('promotional pushes display admin-controlled text and images and open storefront campaign pages', async () => {
  const app = worker(); await app.bind('session-a');
  for (const link of ['/', '/product/650000000000000000000011', '/products/nightwear', '/products/nightwear/color/red', '/collections/satin-nightwear', '/bestsellers', '/new-and-now']) {
    await app.push({ ...payload, title: 'Your next favourite style', body: 'Explore the new arrivals.', image: 'https://images.example.test/banner.webp', link, expiresAt: Date.now() + 60000 });
    const notification = app.shown.at(-1);
    assert.equal(notification.title, 'Your next favourite style'); assert.equal(notification.body, 'Explore the new arrivals.'); assert.equal(notification.image, 'https://images.example.test/banner.webp');
    await app.trigger('notificationclick', { notification });
    assert.equal(app.opened.at(-1), 'https://shop.example.test' + link);
  }
});

test('promotional notifications expire on device and unsafe images or destinations are not used', async () => {
  const app = worker(); await app.bind('session-a');
  await app.push({ ...payload, expiresAt: Date.now() - 1 }); assert.equal(app.shown.length, 0);
  await app.push({ ...payload, image: 'javascript:alert(1)' }); assert.equal(app.shown.length, 1); assert.equal(app.shown[0].image, undefined);
  for (const link of ['//evil.test/products', '/products/../profile', '/products/%2e%2e/profile', '/product/invalid', '/api/cms']) await app.push({ ...payload, link });
  assert.equal(app.shown.length, 1);
});

test('subscription rotation tells open windows to restore their authenticated subscription', async () => {
  const app = worker(), messages = [];
  app.clients.push({ postMessage: message => messages.push(message.type) });
  await app.trigger('pushsubscriptionchange', {});
  assert.deepEqual(messages, ['febeul-notification-subscription-changed']);
});
