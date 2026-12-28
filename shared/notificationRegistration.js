import { beginNotificationSession, notificationDeviceOptedOut, pushSupported } from './notificationClient.js';

// The bell and history page share one registration attempt and retry timer.
const registrations = new Map();
export function watchNotificationRegistration(options, listener) {
  const { api, audience, token } = options;
  const key = `${api}:${audience}:${token}`;
  let registration = registrations.get(key);
  if (!registration) {
    const listeners = new Set();
    let active = true, busy = false, connected = false, permissionStatus, message = '';
    let state = { status: 'idle', message: '' };
    const publish = (status, text = '') => {
      if (!active || (state.status === status && state.message === text)) return;
      state = { status, message: text };
      for (const changed of listeners) changed(state);
    };
    const current = () => active && localStorage.getItem('token') === token;
    const check = async () => {
      if (!current() || busy || document.visibilityState === 'hidden') return;
      if (!pushSupported() || Notification.permission !== 'granted' || notificationDeviceOptedOut(audience, token)) {
        connected = false; message = ''; publish('idle'); return;
      }
      if (connected) {
        try {
          const worker = await navigator.serviceWorker.getRegistration('/');
          const subscription = await worker?.pushManager.getSubscription();
          if (subscription && (!subscription.expirationTime || subscription.expirationTime > Date.now())) return;
        } catch { /* Reconnect through the normal error-reporting path. */ }
        connected = false;
      }
      busy = true; publish('connecting', message);
      try {
        const enabled = await beginNotificationSession(options);
        if (!current()) return;
        connected = Boolean(enabled); message = '';
        publish(connected ? 'ready' : 'idle');
      } catch (error) {
        if (!current()) return;
        message = error.status === 401
          ? 'Please sign in again to connect browser notifications.'
          : 'We couldn’t connect browser notifications on this device. Please try again.';
        publish('error', message);
      } finally { busy = false; }
    };
    const retry = () => { connected = false; void check(); };
    const allowed = event => { if (event.detail?.audience === audience) retry(); };
    const deviceChanged = event => {
      if (!current() || event.detail?.audience !== audience) return;
      connected = event.detail.enabled === true;
      message = ''; publish(connected ? 'ready' : 'idle');
    };
    const subscriptionChanged = event => { if (event.data?.type === 'febeul-notification-subscription-changed') retry(); };
    const timer = setInterval(() => void check(), 30000);
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    window.addEventListener('febeul-notification-permission', allowed);
    window.addEventListener('febeul-notification-device', deviceChanged);
    document.addEventListener('visibilitychange', check);
    navigator.serviceWorker?.addEventListener('message', subscriptionChanged);
    // Site controls can grant permission without calling requestPermission().
    if (navigator.permissions?.query) {
      try {
        void navigator.permissions.query({ name: 'notifications' }).then(status => {
          if (!active) return;
          permissionStatus = status;
          status.addEventListener('change', retry);
        }).catch(() => {});
      } catch { /* Focus, online, and visible polling remain available. */ }
    }
    registration = {
      listeners, retry, get state() { return state; },
      stop() {
        active = false; clearInterval(timer);
        permissionStatus?.removeEventListener('change', retry);
        window.removeEventListener('focus', check);
        window.removeEventListener('online', check);
        window.removeEventListener('febeul-notification-permission', allowed);
        window.removeEventListener('febeul-notification-device', deviceChanged);
        document.removeEventListener('visibilitychange', check);
        navigator.serviceWorker?.removeEventListener('message', subscriptionChanged);
      },
    };
    registrations.set(key, registration);
    // Attach the first listener before the asynchronous attempt starts.
    listeners.add(listener); listener(state); void check();
  } else { registration.listeners.add(listener); listener(registration.state); }
  return {
    retry: registration.retry,
    stop() {
      registration.listeners.delete(listener);
      if (!registration.listeners.size) { registration.stop(); registrations.delete(key); }
    },
  };
}
