import { randomUUID } from 'node:crypto';
import { NotificationBudget, NotificationClock, NotificationDelivery, NotificationEvent, PromotionCampaign, PromotionDay, PromotionDispatch, PromotionUserState, PushSubscription } from './models.js';
import { digest, notificationsEnabled } from './outbox.js';
import { localTime, quietUntil } from './policy.js';
import { sendNotificationPush, pushReady } from './transport.js';
import { campaignEligible, choosePromotion, matchesPromotionAudience, promotionOptedIn, promotionRecipients, promotionSettings, promotionWindow, randomizedSlots } from './promotionPolicy.js';

const pending = ['pending', 'retry', 'preparing'];
const workerNumber = (name, fallback, min, max) => { const value = Number(process.env[name]); return Number.isInteger(value) && value >= min && value <= max ? value : fallback; };
const safeUpsert = promise => promise.catch(error => { if (error.code !== 11000) throw error; });
async function bulk(model, operations) {
  if (!operations.length) return;
  try { await model.bulkWrite(operations, { ordered: false }); }
  catch (error) { if (!error.writeErrors?.length || error.writeErrors.some(issue => issue.code !== 11000)) throw error; }
}
const insert = (id, document) => ({ updateOne: { filter: { _id: id }, update: { $setOnInsert: document }, upsert: true } });

export async function ensurePromotionDay(now = new Date(), settings) {
  settings ||= await promotionSettings();
  if (!settings.enabled) return null;
  const window = promotionWindow(now, settings);
  let plan = await PromotionDay.findById(window.day).lean();
  if (!plan) {
    const slots = randomizedSlots(window.day, settings);
    await safeUpsert(PromotionDay.updateOne({ _id: window.day }, { $setOnInsert: { timezone: settings.timezone, slots, settings } }, { upsert: true }));
    plan = await PromotionDay.findById(window.day).lean();
  }
  // Repair partially written dispatch records after a process interruption.
  await bulk(PromotionDispatch, plan.slots.map((date, slot) => insert(`${plan._id}:${slot}`, {
    day: plan._id, slot, scheduledAt: date, expiresAt: new Date(Math.min(+date + plan.settings.missedGraceMinutes * 60000, +promotionWindow(date, plan.settings).end)), status: 'pending', processedAfter: '',
  })));
  return plan;
}

async function expandDispatch(dispatch, settings, campaigns, now, pageLimit) {
  const token = randomUUID(), startedAt = Date.now();
  const lock = await PromotionDispatch.findOneAndUpdate({ _id: dispatch._id, status: { $in: ['pending', 'expanding'] }, $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }] }, { $set: { status: 'expanding', lease: token, leaseUntil: new Date(+now + 120000) } }, { new: true }).lean();
  if (!lock) return;
  let cursor = lock.processedAfter;
  try {
    for (let page = 0; page < pageLimit; page++) {
      const clock = new Date(+now + Date.now() - startedAt);
      if (clock >= lock.expiresAt || clock >= promotionWindow(clock, settings).end) return;
      const subscriptions = await PushSubscription.aggregate([
        { $match: { audience: 'customer', active: true, recipient: { $gt: cursor } } },
        { $sort: { recipient: 1, updatedAt: -1, _id: 1 } },
        { $group: { _id: '$recipient', subscription: { $first: '$_id' } } },
        { $sort: { _id: 1 } }, { $limit: 100 },
      ]);
      if (!subscriptions.length) {
        await PromotionDispatch.updateOne({ _id: lock._id, lease: token }, { $set: { status: 'queued', completedAt: clock }, $unset: { lease: '', leaseUntil: '' } });
        return;
      }
      const context = await promotionRecipients(subscriptions.map(row => row._id));
      const events = new Map(), jobs = [];
      for (const subscription of subscriptions) {
        const recipient = subscription._id, campaign = choosePromotion(campaigns, settings, recipient, context, clock);
        if (!campaign) continue;
        const quiet = quietUntil(clock, context.preferences.get(recipient)), dueAt = quiet || clock;
        if (+dueAt >= +lock.expiresAt || +dueAt >= +new Date(campaign.endAt)) continue;
        const campaignId = String(campaign._id), eventId = digest(['promotion', lock._id, campaignId]);
        events.set(eventId, insert(eventId, { event: 'marketing.automated', source: 'promotion', sourceId: campaignId, occurredAt: clock, expandedAt: clock, data: { campaignId, dispatchId: lock._id, title: campaign.title, body: campaign.message, image: campaign.image, destination: campaign.destination } }));
        const jobId = digest(['promotion', lock._id, recipient]);
        jobs.push(insert(jobId, { eventKey: eventId, recipient, audience: 'customer', event: 'marketing.automated', category: 'marketing', channel: 'push', subscription: subscription.subscription, sourceId: campaignId, status: 'pending', dueAt, expiresAt: new Date(Math.min(+lock.expiresAt, +new Date(campaign.endAt))), automation: true, campaignId, campaignName: campaign.name, dispatchId: lock._id, targetAudience: campaign.audience, globalAudience: settings.audience }));
      }
      await bulk(NotificationEvent, [...events.values()]);
      await bulk(NotificationDelivery, jobs);
      cursor = subscriptions.at(-1)._id;
      // Never advance a cursor without owning the current fencing token.
      const saved = await PromotionDispatch.updateOne({ _id: lock._id, lease: token, leaseUntil: { $gt: clock } }, { $set: { processedAfter: cursor, leaseUntil: new Date(+clock + 120000) } });
      if (!saved.modifiedCount) return;
    }
  } finally {
    await PromotionDispatch.updateOne({ _id: lock._id, lease: token }, { $unset: { lease: '', leaseUntil: '' } });
  }
}

export async function schedulePromotions({ now = new Date(), pageLimit = workerNumber('PROMOTION_EXPANSION_PAGES', 10, 1, 100) } = {}) {
  const settings = await promotionSettings();
  await PromotionDispatch.updateMany({ status: { $in: ['pending', 'expanding'] }, expiresAt: { $lte: now } }, { $set: { status: 'skipped', errorCode: 'MISSED_SLOT', completedAt: now }, $unset: { lease: '', leaseUntil: '' } });
  if (!settings.enabled) return;
  await ensurePromotionDay(now, settings);
  const window = promotionWindow(now, settings);
  if (now < window.start || now >= window.end) return;
  const campaigns = await PromotionCampaign.find({ status: 'active', startAt: { $lte: now }, endAt: { $gt: now } }).lean();
  const dispatches = await PromotionDispatch.find({ day: window.day, slot: { $lt: settings.maxDaily }, status: { $in: ['pending', 'expanding'] }, scheduledAt: { $lte: now }, expiresAt: { $gt: now } }).sort({ scheduledAt: 1 }).limit(2).lean();
  for (const dispatch of dispatches) await expandDispatch(dispatch, settings, campaigns, now, pageLimit);
}

export async function reservePromotionPushSlot(job, settings, now) {
  const day = localTime(now, settings.timezone).day, id = `promotion:${job.recipient}:${day}`;
  await safeUpsert(NotificationBudget.updateOne({ _id: id }, { $setOnInsert: { slots: [], expiresAt: new Date(+now + 3 * 86400000) } }, { upsert: true }));
  const budget = await NotificationBudget.findOneAndUpdate({ _id: id, $or: [{ slots: job._id }, { [`slots.${settings.maxDaily - 1}`]: { $exists: false } }] }, { $addToSet: { slots: job._id } });
  return Boolean(budget);
}
async function reserveAttempt(job, settings, now) {
  const key = String(job.campaignId), minimum = new Date(+now - settings.minIntervalMinutes * 60000), cooldown = new Date(+now - settings.cooldownHours * 3600000);
  await safeUpsert(PromotionUserState.updateOne({ _id: job.recipient }, { $setOnInsert: { campaigns: {} } }, { upsert: true }));
  const state = await PromotionUserState.findOneAndUpdate({ _id: job.recipient, $or: [
    { activeJob: job._id },
    { $and: [{ $or: [{ lastAttemptAt: null }, { lastAttemptAt: { $lte: minimum } }] }, { $or: [{ [`campaigns.${key}`]: null }, { [`campaigns.${key}`]: { $lte: cooldown } }] }] },
  ] }, { $set: { activeJob: job._id, lastAttemptAt: now, [`campaigns.${key}`]: now } }, { new: true });
  if (!state) return 'COOLDOWN_OR_INTERVAL';
  return await reservePromotionPushSlot(job, settings, now) ? null : 'DAILY_LIMIT';
}

export async function runPromotionDeliveries({ now: frozenTime, push = sendNotificationPush, limit = workerNumber('PROMOTION_DELIVERY_LIMIT', 500, 1, 2000) } = {}) {
  const batchSize = workerNumber('PROMOTION_DELIVERY_BATCH_SIZE', 20, 1, 50);
  let now = frozenTime || new Date();
  // A provider may have accepted a request before the process died. Preserve
  // that uncertainty instead of replaying it and risking duplicate promotions.
  await NotificationDelivery.updateMany({ automation: true, status: 'sending', leaseUntil: { $lte: now } }, { $set: { status: 'uncertain', errorCode: 'PROVIDER_RESULT_UNKNOWN' }, $unset: { lease: '', leaseUntil: '' } });
  await NotificationDelivery.updateMany({ automation: true, status: { $in: pending }, expiresAt: { $lte: now } }, { $set: { status: 'skipped', errorCode: 'MISSED_SLOT' }, $unset: { lease: '', leaseUntil: '' } });
  for (let processed = 0; processed < limit; processed += batchSize) {
    now = frozenTime || new Date();
    const settings = await promotionSettings();
    if (!settings.enabled) {
      await NotificationDelivery.updateMany({ automation: true, status: { $in: pending } }, { $set: { status: 'cancelled', errorCode: 'AUTOMATION_DISABLED' }, $unset: { lease: '', leaseUntil: '' } });
      return;
    }
    const window = promotionWindow(now, settings);
    if (now < window.start || now >= window.end) return;
    const available = { automation: true, status: { $in: pending }, dueAt: { $lte: now }, expiresAt: { $gt: now }, $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }] };
    const candidates = await NotificationDelivery.find(available).sort({ dueAt: 1, _id: 1 }).limit(Math.min(batchSize, limit - processed)).select('_id').lean();
    if (!candidates.length) return;
    const lease = randomUUID();
    await NotificationDelivery.updateMany({ ...available, _id: { $in: candidates.map(row => row._id) } }, { $set: { status: 'preparing', lease, leaseUntil: new Date(+now + 120000) } });
    const jobs = await NotificationDelivery.find({ automation: true, lease }).lean();
    const [context, events, campaigns, subscriptions, dispatches] = await Promise.all([
      promotionRecipients(jobs.map(job => job.recipient), { cooldowns: false }),
      NotificationEvent.find({ _id: { $in: jobs.map(job => job.eventKey) } }).lean(),
      PromotionCampaign.find({ _id: { $in: jobs.map(job => job.campaignId) } }).lean(),
      PushSubscription.find({ _id: { $in: jobs.map(job => job.subscription) }, audience: 'customer', active: true }).select('+endpoint +keys').lean(),
      PromotionDispatch.find({ _id: { $in: jobs.map(job => job.dispatchId) } }).lean(),
    ]);
    const byId = rows => new Map(rows.map(row => [String(row._id), row]));
    const eventMap = byId(events), campaignMap = byId(campaigns), subMap = byId(subscriptions), dispatchMap = byId(dispatches);
    await Promise.all(jobs.map(async job => {
      let providerStarted = false;
      const finish = (status, values = {}) => NotificationDelivery.updateOne({ _id: job._id, lease }, { $set: { status, ...values }, $unset: { lease: '', leaseUntil: '' } });
      try {
        const sendTime = frozenTime || new Date(), currentWindow = promotionWindow(sendTime, settings);
        const account = context.accounts.get(job.recipient), preference = context.preferences.get(job.recipient), purchase = context.purchases.get(job.recipient);
        const event = eventMap.get(job.eventKey), campaign = campaignMap.get(job.campaignId), subscription = subMap.get(String(job.subscription)), dispatch = dispatchMap.get(job.dispatchId);
        if (!event || !account || !promotionOptedIn(preference) || !campaignEligible(campaign, sendTime) || !dispatch || dispatch.slot >= settings.maxDaily || dispatch.day !== currentWindow.day || !matchesPromotionAudience(settings.audience, account, purchase, sendTime) || !matchesPromotionAudience(campaign.audience, account, purchase, sendTime)) { await finish('cancelled', { errorCode: 'NO_LONGER_ELIGIBLE' }); return; }
        if (!subscription || subscription.recipient !== job.recipient) { await finish('cancelled', { errorCode: 'DEVICE_DISABLED' }); return; }
        if (sendTime < currentWindow.start || sendTime >= currentWindow.end || sendTime >= job.expiresAt) { await finish('skipped', { errorCode: 'OUTSIDE_ALLOWED_HOURS' }); return; }
        const quiet = quietUntil(sendTime, preference);
        if (quiet) { await finish(quiet < job.expiresAt ? 'pending' : 'skipped', { dueAt: quiet, errorCode: 'QUIET_HOURS' }); return; }
        const rejected = await reserveAttempt(job, settings, sendTime);
        if (rejected) { await finish('skipped', { errorCode: rejected }); return; }
        const started = await NotificationDelivery.updateOne({ _id: job._id, lease, status: 'preparing', leaseUntil: { $gt: sendTime } }, { $set: { status: 'sending', providerStartedAt: sendTime, leaseUntil: new Date(+sendTime + 120000) }, $inc: { attempts: 1 } });
        if (!started.modifiedCount) return;
        providerStarted = true;
        const result = await push(job, event, subscription, sendTime);
        await NotificationDelivery.updateOne({ _id: job._id, lease }, { $push: { attemptHistory: { at: sendTime, result: result.status } } });
        await finish(result.status, { ...(result.acceptedAt ? { acceptedAt: result.acceptedAt } : {}), errorCode: result.code || '' });
      } catch (error) {
        const code = Number(error.statusCode || error.status), permanent = code >= 400 && code < 500 && ![408, 409, 429].includes(code);
        if ([404, 410].includes(code)) await PushSubscription.updateOne({ _id: job.subscription, recipient: job.recipient }, { $set: { active: false } });
        const status = !providerStarted ? 'retry' : !Number.isFinite(code) || code === 408 ? 'uncertain' : permanent || job.attempts + 1 >= 3 ? 'failed' : 'retry';
        const errorCode = !providerStarted ? 'PREPARATION_FAILED' : status === 'uncertain' ? 'PROVIDER_RESULT_UNKNOWN' : `HTTP_${code}`;
        await NotificationDelivery.updateOne({ _id: job._id, lease }, { $push: { attemptHistory: { at: now, result: status, code: errorCode } } });
        await finish(status, { errorCode, dueAt: new Date(+now + (job.attempts + 1) ** 2 * 60000) });
      }
    }));
  }
}

let running = false;
export async function promotionTick() {
  if (running || !notificationsEnabled() || !pushReady()) return;
  running = true;
  try {
    await schedulePromotions();
    await runPromotionDeliveries();
    await NotificationClock.updateOne({ _id: 'promotion-worker-heartbeat' }, { $set: { value: { at: new Date() } } }, { upsert: true });
  } catch (error) { console.error('Promotion worker tick failed', { code: error.code || error.name }); }
  finally { running = false; }
}
