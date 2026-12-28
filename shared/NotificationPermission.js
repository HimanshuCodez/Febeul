/* eslint-disable react/prop-types -- Both apps supply this shared factory's props. */
import { notificationDeviceOptedOut, pushSupported, requestNotificationPermission } from './notificationClient.js';
import './notificationPrompt.css';

export function createNotificationPermission(React) {
  return function AutomaticNotificationPermission({ audience }) {
    const [visible, setVisible] = React.useState(false);
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState('');
    const key = `febeul-notification-prompt:${audience}`;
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
        if (audience === 'customer' && (/^\/(?:cart|checkout)(?:\/|$)/i.test(location.pathname) || event.target?.closest?.('input, textarea, select, label, form, [data-notification-enable]'))) return;
        stop();
        if (Notification.permission !== 'default' || notificationDeviceOptedOut(audience)) return;
        sessionStorage.setItem(key, 'attempted');
        if (audience === 'customer') { setVisible(true); return; }
        // Preserve the admin's native prompt in its trusted gesture.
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
    }, [audience, key]);
    if (!visible) return null;
    const dismiss = () => { localStorage.setItem(key, String(Date.now())); setVisible(false); };
    const allow = () => {
      setBusy(true); setError('');
      // The native permission request starts synchronously in this button click.
      void requestNotificationPermission().then(permission => {
        if (permission === 'granted') {
          localStorage.removeItem(key);
          window.dispatchEvent(new CustomEvent('febeul-notification-permission', { detail: { audience } }));
          setVisible(false);
        } else dismiss();
      }).catch(() => setError('Notifications could not be enabled. You can try again from notification history.')).finally(() => setBusy(false));
    };
    return React.createElement('aside', { className: 'nf-permission', role: 'dialog', 'aria-label': 'Stay in the know', 'aria-modal': false },
      React.createElement('strong', null, 'Stay in the know'),
      React.createElement('p', null, 'Get order updates and offers from Febeul. You can switch promotional alerts off anytime in notification history.'),
      error && React.createElement('p', { role: 'alert' }, error),
      React.createElement('div', null,
        React.createElement('button', { type: 'button', disabled: busy, onClick: dismiss }, 'Not now'),
        React.createElement('button', { type: 'button', disabled: busy, onClick: allow }, busy ? 'Enabling…' : 'Enable notifications')));
  };
}
