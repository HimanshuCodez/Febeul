/* eslint-disable react/prop-types -- Both apps supply this shared factory's props. */
// React is supplied by each app, avoiding cross-app React 18/19 duplication.
import { notificationRequest, bindNotificationDevice, detachNotificationDevice, pushSupported } from './notificationClient.js';
import { watchNotificationRegistration } from './notificationRegistration.js';
import { validNotificationLink } from './notifications.js';
import { createNotificationSound } from './notificationSound.js';
export function createNotificationCenter(React, createPortal) {
  const { createElement: h, useState, useEffect, useRef, useCallback } = React;
  function Center({ api, audience, token, mode = 'bell', canCampaign = false, onCountsChange }) {
    const showSettings = audience === 'admin';
    const [open, setOpen] = useState(mode === 'page'), [items, setItems] = useState([]), [unread, setUnread] = useState(0), [next, setNext] = useState(null);
    const [error, setError] = useState(''), [loading, setLoading] = useState(false), [category, setCategory] = useState(''), [settings, setSettings] = useState(null), [tab, setTab] = useState('history'), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [campaigns, setCampaigns] = useState(null);
    const [deviceConnection, setDeviceConnection] = useState(null);
    const deviceRegistration = useRef(null);
    const preferenceVersion = useRef(0);
    const dialog = useRef(null), seen = useRef(null), sound = useRef(false), interacted = useRef(false), player = useRef(null), mountedToken = useRef(token), refreshVersion = useRef(0);
    mountedToken.current = token;
    const request = useCallback((path, body) => notificationRequest(api, audience, token, path, body), [api, audience, token]);
    const beep = useCallback(() => {
      if (!interacted.current || !sound.current) return;
      player.current?.play();
    }, []);
    const refresh = useCallback(async () => {
      if (!token || document.visibilityState === 'hidden') return;
      const version = ++refreshVersion.current;
      try {
        const [result, soundFeed] = await Promise.all([
          request('/feed' + (category ? `?category=${encodeURIComponent(category)}` : '')),
          mode === 'bell' && audience === 'admin' && category ? request('/feed') : null,
        ]);
        if (!Array.isArray(result.items)) throw new Error('Notifications are unavailable. Please try again later.');
        if (mountedToken.current !== token || version !== refreshVersion.current) return;
        setUnread(result.unread); setItems(result.items); setNext(result.next); setError('');
        if (audience === 'admin') onCountsChange?.({ token, unread: result.unread, unreadByPage: result.unreadByPage || {} });
        const arrivals = soundFeed?.items || result.items;
        const hasNew = seen.current && arrivals.some(item => !seen.current.has(item._id));
        seen.current ||= new Set(); arrivals.forEach(item => seen.current.add(item._id));
        if (mode === 'bell' && audience === 'admin' && hasNew) beep();
      } catch (issue) { if (mountedToken.current === token && version === refreshVersion.current) setError(issue.message); }
      finally { if (mountedToken.current === token && version === refreshVersion.current) setLoading(false); }
    }, [request, token, audience, category, mode, beep, onCountsChange]);
    useEffect(() => {
      setItems([]); setUnread(0); seen.current = null; setLoading(true);
      void refresh();
      const cancelPendingRefresh = () => { refreshVersion.current++; };
      const timer = setInterval(() => void refresh(), 30000), visibility = () => { if (document.visibilityState === 'visible') void refresh(); };
      const interaction = () => {
        interacted.current = true;
        // Resume audio during a user gesture; later push/poll callbacks cannot
        // reliably unlock it under browser autoplay rules.
        if (mode === 'bell' && audience === 'admin') void (player.current ||= createNotificationSound()).unlock();
      };
      const pushed = event => { if (event.data?.type === 'febeul-notification-received' && event.data.audience === audience) void refresh(); };
      document.addEventListener('visibilitychange', visibility); window.addEventListener('pointerdown', interaction); window.addEventListener('keydown', interaction);
      navigator.serviceWorker?.addEventListener('message', pushed);
      if (audience === 'admin') window.addEventListener('febeul-admin-notifications-changed', refresh);
      return () => { cancelPendingRefresh(); clearInterval(timer); document.removeEventListener('visibilitychange', visibility); window.removeEventListener('pointerdown', interaction); window.removeEventListener('keydown', interaction); navigator.serviceWorker?.removeEventListener('message', pushed); window.removeEventListener('febeul-admin-notifications-changed', refresh); };
    }, [refresh, audience, mode]);
    useEffect(() => () => player.current?.close(), []);
    useEffect(() => {
      if (!token) return;
      let active = true;
      const load = () => {
        const version = preferenceVersion.current;
        return request('/preferences').then(result => { if (active && version === preferenceVersion.current && result.preferences && Array.isArray(result.categories)) { setSettings(result); sound.current = result.preferences.sound; } }).catch(() => {});
      };
      const changed = event => {
        if (event.detail?.audience !== audience) return;
        if (typeof event.detail.sound === 'boolean') sound.current = event.detail.sound;
        void load();
      };
      const visible = () => { if (document.visibilityState === 'visible') void load(); };
      void load();
      window.addEventListener('febeul-notification-preferences', changed);
      document.addEventListener('visibilitychange', visible);
      return () => { active = false; window.removeEventListener('febeul-notification-preferences', changed); document.removeEventListener('visibilitychange', visible); };
    }, [request, api, audience, token, mode]);
    useEffect(() => {
      if (!token) return;
      const registration = watchNotificationRegistration({ api, audience, token }, setDeviceConnection);
      deviceRegistration.current = registration;
      return () => { deviceRegistration.current = null; registration.stop(); };
    }, [api, audience, token]);
    useEffect(() => {
      if (mode !== 'bell' || !open) return;
      const node = dialog.current, previous = document.activeElement;
      node?.showModal(); return () => { node?.close(); previous?.focus(); };
    }, [mode, open]);
    const act = async operation => { setBusy(true); setError(''); setNotice(''); try { await operation(); } catch (issue) { setError(issue.message); } finally { setBusy(false); } };
    const read = async item => {
      await request('/read', { id: item._id, clicked: true });
      if (validNotificationLink(item.link, audience)) window.location.assign(item.link);
    };
    const more = () => act(async () => { const result = await request(`/feed?before=${next}${category ? `&category=${category}` : ''}`); setItems(previous => [...previous, ...result.items]); setNext(result.next); });
    const setPreference = (key, value) => setSettings(previous => ({ ...previous, preferences: { ...previous.preferences, [key]: value } }));
    const checkbox = (label, key) => h('label', { className: 'nf-check', key }, h('input', { type: 'checkbox', checked: Boolean(settings.preferences[key]), onChange: event => setPreference(key, event.target.checked) }), label);
    const preferences = showSettings && settings && h('div', { className: 'nf-settings' },
      h('h3', null, 'Notification preferences'), h('p', null, 'Manage browser alerts, notification sounds, and delivery preferences.'),
      h('p', { className: 'nf-muted' }, `Email: ${settings.emailAvailable ? 'available' : 'not configured'} · Browser push: ${settings.pushAvailable ? 'available' : 'not configured'}`),
      h('div', { className: 'nf-actions' }, h('button', { type: 'button', disabled: busy || !settings.pushAvailable, onClick: () => act(async () => { await bindNotificationDevice({ api, audience, token, publicKey: settings.publicKey, requestPermission: true }); setNotice('Browser notifications enabled on this device.'); }) }, 'Enable on this device'), h('button', { type: 'button', disabled: busy, onClick: () => act(async () => { await detachNotificationDevice({ api, audience, token, optOut: true }); setNotice('Browser notifications disabled on this device.'); }) }, 'Disable on this device')),
      h('p', { className: 'nf-muted' }, !pushSupported() ? 'Push is unavailable here. On iPhone or iPad, add this site to your Home Screen and open it there.' : window.Notification?.permission === 'denied' ? 'Push is blocked. You can enable it in browser site settings.' : 'Your browser asks for permission after your first interaction. You can also enable notifications here.'),
      audience === 'admin' && h('div', null,
        checkbox('Play a sound for every new admin notification', 'sound'),
        h('p', { className: 'nf-muted' }, 'Applies to all notification types while the admin tab is active. Background notification sounds follow your device settings.'),
        h('button', { type: 'button', disabled: busy, onClick: () => act(async () => {
          const audio = player.current ||= createNotificationSound();
          if (!await audio.unlock() || !audio.play()) throw new Error('Sound could not start. Allow sound for this site and try again.');
          setNotice('Test sound played. Check your device volume if you cannot hear it.');
        }) }, 'Test sound')),
      h('label', { className: 'nf-label' }, 'Timezone', h('input', { value: settings.preferences.timezone, onChange: event => setPreference('timezone', event.target.value), maxLength: 80 })),
      h('div', { className: 'nf-actions' }, ...[['Quiet hours start', 'quietStart'], ['Quiet hours end', 'quietEnd']].map(([label, key]) => h('label', { className: 'nf-label', key }, label, h('select', { value: settings.preferences[key], onChange: event => setPreference(key, Number(event.target.value)) }, ...Array.from({ length: 24 }, (_, hour) => h('option', { key: hour, value: hour }, `${String(hour).padStart(2, '0')}:00`)))))),
      h('fieldset', null, h('legend', null, 'Categories and channels'), ...settings.categories.map(value => h('div', { className: 'nf-category', key: value }, h('span', null, value), ...['email', 'push'].map(channel => h('label', { key: channel }, h('input', { type: 'checkbox', checked: settings.preferences.categories?.[value]?.[channel] !== false, onChange: event => setPreference('categories', { ...settings.preferences.categories, [value]: { ...settings.preferences.categories?.[value], [channel]: event.target.checked } }) }), channel))))),
      h('button', { type: 'button', disabled: busy, className: 'nf-primary', onClick: () => act(async () => {
        await request('/preferences', settings.preferences);
        if (localStorage.getItem('token') !== token) return;
        sound.current = settings.preferences.sound;
        window.dispatchEvent(new CustomEvent('febeul-notification-preferences', { detail: { audience, sound: settings.preferences.sound } }));
        setNotice('Notification preferences saved.');
      }) }, busy ? 'Saving…' : 'Save preferences'));
    const campaignPanel = canCampaign && h('div', { className: 'nf-settings' }, h('h3', null, 'Campaigns'), h('p', null, 'Compose branded emails in Email Marketing. Queued campaigns send only to opted-in customers.'), h('a', { href: '/send-mail' }, 'Open email composer'), h('button', { type: 'button', onClick: () => act(async () => setCampaigns(await request('/campaigns'))) }, 'Refresh delivery report'), campaigns && h('ul', { className: 'nf-list' }, ...campaigns.campaigns.map(campaign => {
      const reports = campaigns.report.filter(row => row._id.campaignId === campaign._id), accepted = reports.filter(row => row._id.status === 'accepted').reduce((sum, row) => sum + row.count, 0), clicked = reports.reduce((sum, row) => sum + row.clicks, 0);
      return h('li', { key: campaign._id }, h('strong', null, `${campaign.kind} · ${campaign.segment}`), h('p', null, `${campaign.status} · ${accepted} provider-accepted · ${clicked} clicked`));
    })));
    const panel = h('section', { className: `nf-center ${mode === 'page' ? 'nf-page' : ''}`, 'aria-label': `${audience === 'admin' ? 'Admin' : 'Your'} notifications` },
      h('header', { className: 'nf-header' }, h('div', null, h('h2', null, 'Notifications'), h('p', { 'aria-live': 'polite' }, `${unread} unread`)), mode === 'bell' && h('button', { type: 'button', 'aria-label': 'Close notifications', onClick: () => setOpen(false) }, '✕')),
      showSettings && h('nav', { className: 'nf-tabs', 'aria-label': 'Notification views' }, ...[['history', 'History'], ['settings', 'Settings'], ...(canCampaign ? [['campaigns', 'Campaigns']] : [])].map(([value, label]) => h('button', { type: 'button', key: value, 'aria-pressed': tab === value, onClick: () => setTab(value) }, label))),
      error && h('div', { role: 'alert', className: 'nf-error' }, error, h('button', { type: 'button', onClick: () => void refresh() }, 'Retry')),
      deviceConnection?.message && h('div', { role: 'alert', className: 'nf-error' }, deviceConnection.message, h('button', { type: 'button', disabled: deviceConnection.status === 'connecting', onClick: () => deviceRegistration.current?.retry() }, 'Retry browser notifications')),
      notice && h('p', { role: 'status', className: 'nf-notice' }, notice),
      audience === 'customer' && mode === 'page' && settings && h('section', { className: 'nf-settings', 'aria-label': 'Promotional notifications' },
        h('h3', null, 'Offers and promotions'),
        h('label', { className: 'nf-check' }, h('input', { type: 'checkbox', disabled: busy, checked: settings.preferences.marketingPush !== false && settings.preferences.categories?.marketing?.push !== false, onChange: event => {
          const enabled = event.target.checked;
          const previous = settings.preferences;
          preferenceVersion.current++;
          setSettings(current => ({ ...current, preferences: { ...current.preferences, marketingPush: enabled, categories: { ...current.preferences.categories, marketing: { ...current.preferences.categories?.marketing, push: enabled } } } }));
          void act(async () => {
            try { await request('/preferences', { marketingPush: enabled, categories: { ...previous.categories, marketing: { ...previous.categories?.marketing, push: enabled } } }); }
            catch (issue) { setSettings(current => ({ ...current, preferences: previous })); throw issue; }
            setNotice(enabled ? 'Promotional alerts enabled.' : 'Promotional alerts disabled.');
            window.dispatchEvent(new CustomEvent('febeul-notification-preferences', { detail: { audience } }));
          });
        } }), 'Receive promotional browser notifications'),
        h('p', { className: 'nf-muted' }, !pushSupported() ? 'Browser notifications are unavailable here. On iPhone or iPad, open Febeul from your Home Screen.' : window.Notification.permission === 'denied' ? 'Notifications are blocked. You can change this in your browser’s site settings.' : 'Choose which alerts you receive. Your order updates keep their own preferences.'),
        pushSupported() && h('div', { className: 'nf-actions' },
          h('button', { type: 'button', 'data-notification-enable': true, disabled: busy || !settings.pushAvailable || window.Notification.permission === 'denied', onClick: () => act(async () => { await bindNotificationDevice({ api, audience, token, publicKey: settings.publicKey, requestPermission: true }); setNotice('Browser notifications enabled on this device.'); }) }, 'Enable browser notifications'),
          h('button', { type: 'button', disabled: busy, onClick: () => act(async () => { await detachNotificationDevice({ api, audience, token, optOut: true }); setNotice('Browser notifications disabled on this device.'); }) }, 'Disable browser notifications'))),
      showSettings && tab === 'settings' ? preferences || h('p', null, 'Notification settings are unavailable.') : showSettings && tab === 'campaigns' ? campaignPanel : h('div', null,
        h('div', { className: 'nf-actions nf-toolbar' }, audience === 'admin' && h('label', null, 'Category ', h('select', { value: category, onChange: event => setCategory(event.target.value) }, h('option', { value: '' }, 'All'), ...(settings?.categories || []).map(value => h('option', { value, key: value }, value)))), h('button', { type: 'button', disabled: busy || !unread, onClick: () => act(async () => { await request('/read', { all: true }); await refresh(); }) }, 'Mark all as read')),
        loading ? h('p', { role: 'status', className: 'nf-empty' }, 'Loading notifications…') : !items.length ? h('p', { className: 'nf-empty' }, error ? 'Notifications could not be loaded.' : 'You’re all caught up. New updates will appear here.') : h('ul', { className: 'nf-list' }, ...items.map(item => h('li', { key: item._id, className: item.readAt ? '' : 'nf-unread' }, h('span', { className: 'nf-tag' }, `${item.category} · ${item.priority}`), h('h3', null, item.title), h('p', null, item.body), h('time', { dateTime: item.createdAt }, new Date(item.createdAt).toLocaleString(undefined, { timeZone: settings?.preferences.timezone || 'Asia/Kolkata' })), h('div', { className: 'nf-actions' }, h('button', { type: 'button', disabled: busy, onClick: () => act(() => read(item)) }, 'View update'), !item.readAt && h('button', { type: 'button', disabled: busy, onClick: () => act(async () => { await request('/read', { id: item._id }); await refresh(); }) }, 'Mark as read'))))),
        next && h('button', { type: 'button', className: 'nf-more', disabled: busy, onClick: more }, 'Load more')),
      mode === 'bell' && h('footer', null, h('a', { href: '/notifications' }, 'View notification history')));
    if (!token) return mode === 'page' ? h('p', { className: 'nf-empty' }, h('a', { href: audience === 'customer' ? '/auth' : '/' }, 'Sign in to view your notifications')) : null;
    if (mode === 'page') return panel;
    return h(React.Fragment, null, h('button', { type: 'button', className: 'nf-bell', 'aria-label': `Notifications${unread ? `, ${unread} unread` : ''}`, onClick: () => { setOpen(true); void refresh(); }, title: 'Notifications' }, h('svg', { width: 23, height: 23, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, 'aria-hidden': true }, h('path', { d: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4' })), unread > 0 && h('span', { className: 'nf-badge' }, unread > 99 ? '99+' : unread)), open && createPortal(h('dialog', { className: 'nf-dialog', ref: dialog, 'aria-label': 'Notifications', onCancel: event => { event.preventDefault(); setOpen(false); }, onClick: event => { if (event.target === event.currentTarget) setOpen(false); } }, panel), document.body));
  }
  return Center;
}
