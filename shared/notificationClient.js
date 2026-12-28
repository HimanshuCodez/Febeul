export async function notificationRequest(api, audience, token, path, body) {
  const response = await fetch(`${api}/api/notifications/${audience}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { token, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const data = await response.json();
  if (!response.ok || !data.success) { const error = new Error(data.message || 'Could not load notifications. Please try again.'); error.code = data.code; error.status = response.status; throw error; }
  if (audience === 'admin' && ['/read', '/read-page'].includes(path)) window.dispatchEvent(new Event('febeul-admin-notifications-changed'));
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
const bindingRequests = new Map(), sessionRequests = new Map(), completedBindings = new Map();
let permissionRequest;
export const notificationDeviceOptedOut = (audience, token = localStorage.getItem('token')) => Boolean(token && localStorage.getItem(accountKey(token, audience)) === 'disabled');
export function requestNotificationPermission() {
  if (Notification.permission !== 'default') return Promise.resolve(Notification.permission);
  if (!permissionRequest) {
    try { permissionRequest = Promise.resolve(Notification.requestPermission()).finally(() => { permissionRequest = null; }); }
    catch (error) { return Promise.reject(error); }
  }
  return permissionRequest;
}
async function workerMessage(audience, binding) {
  if (!('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration('/');
  registration?.active?.postMessage({ type: 'febeul-notification-session', audience, binding });
}
export async function bindNotificationDevice({ api, audience, token, publicKey, requestPermission = false }) {
  if (!pushSupported()) throw new Error('Browser push is unavailable. On iPhone or iPad, add this site to your Home Screen and open it there.');
  if (!token || localStorage.getItem('token') !== token) return false;
  if (!requestPermission && notificationDeviceOptedOut(audience, token)) { await workerMessage(audience, null); return false; }
  if (requestPermission) {
    const permission = await requestNotificationPermission();
    if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications are blocked in this browser. Change site permissions in your browser settings.' : 'Notifications were not enabled.');
  }
  if (Notification.permission !== 'granted') { await workerMessage(audience, null); return false; }
  const key = `${api}:${audience}:${token}`;
  if (bindingRequests.has(key)) return bindingRequests.get(key);
  const bindingRequest = (async () => {
    const registration = await navigator.serviceWorker.register('/notification-sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (subscription?.expirationTime && subscription.expirationTime <= Date.now()) { await subscription.unsubscribe(); subscription = null; }
    if (!subscription) completedBindings.delete(key);
    subscription ||= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
    const binding = await sessionBinding(token);
    if (localStorage.getItem('token') !== token || (!requestPermission && notificationDeviceOptedOut(audience, token))) return false;
    const payload = subscription.toJSON();
    if (completedBindings.get(key) !== payload.endpoint) await notificationRequest(api, audience, token, '/subscribe', { device: device(), origin: location.origin, subscription: payload });
    // Match only the current authenticated session, even if a stale push is in flight.
    if (localStorage.getItem('token') !== token || (!requestPermission && notificationDeviceOptedOut(audience, token))) {
      await notificationRequest(api, audience, token, '/detach', { device: device() }).catch(() => {});
      return false;
    }
    registration.active?.postMessage({ type: 'febeul-notification-session', audience, binding });
    completedBindings.set(key, payload.endpoint);
    localStorage.setItem(accountKey(token, audience), 'enabled');
    window.dispatchEvent(new CustomEvent('febeul-notification-device', { detail: { audience, enabled: true } }));
    return true;
  })();
  bindingRequests.set(key, bindingRequest);
  try { return await bindingRequest; }
  finally { if (bindingRequests.get(key) === bindingRequest) bindingRequests.delete(key); }
}
export async function detachNotificationDevice({ api, audience, token, optOut = false }) {
  completedBindings.delete(`${api}:${audience}:${token}`);
  if (optOut && token) localStorage.setItem(accountKey(token, audience), 'disabled');
  if (localStorage.getItem('token') === token) window.dispatchEvent(new CustomEvent('febeul-notification-device', { detail: { audience, enabled: false } }));
  await workerMessage(audience, null).catch(() => {});
  if (token && localStorage.getItem('febeul-notification-device')) await notificationRequest(api, audience, token, '/detach', { device: device() }).catch(() => {});
  if (optOut && localStorage.getItem('token') === token && 'serviceWorker' in navigator) {
    const registration = await navigator.serviceWorker.getRegistration('/');
    const subscription = await registration?.pushManager.getSubscription();
    if (subscription?.unsubscribe) await subscription.unsubscribe();
  }
}
export function beginNotificationSession(options) {
  if (!options.token) return Promise.resolve(false);
  const key = `${options.api}:${options.audience}:${options.token}`;
  if (sessionRequests.has(key)) return sessionRequests.get(key);
  const session = (async () => {
    await workerMessage(options.audience, null).catch(() => {});
    const result = await notificationRequest(options.api, options.audience, options.token, '/preferences');
    if (result.pushAvailable && localStorage.getItem('token') === options.token) return bindNotificationDevice({ ...options, publicKey: result.publicKey });
    return false;
  })();
  const pending = session.finally(() => { if (sessionRequests.get(key) === pending) sessionRequests.delete(key); });
  sessionRequests.set(key, pending);
  return pending;
}
