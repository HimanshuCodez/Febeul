import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { createHash, ECDH } from 'node:crypto';
import authUser from '../middleware/auth.js';
import adminAuth from '../middleware/adminAuth.js';
import userModel from '../models/userModel.js';
import { Notification, NotificationPreference, NotificationConsent, NotificationDelivery, NotificationEvent, NotificationCampaign, PushSubscription } from './models.js';
import { notificationsEnabled, digest } from './outbox.js';
import { adminIdentity, notificationPreferences } from './policy.js';
import { emailReady, pushReady, readScopedToken, applicationOrigin, applicationOrigins } from './transport.js';
import { eventLink } from './events.js';
import { NOTIFICATION_CATALOG, NOTIFICATION_CATEGORIES, ADMIN_NOTIFICATION_PAGES } from '../../shared/notifications.js';
import promotionRouter from './promotionRoutes.js';

const router = express.Router();
const wrap = handler => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
const tokenHash = token => createHash('sha256').update(token || '').digest('hex');
const scoped = req => ({ recipient: req.audience === 'admin' ? req.adminId || adminIdentity(req.userEmail) : req.userId, audience: req.audience });
const feedScope = req => ({ ...scoped(req), ...(req.audience === 'admin' && req.role !== 'admin' ? { permission: { $in: req.permissions || [] } } : {}) });
const enabled = (req, res, next) => notificationsEnabled() ? next() : res.status(503).json({ success: false, code: 'NOTIFICATIONS_DISABLED', message: 'Notifications are not enabled yet.' });
const validId = id => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id);
const mutationLimit = rateLimit({ windowMs: 60000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false });
// Management stays available during rollout, with its own explicit permission.
router.use('/admin/promotions', adminAuth, promotionRouter);

for (const audience of ['customer', 'admin']) {
  const base = `/${audience}`;
  router.use(base, audience === 'admin' ? adminAuth : authUser, enabled, (req, _res, next) => {
    req.audience = audience;
    // Canonicalizing a notification recipient needs the notification database,
    // but must not add a database dependency to unrelated environment-admin routes.
    if (audience === 'admin' && !req.adminId && req.role === 'admin') {
      userModel.findOne({ email: req.userEmail, role: 'admin', isBlocked: { $ne: true } }).select('_id').lean()
        .then(owner => { if (owner) req.adminId = String(owner._id); next(); }).catch(next);
    } else next();
  });
  router.get(`${base}/feed`, wrap(async (req, res) => {
    const scope = feedScope(req), query = { ...scope };
    if (req.query.category) {
      if (!NOTIFICATION_CATEGORIES.includes(req.query.category)) return res.status(400).json({ success: false, message: 'Invalid category.' });
      query.category = req.query.category;
    }
    if (req.query.before) {
      const boundary = await Notification.findOne({ ...scope, _id: validId(req.query.before) ? req.query.before : null }).select('createdAt').lean();
      if (!boundary) return res.status(400).json({ success: false, message: 'Invalid page cursor.' });
      query.$or = [{ createdAt: { $lt: boundary.createdAt } }, { createdAt: boundary.createdAt, _id: { $lt: boundary._id } }];
    }
    const [rows, summary] = await Promise.all([
      Notification.find(query).sort({ createdAt: -1, _id: -1 }).limit(21).select('event category priority title body link readAt clickedAt createdAt').lean(),
      audience === 'admin'
        ? Notification.aggregate([
          { $match: { ...scope, readAt: null } },
          { $group: { _id: { $arrayElemAt: [{ $split: [{ $ifNull: ['$link', ''] }, '?'] }, 0] }, count: { $sum: 1 } } },
        ])
        : Notification.countDocuments({ ...scope, readAt: null }),
    ]);
    const unread = audience === 'admin' ? summary.reduce((sum, row) => sum + row.count, 0) : summary;
    const unreadByPage = audience === 'admin' ? Object.fromEntries(summary.filter(row => ADMIN_NOTIFICATION_PAGES.includes(row._id)).map(row => [row._id, row.count])) : undefined;
    res.json({ success: true, items: rows.slice(0, 20), unread, ...(unreadByPage ? { unreadByPage } : {}), next: rows.length > 20 ? String(rows[19]._id) : null });
  }));
  router.post(`${base}/read`, mutationLimit, wrap(async (req, res) => {
    const all = req.body?.all === true, id = req.body?.id;
    if (!all && !validId(id)) return res.status(400).json({ success: false, message: 'Choose a notification.' });
    const now = new Date(), query = { ...feedScope(req), ...(all ? { createdAt: { $lte: now }, readAt: null } : { _id: id }) };
    const result = await Notification.updateMany(query, { $set: { readAt: now, ...(req.body.clicked === true && !all ? { clickedAt: now } : {}) } });
    if (!all && !result.matchedCount) return res.status(404).json({ success: false, message: 'Notification not found.' });
    res.json({ success: true });
  }));
  router.get(`${base}/preferences`, wrap(async (req, res) => {
    const scope = scoped(req), saved = await NotificationPreference.findOne(scope).lean();
    res.json({ success: true, preferences: notificationPreferences(audience, saved), pushAvailable: pushReady(), emailAvailable: emailReady(), publicKey: pushReady() ? process.env.VAPID_PUBLIC_KEY : null, categories: [...new Set(Object.values(NOTIFICATION_CATALOG).filter(def => def.audience === audience && (audience === 'customer' || req.role === 'admin' || req.permissions.includes(def.permission))).map(def => def.category))], devices: await PushSubscription.countDocuments({ ...scope, active: true }) });
  }));
  router.post(`${base}/preferences`, mutationLimit, wrap(async (req, res) => {
    const fields = ['marketingEmail', 'marketingPush', 'engagementEmail', 'engagementPush', 'sound'], values = {}, body = req.body || {};
    for (const field of fields) if (field in body) { if (typeof body[field] !== 'boolean') return res.status(400).json({ success: false, message: 'Invalid notification preference.' }); values[field] = body[field]; }
    if (body.timezone !== undefined) { try { if (typeof body.timezone !== 'string' || body.timezone.length > 80) throw new Error(); new Intl.DateTimeFormat('en', { timeZone: body.timezone }); values.timezone = body.timezone; } catch { return res.status(400).json({ success: false, message: 'Invalid timezone.' }); } }
    for (const field of ['quietStart', 'quietEnd']) if (field in body) { if (!Number.isInteger(body[field]) || body[field] < 0 || body[field] > 23) return res.status(400).json({ success: false, message: 'Quiet hours must be between 0 and 23.' }); values[field] = body[field]; }
    if (body.categories !== undefined) {
      if (!body.categories || typeof body.categories !== 'object' || Array.isArray(body.categories)) return res.status(400).json({ success: false, message: 'Invalid categories.' });
      const categories = {};
      for (const [category, channels] of Object.entries(body.categories)) {
        if (!NOTIFICATION_CATEGORIES.includes(category) || !channels || typeof channels !== 'object' || Array.isArray(channels) || Object.entries(channels).some(([channel, value]) => !['email', 'push'].includes(channel) || typeof value !== 'boolean')) return res.status(400).json({ success: false, message: 'Invalid category channels.' });
        categories[category] = channels;
      }
      values.categories = categories;
    }
    const scope = scoped(req), previous = await NotificationPreference.findOne(scope).lean();
    // Embedded consent evidence commits atomically with the settings, including
    // on standalone MongoDB. The separate collection supports audit queries.
    const effective = notificationPreferences(audience, previous);
    const consents = fields.filter(field => field !== 'sound' && field in values && values[field] !== effective[field]).map(field => ({ ...scope, channel: field, enabled: values[field], source: 'notification-settings', at: new Date() }));
    await NotificationPreference.updateOne(scope, { $set: values, $inc: { version: 1 }, ...(consents.length ? { $push: { consentHistory: { $each: consents } } } : {}) }, { upsert: true });
    if (audience === 'customer' && (values.marketingPush === false || values.categories?.marketing?.push === false)) await NotificationDelivery.updateMany({ ...scope, automation: true, status: { $in: ['pending', 'retry', 'preparing'] } }, { $set: { status: 'cancelled', errorCode: 'CONSENT_WITHDRAWN' }, $unset: { lease: '', leaseUntil: '' } });
    if (consents.length) await NotificationConsent.insertMany(consents);
    res.json({ success: true });
  }));
  router.post(`${base}/subscribe`, mutationLimit, wrap(async (req, res) => {
    const body = req.body || {}, subscription = body.subscription;
    let endpoint, origin;
    try {
      endpoint = new URL(subscription.endpoint); origin = new URL(body.origin).origin;
      const hosts = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com', 'wns2-par02p.notify.windows.com'];
      if (endpoint.protocol !== 'https:' || endpoint.port || endpoint.username || endpoint.password || endpoint.hash || !(hosts.includes(endpoint.hostname) || endpoint.hostname.endsWith('.push.services.mozilla.com') || endpoint.hostname.endsWith('.notify.windows.com')) || endpoint.href.length > 4096) throw new Error();
      if ((req.headers.origin && req.headers.origin !== origin) || (!applicationOrigins(audience).includes(origin) && !(process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)))) throw new Error();
      for (const [key, bytes] of [['p256dh', 65], ['auth', 16]]) if (typeof subscription.keys?.[key] !== 'string' || !/^[A-Za-z0-9_-]+={0,2}$/.test(subscription.keys[key]) || Buffer.from(subscription.keys[key], 'base64url').length !== bytes) throw new Error();
      ECDH.convertKey(Buffer.from(subscription.keys.p256dh, 'base64url'), 'prime256v1');
      if (typeof body.device !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(body.device)) throw new Error();
    } catch { return res.status(400).json({ success: false, message: 'Invalid push subscription.' }); }
    await PushSubscription.updateOne({ endpointHash: digest(endpoint.href) }, { $set: { ...scoped(req), endpoint: endpoint.href, keys: subscription.keys, device: body.device, origin, active: true, sessionHash: tokenHash(req.headers.token), attachedAt: new Date() } }, { upsert: true });
    await PushSubscription.updateMany({ ...scoped(req), device: body.device, endpointHash: { $ne: digest(endpoint.href) } }, { $set: { active: false } });
    res.json({ success: true, binding: tokenHash(req.headers.token) });
  }));
  router.post(`${base}/detach`, mutationLimit, wrap(async (req, res) => {
    if (typeof req.body?.device !== 'string' || req.body.device.length > 80) return res.status(400).json({ success: false, message: 'Invalid device.' });
    await PushSubscription.updateMany({ ...scoped(req), device: req.body.device }, { $set: { active: false } });
    const detached = await PushSubscription.find({ ...scoped(req), device: req.body.device }).select('_id').lean();
    if (detached.length) await NotificationDelivery.updateMany({ ...scoped(req), automation: true, subscription: { $in: detached.map(row => row._id) }, status: { $in: ['pending', 'retry', 'preparing'] } }, { $set: { status: 'cancelled', errorCode: 'DEVICE_DISABLED' }, $unset: { lease: '', leaseUntil: '' } });
    res.json({ success: true });
  }));
}
router.post('/admin/read-page', mutationLimit, wrap(async (req, res) => {
  const page = req.body?.page;
  if (!ADMIN_NOTIFICATION_PAGES.includes(page) || page === '/notifications') return res.status(400).json({ success: false, message: 'Choose an activity page.' });
  if (req.role !== 'admin' && !req.permissions.includes(page)) return res.status(403).json({ success: false, message: 'Access denied.' });
  const now = new Date();
  const result = await Notification.updateMany({ ...feedScope(req), readAt: null, createdAt: { $lte: now }, link: new RegExp(`^${page}(?:\\?|$)`) }, { $set: { readAt: now } });
  res.json({ success: true, updated: result.modifiedCount });
}));
router.get('/admin/campaigns', wrap(async (req, res) => {
  const rows = await NotificationCampaign.find({}).sort({ createdAt: -1 }).limit(30).lean();
  const report = await NotificationDelivery.aggregate([{ $match: { campaignId: { $in: rows.map(row => String(row._id)) } } }, { $group: { _id: { campaignId: '$campaignId', status: '$status' }, count: { $sum: 1 }, clicks: { $sum: { $cond: ['$clickedAt', 1, 0] } } } }]);
  res.json({ success: true, campaigns: rows, report });
}));
router.post('/admin/campaigns', mutationLimit, wrap(async (req, res) => {
  if (!['sale', 'collection'].includes(req.body?.kind) || !['all', 'luxe', 'regular'].includes(req.body?.segment)) return res.status(400).json({ success: false, message: 'Choose a campaign type and customer segment.' });
  const campaign = await NotificationCampaign.create({ kind: req.body.kind, segment: req.body.segment, createdBy: scoped(req).recipient, status: 'queued', processedAfter: '' });
  res.json({ success: true, campaign });
}));

router.get('/click', wrap(async (req, res) => {
  let claims; try { claims = readScopedToken(req.query.token, 'click'); } catch { return res.status(400).send('This notification link has expired. Please sign in to view your notifications.'); }
  const job = await NotificationDelivery.findOne({ _id: claims.delivery, recipient: claims.recipient, audience: claims.audience }).lean();
  const event = job && await NotificationEvent.findById(job.eventKey).lean();
  if (!event) return res.status(404).send('Notification not found.');
  await NotificationDelivery.updateOne({ _id: job._id }, { $set: { clickedAt: new Date() } });
  res.set('Referrer-Policy', 'no-referrer'); res.redirect(303, `${applicationOrigin(job.audience)}${eventLink(event, job.audience)}`);
}));
router.post('/push-click', mutationLimit, wrap(async (req, res) => {
  let claims; try { claims = readScopedToken(req.body?.token, 'push-click'); } catch { return res.status(400).json({ success: false }); }
  const sub = await PushSubscription.exists({ _id: claims.subscription, recipient: claims.recipient, audience: claims.audience, active: true });
  if (!sub) return res.status(403).json({ success: false });
  await NotificationDelivery.updateOne({ _id: claims.delivery, subscription: claims.subscription, recipient: claims.recipient, audience: claims.audience }, { $set: { clickedAt: new Date() } });
  res.json({ success: true });
}));
router.get('/unsubscribe', (req, res) => {
  try { const claims = readScopedToken(req.query.token, 'unsubscribe'); if (!['marketing', 'engagement'].includes(claims.category) || claims.channel !== 'email') throw new Error(); }
  catch { return res.status(400).send('This unsubscribe link has expired. Please use a recent unsubscribe link.'); }
  res.set('Cache-Control', 'no-store'); res.type('html').send(`<html><meta name="viewport" content="width=device-width"><title>Febeul email preferences</title><body style="font-family:system-ui;max-width:36rem;margin:4rem auto;padding:1rem"><h1>Email preferences</h1><p>Stop these optional Febeul emails? Your order and account updates will remain available.</p><form method="post"><input type="hidden" name="token" value="${String(req.query.token).replace(/[^a-zA-Z0-9._-]/g, '')}"><button style="padding:1rem">Unsubscribe</button></form></body></html>`);
});
router.post('/unsubscribe', express.urlencoded({ extended: false, limit: '4kb' }), mutationLimit, wrap(async (req, res) => {
  let claims; try { claims = readScopedToken(req.body?.token, 'unsubscribe'); if (!['marketing', 'engagement'].includes(claims.category) || claims.channel !== 'email') throw new Error(); } catch { return res.status(400).send('Invalid unsubscribe link.'); }
  const scope = { recipient: claims.recipient, audience: claims.audience };
  await NotificationPreference.updateOne(scope, { $set: { [`${claims.category}Email`]: false }, $inc: { version: 1 }, $push: { consentHistory: { channel: `${claims.category}Email`, enabled: false, source: 'email-unsubscribe', at: new Date() } } }, { upsert: true });
  await NotificationConsent.create({ ...scope, channel: `${claims.category}Email`, enabled: false, source: 'email-unsubscribe', at: new Date() });
  res.send('You have been unsubscribed from these optional emails. Your order and account updates will continue.');
}));
export default router;
