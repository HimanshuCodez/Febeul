import { randomUUID } from 'node:crypto';
import { NotificationDelivery, NotificationEvent, NotificationPreference, PushSubscription, NotificationBudget } from './models.js';
import { drainOutboxes, expandEvents, queueDelivery } from './events.js';
import { NOTIFICATION_CATALOG } from '../../shared/notifications.js';
import { optedIn, eventEligible, recipientAccount, permitted, localTime, quietUntil } from './policy.js';
import { sendNotificationEmail, sendNotificationPush } from './transport.js';
import { notificationsEnabled } from './outbox.js';
import { scheduleNotifications } from './schedule.js';
import { promotionTick, reservePromotionPushSlot } from './promotions.js';
import { promotionSettings } from './promotionPolicy.js';

export async function reserveMarketingSlot(job, now) {
  // A settings timezone change cannot reset the store-wide daily allowance.
  const day = localTime(now).day, id = `${job.recipient}:${day}`;
  await NotificationBudget.updateOne({ _id: id }, { $setOnInsert: { slots: [], expiresAt: new Date(now.getTime() + 3 * 86400000) } }, { upsert: true }).catch(error => { if (error.code !== 11000) throw error; });
  const record = await NotificationBudget.findOneAndUpdate({ _id: id, $or: [{ slots: job._id }, { 'slots.1': { $exists: false } }] }, { $addToSet: { slots: job._id } }, { new: true });
  return record ? day : null;
}
export async function runDeliveries({ now: frozenTime, email = sendNotificationEmail, push = sendNotificationPush, limit = 50 } = {}) {
  let marketingSettings;
  for (let count = 0; count < limit; count++) {
    const now = frozenTime || new Date();
    const lease = randomUUID();
    const job = await NotificationDelivery.findOneAndUpdate({ automation: { $ne: true }, status: { $in: ['pending', 'retry', 'sending'] }, dueAt: { $lte: now }, $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }] }, { $set: { status: 'sending', lease, leaseUntil: new Date(now.getTime() + 120000) } }, { new: true, sort: { dueAt: 1 } }).lean();
    if (!job) break;
    const finish = (status, fields = {}) => NotificationDelivery.updateOne({ _id: job._id, lease }, { $set: { status, ...fields }, $unset: { lease: '', leaseUntil: '' } });
    try {
      const definition = NOTIFICATION_CATALOG[job.event], event = await NotificationEvent.findById(job.eventKey).lean();
      const account = await recipientAccount(job.recipient, job.audience), preference = await NotificationPreference.findOne({ recipient: job.recipient, audience: job.audience }).lean();
      if (!definition || !account || (job.audience === 'admin' && !permitted(account, definition)) || !optedIn(definition, job.channel, preference) || preference?.categories?.[job.category]?.[job.channel] === false || !await eventEligible(event, job.recipient, now)) { await finish('cancelled', { errorCode: 'NO_LONGER_ELIGIBLE' }); continue; }
      const subscription = job.channel === 'push' ? await PushSubscription.findOne({ _id: job.subscription, recipient: job.recipient, audience: job.audience, active: true }).select('+endpoint +keys').lean() : null;
      if (job.channel === 'push' && !subscription) { await finish('cancelled', { errorCode: 'DEVICE_DISABLED' }); continue; }
      if (definition.marketing) {
        const quiet = job.channel === 'push' ? quietUntil(now, preference) : null;
        if (quiet) { await finish('pending', { dueAt: quiet }); continue; }
      }
      if (job.attempts >= 3) { await finish('failed', { errorCode: 'RETRY_EXHAUSTED' }); continue; }
      // Re-read opt-in and device binding at the last possible point before I/O.
      const current = await NotificationPreference.findOne({ recipient: job.recipient, audience: job.audience }).lean();
      const sendTime = frozenTime || new Date();
      if (!optedIn(definition, job.channel, current) || current?.categories?.[job.category]?.[job.channel] === false || !await eventEligible(event, job.recipient, sendTime) || (subscription && !await PushSubscription.exists({ _id: subscription._id, recipient: job.recipient, audience: job.audience, active: true, sessionHash: subscription.sessionHash }))) { await finish('cancelled', { errorCode: 'CONSENT_WITHDRAWN' }); continue; }
      if (definition.marketing) {
        const quiet = job.channel === 'push' ? quietUntil(sendTime, current) : null;
        if (quiet) { await finish('pending', { dueAt: quiet }); continue; }
        const day = await reserveMarketingSlot(job, sendTime);
        if (!day) { await finish('pending', { dueAt: new Date(sendTime.getTime() + 3600000) }); continue; }
        if (job.audience === 'customer' && job.category === 'marketing' && job.channel === 'push') {
          marketingSettings ||= await promotionSettings();
          if (!await reservePromotionPushSlot(job, marketingSettings, sendTime)) { await finish('pending', { dueAt: new Date(+sendTime + 3600000), errorCode: 'PROMOTION_DAILY_LIMIT' }); continue; }
        }
        await NotificationDelivery.updateOne({ _id: job._id, lease }, { $set: { budgetDay: day } });
      }
      await NotificationDelivery.updateOne({ _id: job._id, lease }, { $inc: { attempts: 1 } });
      const result = await (job.channel === 'email' ? email(job, event, account, sendTime) : push(job, event, subscription, sendTime));
      await NotificationDelivery.updateOne({ _id: job._id, lease }, { $push: { attemptHistory: { at: now, result: result.status } } });
      await finish(result.status, { ...(result.providerId ? { providerId: result.providerId } : {}), ...(result.acceptedAt ? { acceptedAt: result.acceptedAt } : {}), errorCode: result.code || '' });
    } catch (error) {
      const code = Number(error.statusCode || error.status || 503), permanent = code >= 400 && code < 500 && ![408, 409, 429].includes(code);
      if (job.channel === 'push' && [404, 410].includes(code)) await PushSubscription.updateOne({ _id: job.subscription }, { $set: { active: false } });
      const exhausted = job.attempts + 1 >= 3 || permanent;
      await NotificationDelivery.updateOne({ _id: job._id, lease }, { $push: { attemptHistory: { at: now, result: permanent ? 'permanent_failure' : 'transient_failure', code: `HTTP_${code}` } } });
      await finish(exhausted ? 'failed' : 'retry', { errorCode: `HTTP_${code}`, dueAt: new Date(now.getTime() + (job.attempts + 1) ** 2 * 60000) });
      const definition = NOTIFICATION_CATALOG[job.event];
      if (exhausted && job.channel === 'push' && !definition?.marketing && definition?.channels.includes('email')) {
        const event = await NotificationEvent.findById(job.eventKey).lean(), preference = await NotificationPreference.findOne({ recipient: job.recipient, audience: job.audience }).lean();
        if (event && preference?.categories?.[job.category]?.email !== false) await queueDelivery(event, job.recipient, 'email');
      }
    }
  }
}
let running = false;
async function operationalTick() {
  if (running || !notificationsEnabled()) return;
  running = true;
  try { await drainOutboxes(); await scheduleNotifications(); await expandEvents(); await runDeliveries(); }
  catch (error) { console.error('Notification worker tick failed', { code: error.code || error.name }); }
  finally { running = false; }
}
export async function notificationTick() {
  // Independent per-process guards keep a slow promotion provider from delaying
  // subsequent order/support ticks. Both queues use MongoDB leases across hosts.
  await Promise.all([operationalTick(), promotionTick()]);
}
export function startNotificationWorker() {
  if (!notificationsEnabled() || process.env.NOTIFICATION_WORKER_ENABLED === 'false') return;
  void notificationTick();
  const timer = setInterval(() => void notificationTick(), 30000); timer.unref(); return timer;
}
