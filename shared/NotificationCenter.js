/* eslint-disable react/prop-types -- Both apps supply this shared factory's props. */
// React is supplied by each app, avoiding cross-app React 18/19 duplication.
import { notificationRequest, bindNotificationDevice, detachNotificationDevice, beginNotificationSession, pushSupported } from './notificationClient.js';
import { validNotificationLink } from './notifications.js';
export function createNotificationCenter(React, createPortal) {
  const { createElement: h, useState, useEffect, useRef, useCallback } = React;
  function Center({ api, audience, token, mode = 'bell', canCampaign = false }) {
    const [open, setOpen] = useState(mode === 'page'), [items, setItems] = useState([]), [unread, setUnread] = useState(0), [next, setNext] = useState(null);
    const [error, setError] = useState(''), [loading, setLoading] = useState(false), [category, setCategory] = useState(''), [settings, setSettings] = useState(null), [tab, setTab] = useState('history'), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [campaigns, setCampaigns] = useState(null);
    const dialog = useRef(null), seen = useRef(null), sound = useRef(false), interacted = useRef(false), mountedToken = useRef(token);
    mountedToken.current = token;
    const request = useCallback((path, body) => notificationRequest(api, audience, token, path, body), [api, audience, token]);
    const beep = () => {
      if (!interacted.current || !sound.current) return;
      try { const Audio = window.AudioContext || window.webkitAudioContext; const ctx = new Audio(), oscillator = ctx.createOscillator(), gain = ctx.createGain(); oscillator.connect(gain); gain.connect(ctx.destination); gain.gain.setValueAtTime(.08, ctx.currentTime); gain.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + .25); oscillator.frequency.value = 650; oscillator.start(); oscillator.stop(ctx.currentTime + .25); oscillator.onended = () => void ctx.close(); } catch { /* unsupported or autoplay blocked */ }
    };
    const refresh = useCallback(async () => {
      if (!token || document.visibilityState === 'hidden') return;
      try {
        const result = await request('/feed' + (category ? `?category=${encodeURIComponent(category)}` : ''));
        if (!Array.isArray(result.items)) throw new Error('Notifications are unavailable. Please try again later.');
        if (mountedToken.current !== token) return;
        setUnread(result.unread); setItems(result.items); setNext(result.next); setError('');
        if (mode === 'bell' && audience === 'admin' && seen.current && result.items.some(item => item.event === 'admin.order' && !seen.current.has(item._id))) beep();
        seen.current ||= new Set(); result.items.forEach(item => seen.current.add(item._id));
      } catch (issue) { if (mountedToken.current === token) setError(issue.message); }
      finally { if (mountedToken.current === token) setLoading(false); }
    }, [request, token, audience, category, mode]);
    useEffect(() => {
      setItems([]); setUnread(0); seen.current = null; setLoading(true);
      void refresh();
      const timer = setInterval(() => void refresh(), 30000), visibility = () => { if (document.visibilityState === 'visible') void refresh(); };
      const interaction = () => { interacted.current = true; };
      document.addEventListener('visibilitychange', visibility); window.addEventListener('pointerdown', interaction); window.addEventListener('keydown', interaction);
      return () => { clearInterval(timer); document.removeEventListener('visibilitychange', visibility); window.removeEventListener('pointerdown', interaction); window.removeEventListener('keydown', interaction); };
    }, [refresh]);
    useEffect(() => {
      if (!token) return;
      let active = true;
      void request('/preferences').then(result => { if (active && result.preferences && Array.isArray(result.categories)) { setSettings(result); sound.current = result.preferences.sound; } }).catch(() => {});
      if (mode === 'bell') void beginNotificationSession({ api, audience, token });
      return () => { active = false; };
    }, [request, api, audience, token, mode]);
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
    const preferences = settings && h('div', { className: 'nf-settings' },
      h('h3', null, 'Notification preferences'), h('p', null, 'Order and account updates are enabled by default. Optional messages require separate consent for each channel.'),
      h('p', { className: 'nf-muted' }, `Email: ${settings.emailAvailable ? 'available' : 'not configured'} · Browser push: ${settings.pushAvailable ? 'available' : 'not configured'}`),
      h('div', { className: 'nf-actions' }, h('button', { type: 'button', disabled: busy || !settings.pushAvailable, onClick: () => act(async () => { await bindNotificationDevice({ api, audience, token, publicKey: settings.publicKey, requestPermission: true }); setNotice('Browser notifications enabled on this device.'); }) }, 'Enable on this device'), h('button', { type: 'button', disabled: busy, onClick: () => act(async () => { await detachNotificationDevice({ api, audience, token, optOut: true }); setNotice('Browser notifications disabled on this device.'); }) }, 'Disable on this device')),
      h('p', { className: 'nf-muted' }, !pushSupported() ? 'Push is unavailable here. On iPhone or iPad, add this site to your Home Screen and open it there.' : window.Notification?.permission === 'denied' ? 'Push is blocked. You can enable it in browser site settings.' : 'Your browser asks for permission only when you select Enable.'),
      audience === 'customer' && h('fieldset', null, h('legend', null, 'Optional messages'), checkbox('Sale and collection emails', 'marketingEmail'), checkbox('Sale and collection push notifications', 'marketingPush'), checkbox('Cart, wishlist and review reminder emails', 'engagementEmail'), checkbox('Cart, wishlist and review push reminders', 'engagementPush'), h('p', { className: 'nf-muted' }, 'Optional messages are limited to two deliveries per day across email and push.')),
      audience === 'admin' && checkbox('Play a sound for new orders after I interact with this page', 'sound'),
      h('label', { className: 'nf-label' }, 'Timezone', h('input', { value: settings.preferences.timezone, onChange: event => setPreference('timezone', event.target.value), maxLength: 80 })),
      h('div', { className: 'nf-actions' }, ...[['Quiet hours start', 'quietStart'], ['Quiet hours end', 'quietEnd']].map(([label, key]) => h('label', { className: 'nf-label', key }, label, h('select', { value: settings.preferences[key], onChange: event => setPreference(key, Number(event.target.value)) }, ...Array.from({ length: 24 }, (_, hour) => h('option', { key: hour, value: hour }, `${String(hour).padStart(2, '0')}:00`)))))),
      h('fieldset', null, h('legend', null, 'Categories and channels'), ...settings.categories.map(value => h('div', { className: 'nf-category', key: value }, h('span', null, value), ...['email', 'push'].map(channel => h('label', { key: channel }, h('input', { type: 'checkbox', checked: settings.preferences.categories?.[value]?.[channel] !== false, onChange: event => setPreference('categories', { ...settings.preferences.categories, [value]: { ...settings.preferences.categories?.[value], [channel]: event.target.checked } }) }), channel))))),
      h('button', { type: 'button', disabled: busy, className: 'nf-primary', onClick: () => act(async () => { await request('/preferences', settings.preferences); sound.current = settings.preferences.sound; setNotice('Notification preferences saved.'); }) }, busy ? 'Saving…' : 'Save preferences'));
    const campaignPanel = canCampaign && h('div', { className: 'nf-settings' }, h('h3', null, 'Campaigns'), h('p', null, 'Compose branded emails in Email Marketing. Queued campaigns send only to opted-in customers.'), h('a', { href: '/send-mail' }, 'Open email composer'), h('button', { type: 'button', onClick: () => act(async () => setCampaigns(await request('/campaigns'))) }, 'Refresh delivery report'), campaigns && h('ul', { className: 'nf-list' }, ...campaigns.campaigns.map(campaign => {
      const reports = campaigns.report.filter(row => row._id.campaignId === campaign._id), accepted = reports.filter(row => row._id.status === 'accepted').reduce((sum, row) => sum + row.count, 0), clicked = reports.reduce((sum, row) => sum + row.clicks, 0);
      return h('li', { key: campaign._id }, h('strong', null, `${campaign.kind} · ${campaign.segment}`), h('p', null, `${campaign.status} · ${accepted} provider-accepted · ${clicked} clicked`));
    })));
    const panel = h('section', { className: `nf-center ${mode === 'page' ? 'nf-page' : ''}`, 'aria-label': `${audience === 'admin' ? 'Admin' : 'Your'} notifications` },
      h('header', { className: 'nf-header' }, h('div', null, h('h2', null, 'Notifications'), h('p', { 'aria-live': 'polite' }, `${unread} unread`)), mode === 'bell' && h('button', { type: 'button', 'aria-label': 'Close notifications', onClick: () => setOpen(false) }, '✕')),
      h('nav', { className: 'nf-tabs', 'aria-label': 'Notification views' }, ...[['history', 'History'], ['settings', 'Settings'], ...(canCampaign ? [['campaigns', 'Campaigns']] : [])].map(([value, label]) => h('button', { type: 'button', key: value, 'aria-pressed': tab === value, onClick: () => setTab(value) }, label))),
      error && h('div', { role: 'alert', className: 'nf-error' }, error, h('button', { type: 'button', onClick: () => void refresh() }, 'Retry')),
      notice && h('p', { role: 'status', className: 'nf-notice' }, notice),
      tab === 'settings' ? preferences || h('p', null, 'Notification settings are unavailable.') : tab === 'campaigns' ? campaignPanel : h('div', null,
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
