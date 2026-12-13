import { notificationDeviceOptedOut, pushSupported, requestNotificationPermission } from './notificationClient.js';

export function createNotificationPermission(React) {
  return function AutomaticNotificationPermission({ audience }) {
    React.useEffect(() => {
      if (!pushSupported() || Notification.permission !== 'default') return;
      const key = `febeul-notification-prompt:${audience}`;
      const dismissed = Number(localStorage.getItem(key) || 0);
      if (sessionStorage.getItem(key) || (dismissed && Date.now() - dismissed < 7 * 86400000)) return;
      const stop = () => {
        window.removeEventListener('click', interact, true);
        window.removeEventListener('keydown', interact, true);
      };
      const interact = event => {
        if (!event.isTrusted || (event.type === 'keydown' && !['Enter', ' '].includes(event.key))) return;
        stop();
        if (Notification.permission !== 'default' || notificationDeviceOptedOut(audience)) return;
        sessionStorage.setItem(key, 'attempted');
        // Call synchronously within the gesture so the browser can show its
        // own permission dialog, including before the visitor signs in.
        void requestNotificationPermission().then(permission => {
          if (permission === 'granted') {
            localStorage.removeItem(key);
            window.dispatchEvent(new CustomEvent('febeul-notification-permission', { detail: { audience } }));
          } else if (permission === 'default') localStorage.setItem(key, String(Date.now()));
        }).catch(() => {});
      };
      window.addEventListener('click', interact, true);
      window.addEventListener('keydown', interact, true);
      return stop;
    }, [audience]);
    return null;
  };
}
