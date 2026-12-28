/* Push-only service worker. No fetch handler or cache interception. */
const store = 'febeul-notification-sessions-v1';
const bindingKey = audience => new URL(`/__notification_binding_${audience}`, self.location.origin).href;
const binding = async audience => { const response = await (await caches.open(store)).match(bindingKey(audience)); return response ? response.text() : ''; };
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('message', event => {
  const data = event.data;
  if (data?.type !== 'febeul-notification-session' || !['customer', 'admin'].includes(data.audience) || (event.source?.url && new URL(event.source.url).origin !== self.location.origin)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(store);
    await cache.put(bindingKey(data.audience), new Response(typeof data.binding === 'string' ? data.binding : ''));
    for (const notification of await self.registration.getNotifications()) if (notification.data?.audience === data.audience && notification.data?.binding !== data.binding) notification.close();
  })());
});
function safeLink(link, audience) {
  if (typeof link !== 'string' || !link.startsWith('/') || link.startsWith('//')) return null;
  const url = new URL(link, self.location.origin);
  const allowed = audience === 'admin' ? /^\/(orders|list|return-requests|refund-requests|tickets|reviews|notifications)?$/ : /^\/(order-detail\/[a-f\d]{24}|product\/[a-f\d]{24}|myorders|profile|support|cart|wishlist|products(?:\/[a-zA-Z0-9_-]+){0,3}|collections\/(satin-nightwear|babydoll-nightwear)|new-and-now|bestsellers|luxe|notifications)?$/;
  return url.origin === self.location.origin && allowed.test(link.split('?')[0]) && allowed.test(url.pathname) ? url.href : null;
}
self.addEventListener('push', event => event.waitUntil((async () => {
  let data; try { data = event.data.json(); } catch { return; }
  if (!['customer', 'admin'].includes(data.audience) || !data.binding || await binding(data.audience) !== data.binding || !safeLink(data.link, data.audience)) return;
  if (data.expiresAt && (!Number.isFinite(data.expiresAt) || data.expiresAt <= Date.now())) return;
  let image;
  try { const url = new URL(data.image); if (url.protocol === 'https:' && !url.username && !url.password && url.href.length <= 2048) image = url.href; } catch { /* An image is optional. */ }
  await self.registration.showNotification(String(data.title || (data.audience === 'admin' ? 'Febeul Admin' : 'Febeul')).slice(0, 80), { body: String(data.body || 'You have a new update.').slice(0, 240), ...(image ? { image } : {}), tag: data.tag, silent: false, data });
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of windows) client.postMessage({ type: 'febeul-notification-received', audience: data.audience });
})()));
self.addEventListener('pushsubscriptionchange', event => event.waitUntil((async () => {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of windows) client.postMessage({ type: 'febeul-notification-subscription-changed' });
})()));
self.addEventListener('notificationclick', event => {
  const data = event.notification.data; event.notification.close();
  event.waitUntil((async () => {
    if (!data || await binding(data.audience) !== data.binding) return;
    const destination = safeLink(data.link, data.audience); if (!destination) return;
    if (data.api && data.clickToken) {
      try { const api = new URL(data.api); if (api.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(api.hostname)) await fetch(`${api.origin}/api/notifications/push-click`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: data.clickToken }), credentials: 'omit' }); } catch { /* navigation still works offline */ }
    }
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const exact = windows.find(client => client.url === destination);
    if (exact) return exact.focus();
    const sameOrigin = windows.find(client => new URL(client.url).origin === self.location.origin);
    if (sameOrigin) { await sameOrigin.navigate(destination); return sameOrigin.focus(); }
    return self.clients.openWindow(destination);
  })());
});
