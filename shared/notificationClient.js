export async function notificationRequest(api, audience, token, path, body) {
  const response = await fetch(`${api}/api/notifications/${audience}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { token, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const data = await response.json();
  if (!response.ok || !data.success) { const error = new Error(data.message || 'Could not load notifications. Please try again.'); error.code = data.code; throw error; }
  return data;
}
const device = () => {
  let id = localStorage.getItem('febeul-notification-device');
  if (!id) { id = crypto.randomUUID(); localStorage.setItem('febeul-notification-device', id); }
  return id;
};
function accountKey(token, audience) {
  try { const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return `febeul-push:${audience}:${claims.id || claims.email}`; }
  catch { return `febeul-push:${audience}:unknown`; }
}
const keyBytes = key => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(key.length / 4) * 4, '=')), char => char.charCodeAt(0));
const sessionBinding = async token => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))).map(byte => byte.toString(16).padStart(2, '0')).join('');
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;
async function workerMessage(audience, binding) {
  if (!('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration('/');
  registration?.active?.postMessage({ type: 'febeul-notification-session', audience, binding });
}
export async function bindNotificationDevice({ api, audience, token, publicKey, requestPermission = false }) {
  if (!pushSupported()) throw new Error('Browser push is unavailable. On iPhone or iPad, add this site to your Home Screen and open it there.');
  if (!requestPermission && localStorage.getItem(accountKey(token, audience)) !== 'enabled') { await workerMessage(audience, null); return; }
  if (requestPermission) {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications are blocked in this browser. Change site permissions in your browser settings.' : 'Notifications were not enabled.');
  }
  if (Notification.permission !== 'granted') { await workerMessage(audience, null); return; }
  const registration = await navigator.serviceWorker.register('/notification-sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription() || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  const binding = await sessionBinding(token);
  await notificationRequest(api, audience, token, '/subscribe', { device: device(), origin: location.origin, subscription: subscription.toJSON() });
  // Match only the current authenticated session, even if a stale push is in flight.
  if (localStorage.getItem('token') !== token) return;
  registration.active?.postMessage({ type: 'febeul-notification-session', audience, binding });
  localStorage.setItem(accountKey(token, audience), 'enabled');
}
export async function detachNotificationDevice({ api, audience, token, optOut = false }) {
  if (optOut && token) localStorage.setItem(accountKey(token, audience), 'disabled');
  await workerMessage(audience, null).catch(() => {});
  if (token && localStorage.getItem('febeul-notification-device')) await notificationRequest(api, audience, token, '/detach', { device: device() }).catch(() => {});
}
export function beginNotificationSession(options) {
  const clear = () => void workerMessage(options.audience, null).catch(() => {});
  clear();
  return notificationRequest(options.api, options.audience, options.token, '/preferences').then(result => {
    if (result.pushAvailable && localStorage.getItem('token') === options.token) return bindNotificationDevice({ ...options, publicKey: result.publicKey });
  }).catch(() => {});
}
