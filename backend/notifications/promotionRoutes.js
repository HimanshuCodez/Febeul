import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { NotificationClock, NotificationDelivery, PromotionCampaign, PromotionDay, PromotionDispatch, PromotionSettings, PushSubscription } from './models.js';
import { adminIdentity } from './policy.js';
import { notificationsEnabled } from './outbox.js';
import { pushReady, applicationOrigin } from './transport.js';
import { localBoundary, PROMOTION_AUDIENCES, promotionDefaults, promotionSettings, promotionWindow, validatePromotionCampaign, validatePromotionSettings } from './promotionPolicy.js';

const router = express.Router();
const wrap = handler => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
const writeLimit = rateLimit({ windowMs: 60000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });
const readLimit = rateLimit({ windowMs: 60000, limit: 90, standardHeaders: 'draft-7', legacyHeaders: false });
const actor = req => req.adminId || adminIdentity(req.userEmail);
const bad = message => { const error = new Error(message); error.status = 400; throw error; };
const id = value => { if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value)) bad('Invalid campaign or history identifier.'); return value; };
router.use((req, res, next) => req.role === 'admin' || req.permissions?.includes('/push-notifications') ? next() : res.status(403).json({ success: false, message: 'Push Notification Management permission is required.' }));
router.use(readLimit);
router.get('/settings', wrap(async (_req, res) => {
  const [settings, heartbeat] = await Promise.all([promotionSettings(), NotificationClock.findById('promotion-worker-heartbeat').lean()]);
  res.json({ success: true, settings, audiences: PROMOTION_AUDIENCES, readiness: { notificationsEnabled: notificationsEnabled(), pushConfigured: pushReady(), storefrontOrigin: applicationOrigin('customer'), lastWorkerTick: heartbeat?.value?.at || null } });
}));
router.post('/settings', writeLimit, wrap(async (req, res) => {
  const previous = await promotionSettings(), values = validatePromotionSettings(req.body, previous);
  // Save a complete validated snapshot so concurrent partial edits cannot leave
  // an invalid min/max combination. The most recent complete save wins.
  const snapshot = Object.fromEntries(Object.keys(promotionDefaults()).map(key => [key, Object.hasOwn(values, key) ? values[key] : previous[key]]));
  const update = { $set: { ...snapshot, updatedBy: actor(req) } };
  const settings = await PromotionSettings.findOneAndUpdate({ _id: 'global' }, update, { upsert: true, new: true }).lean().catch(error => {
    if (error.code !== 11000) throw error;
    return PromotionSettings.findByIdAndUpdate('global', update, { new: true }).lean();
  });
  if (values.enabled === false) {
    await NotificationDelivery.updateMany({ automation: true, status: { $in: ['pending', 'retry', 'preparing'] } }, { $set: { status: 'cancelled', errorCode: 'AUTOMATION_DISABLED' }, $unset: { lease: '', leaseUntil: '' } });
  }
  res.json({ success: true, settings });
}));
router.get('/campaigns', wrap(async (_req, res) => {
  const campaigns = await PromotionCampaign.find({ status: { $ne: 'deleted' } }).sort({ createdAt: -1 }).lean();
  res.json({ success: true, campaigns });
}));
router.post('/campaigns', writeLimit, wrap(async (req, res) => {
  if (await PromotionCampaign.countDocuments({ status: { $ne: 'deleted' } }) >= 500) bad('Archive unused campaigns before adding more than 500 templates.');
  const campaign = await PromotionCampaign.create({ ...validatePromotionCampaign(req.body), createdBy: actor(req), updatedBy: actor(req) });
  res.status(201).json({ success: true, campaign });
}));
router.post('/campaigns/:id', writeLimit, wrap(async (req, res) => {
  const campaign = await PromotionCampaign.findOneAndUpdate({ _id: id(req.params.id), status: { $ne: 'deleted' } }, { $set: { ...validatePromotionCampaign(req.body), updatedBy: actor(req) } }, { new: true }).lean();
  if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found.' });
  if (campaign.status !== 'active') await NotificationDelivery.updateMany({ automation: true, campaignId: String(campaign._id), status: { $in: ['pending', 'retry', 'preparing'] } }, { $set: { status: 'cancelled', errorCode: 'CAMPAIGN_PAUSED' }, $unset: { lease: '', leaseUntil: '' } });
  res.json({ success: true, campaign });
}));
router.post('/campaigns/:id/status', writeLimit, wrap(async (req, res) => {
  const status = req.body?.status;
  if (!['active', 'paused', 'deleted'].includes(status)) bad('Choose active, paused, or deleted.');
  const campaign = await PromotionCampaign.findOneAndUpdate({ _id: id(req.params.id), status: { $ne: 'deleted' } }, { $set: { status, updatedBy: actor(req), ...(status === 'deleted' ? { deletedAt: new Date() } : {}) } }, { new: true }).lean();
  if (!campaign) return res.status(404).json({ success: false, message: 'Campaign not found.' });
  if (status !== 'active') await NotificationDelivery.updateMany({ automation: true, campaignId: String(campaign._id), status: { $in: ['pending', 'retry', 'preparing'] } }, { $set: { status: 'cancelled', errorCode: status === 'deleted' ? 'CAMPAIGN_DELETED' : 'CAMPAIGN_PAUSED' }, $unset: { lease: '', leaseUntil: '' } });
  res.json({ success: true, campaign });
}));
router.get('/analytics', wrap(async (_req, res) => {
  const settings = await promotionSettings(), now = new Date(), window = promotionWindow(now, settings);
  const dayStart = localBoundary(window.day, 0, settings.timezone), dayEnd = localBoundary(window.day, 24, settings.timezone);
  const [subscribers, statuses, report, today, scheduledSlots, plans, dispatches] = await Promise.all([
    PushSubscription.aggregate([{ $match: { audience: 'customer' } }, { $group: { _id: '$recipient', active: { $max: { $cond: ['$active', 1, 0] } }, devices: { $sum: { $cond: ['$active', 1, 0] } } } }, { $group: { _id: null, totalSubscribedUsers: { $sum: 1 }, activeSubscribedUsers: { $sum: '$active' }, activeSubscriptions: { $sum: '$devices' } } }]),
    NotificationDelivery.aggregate([{ $match: { automation: true } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    NotificationDelivery.aggregate([{ $match: { automation: true } }, { $group: { _id: { campaignId: '$campaignId', name: '$campaignName', status: '$status' }, count: { $sum: 1 }, clicks: { $sum: { $cond: ['$clickedAt', 1, 0] } } } }]),
    NotificationDelivery.countDocuments({ automation: true, status: 'accepted', acceptedAt: { $gte: dayStart, $lt: dayEnd } }),
    PromotionDispatch.countDocuments({ scheduledAt: { $gte: dayStart, $lt: dayEnd }, status: { $in: ['pending', 'expanding'] } }),
    PromotionDay.find({}).sort({ _id: -1 }).limit(7).select('_id timezone slots').lean(),
    PromotionDispatch.find({ day: window.day }).sort({ scheduledAt: 1 }).lean(),
  ]);
  const counts = Object.fromEntries(statuses.map(row => [row._id, row.count]));
  res.json({ success: true, analytics: { ...(subscribers[0] || { totalSubscribedUsers: 0, activeSubscribedUsers: 0, activeSubscriptions: 0 }), _id: undefined, counts, totalScheduledNotifications: statuses.reduce((sum, row) => sum + row.count, 0), sentToday: today, scheduledSlots, report, plans, dispatches, timezone: settings.timezone } });
}));
router.get('/history', wrap(async (req, res) => {
  const settings = await promotionSettings(), query = { automation: true };
  if (req.query.campaign) query.campaignId = id(req.query.campaign);
  if (req.query.audience) { if (!PROMOTION_AUDIENCES.includes(req.query.audience)) bad('Invalid audience.'); query.$and = [{ $or: [{ targetAudience: req.query.audience }, { globalAudience: req.query.audience }] }]; }
  if (req.query.status) { if (!['pending', 'retry', 'preparing', 'sending', 'accepted', 'failed', 'uncertain', 'skipped', 'cancelled', 'disabled'].includes(req.query.status)) bad('Invalid status.'); query.status = req.query.status; }
  for (const key of ['from', 'to']) if (req.query[key]) {
    const date = req.query[key];
    const parsed = new Date(`${date}T00:00:00Z`);
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== date) bad('Invalid date.');
    query.createdAt = { ...query.createdAt, [key === 'from' ? '$gte' : '$lt']: localBoundary(date, key === 'from' ? 0 : 24, settings.timezone) };
  }
  if (req.query.before) {
    const boundary = await NotificationDelivery.findOne({ ...query, _id: typeof req.query.before === 'string' && /^[a-f\d]{64}$/.test(req.query.before) ? req.query.before : '' }).select('createdAt').lean();
    if (!boundary) bad('Invalid history cursor.');
    query.$and = [...(query.$and || []), { $or: [{ createdAt: { $lt: boundary.createdAt } }, { createdAt: boundary.createdAt, _id: { $lt: req.query.before } }] }];
  }
  const rows = await NotificationDelivery.find(query).sort({ createdAt: -1, _id: -1 }).limit(26).select('_id createdAt dueAt acceptedAt clickedAt campaignId campaignName targetAudience globalAudience status errorCode attempts dispatchId').lean();
  res.json({ success: true, items: rows.slice(0, 25), next: rows.length > 25 ? rows[24]._id : null });
}));
router.use((error, _req, res, next) => error.status === 400 ? res.status(400).json({ success: false, message: error.message }) : next(error));
export default router;
