import mongoose from 'mongoose';
import { NOTIFICATION_CATALOG, validNotificationLink } from '../../shared/notifications.js';
import { NotificationEvent, Notification, NotificationDelivery, PushSubscription, NotificationPreference } from './models.js';
import { digest } from './outbox.js';
import { recipientsFor, eventEligible, optedIn, recipientAccount, permitted } from './policy.js';

export const sourceModels = () => ['order', 'user', 'product', 'ticket', 'review'].map(name => mongoose.models[name]).filter(Boolean);
export async function recordEvent(event) {
  if (!NOTIFICATION_CATALOG[event.event]) throw new Error('Unknown notification event');
  await NotificationEvent.updateOne({ _id: event._id }, { $setOnInsert: event }, { upsert: true });
}
export async function drainOutboxes() {
  for (const model of sourceModels()) {
    const rows = await model.find({ 'notificationOutbox.0': { $exists: true } }).select({ _id: 1, notificationOutbox: 1 }).limit(100).lean();
    for (const row of rows) for (const event of row.notificationOutbox || []) {
      await recordEvent(event);
      await model.collection.updateOne({ _id: row._id }, { $pull: { notificationOutbox: { _id: event._id } } });
    }
  }
}
export function eventLink(event, audience) {
  if (event.event === 'marketing.automated' && audience === 'customer') return validNotificationLink(event.data?.destination, audience) ? event.data.destination : '/products';
  const definition = NOTIFICATION_CATALOG[event.event];
  let link = audience === 'admin' ? definition.permission || '/' : event.source === 'order' ? `/order-detail/${event.sourceId}`
    : event.event.startsWith('cart.') ? '/cart' : event.event.startsWith('wishlist.') ? '/wishlist' : ['marketing.sale', 'marketing.collection'].includes(event.event) ? '/products' : '/profile';
  if (audience === 'admin' && event.source === 'order' && ['/', '/orders', '/return-requests', '/refund-requests'].includes(link) && link !== '/') link += `?record=${event.sourceId}`;
  if (audience === 'admin' && event.source === 'ticket') link += `?record=${event.sourceId}`;
  if (!validNotificationLink(link, audience)) link = audience === 'admin' ? '/' : '/profile';
  return link;
}
export async function queueDelivery(event, recipient, channel, subscription) {
  const definition = NOTIFICATION_CATALOG[event.event];
  const id = digest([event._id, recipient, definition.audience, channel, String(subscription || '')]);
  await NotificationDelivery.updateOne({ _id: id }, { $setOnInsert: { eventKey: event._id, recipient, audience: definition.audience, event: event.event, category: definition.category, permission: definition.permission, channel, subscription, sourceId: event.sourceId, status: 'pending', dueAt: event.occurredAt || new Date(), campaignId: event.data?.campaignId } }, { upsert: true });
}
export async function expandEvents(now = new Date()) {
  for (const event of await NotificationEvent.find({ expandedAt: null }).sort({ occurredAt: 1 }).limit(100).lean()) {
    const definition = NOTIFICATION_CATALOG[event.event];
    if (!definition) continue;
    for (const { recipient } of await recipientsFor(event)) {
      const account = await recipientAccount(recipient, definition.audience);
      if (!account || (definition.audience === 'admin' && !permitted(account, definition)) || !await eventEligible(event, recipient, now)) continue;
      const preference = await NotificationPreference.findOne({ recipient, audience: definition.audience }).lean();
      if (definition.channels.includes('bell')) await Notification.updateOne({ recipient, audience: definition.audience, eventKey: event._id }, { $setOnInsert: { event: event.event, sourceId: event.sourceId, category: definition.category, priority: definition.priority, permission: definition.permission, title: definition.title, body: definition.body, link: eventLink(event, definition.audience) } }, { upsert: true });
      for (const channel of definition.channels.filter(value => value !== 'bell')) {
        if (!optedIn(definition, channel, preference) || preference?.categories?.[definition.category]?.[channel] === false) continue;
        if (channel === 'email') await queueDelivery(event, recipient, channel);
        else for (const subscription of await PushSubscription.find({ recipient, audience: definition.audience, active: true }).select('_id').lean()) await queueDelivery(event, recipient, channel, subscription._id);
      }
    }
    await NotificationEvent.updateOne({ _id: event._id, expandedAt: null }, { $set: { expandedAt: new Date() } });
  }
}
