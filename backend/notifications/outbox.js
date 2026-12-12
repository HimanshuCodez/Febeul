import { createHash, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
export const notificationsEnabled = () => process.env.NOTIFICATIONS_ENABLED === 'true';
export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const plain = value => JSON.parse(JSON.stringify(value));
const identity = value => String(value?._id || value || '');
const changed = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
const assignPath = (target, path, value) => {
  const keys = path.split('.'), last = keys.pop();
  for (const key of keys) target = target[key] ||= {};
  target[last] = value;
};
export function businessEvents(kind, before, after) {
  const events = [], add = (event, data = {}, discriminator = '') => events.push({ event, data, discriminator });
  if (!after) return events;
  if (kind === 'order') {
    const r = after.refundDetails || {}, old = before?.refundDetails || {}, rt = r.returnTracking || {}, ort = old.returnTracking || {};
    if (!before) add('order.placed', { prepaidPending: after.paymentMethod !== 'COD' && !after.payment });
    if ((!before || !before.payment) && after.payment && after.paymentMethod !== 'COD') add('payment.succeeded');
    if ((!before || (before.paymentMethod !== 'COD' && !before.payment)) && (after.payment || after.paymentMethod === 'COD')) add('admin.order');
    if (after.orderStatus === 'Failed' && before?.orderStatus !== 'Failed' && !after.payment && after.shiprocketStatus === 'NEW') { add('payment.failed'); add('admin.payment'); }
    if (after.orderStatus === 'Cancelled' && before?.orderStatus !== 'Cancelled') { add('order.cancelled'); if (after.cancellation?.requestedBy === 'customer') add('admin.cancelled'); }
    const sr = after.shiprocketStatus, prev = before?.shiprocketStatus;
    if (sr !== prev) {
      if (['AWB_ASSIGNED', 'PICKUP SCHEDULED'].includes(sr) && !['AWB_ASSIGNED', 'PICKUP SCHEDULED', 'PICKED UP', 'SHIPPED', 'IN_TRANSIT', 'DELIVERED'].includes(prev)) add('shipping.packed');
      if (['PICKED UP', 'SHIPPED'].includes(sr) && !['PICKED UP', 'SHIPPED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(prev)) add('shipping.dispatched');
      if (sr === 'IN_TRANSIT') add('shipping.transit');
      if (sr === 'OUT_FOR_DELIVERY') add('shipping.out');
      if (sr === 'UNDELIVERED') add('shipping.failed');
      if (sr === 'DELIVERED') add('shipping.delivered');
      if (['RTO', 'RTO_INITIATED'].includes(sr) && !['RTO', 'RTO_INITIATED'].includes(prev)) { add('shipping.rto'); add('admin.rto'); }
    }
    if (r.requestedAt && !old.requestedAt && ['return', 'refund'].includes(r.requestType)) { add('return.requested'); add('admin.return'); }
    if (rt.approvedAt && !ort.approvedAt) add('return.approved');
    if (r.status === 'rejected' && old.status !== 'rejected') add('return.rejected');
    if (r.pickup?.status === 'scheduled' && old.pickup?.status !== 'scheduled') add('return.scheduled');
    if (rt.pickupDate && !ort.pickupDate) add('return.picked');
    if (rt.receivedDate && !ort.receivedDate) { add('return.received'); add('admin.received'); if (rt.lateDeliveredAt || ['LOST_RETURN', 'COURIER_CLAIM_PENDING'].includes(ort.manualStatus)) add('admin.recovered'); }
    if (rt.qcDate && changed(rt.qcDate, ort.qcDate)) add('return.qc', {}, String(rt.qcDate));
    if (['initiated', 'processing'].includes(r.status) && !['initiated', 'processing', 'completed'].includes(old.status)) add('refund.initiated');
    if (r.status === 'completed' && old.status !== 'completed' && r.amount > 0) add('refund.completed');
    if (r.status === 'failed' && old.status !== 'failed') add('admin.refund', {}, String(r.attempts || r.payout?.sequence || 0));
  }
  if (kind === 'user') {
    const registered = u => u && (u.password || u.googleId) && !u.registrationNonce;
    if (registered(after) && !registered(before)) add('account.signup');
    if (registered(before) && changed([before.name, before.mobile], [after.name, after.mobile])) add('account.profile');
    if (before && changed(before.addresses || [], after.addresses || [])) add('account.address');
  }
  if (kind === 'ticket') {
    if (!before) {
      if (!after.messages?.length || after.messages.some(message => message.sender === 'user')) add('admin.message', {}, 'created');
    } else for (const m of (after.messages || []).filter(m => m.sender === 'user' && !(before.messages || []).some(old => identity(old) === identity(m)))) add('admin.message', {}, identity(m));
  }
  if (kind === 'review' && !before) add(after.rating <= 2 ? 'admin.review.low' : 'admin.review');
  if (kind === 'product') for (const v of after.variations || []) for (const size of v.sizes || []) {
    const prev = before?.variations?.find(old => old.sku === v.sku)?.sizes?.find(old => old.size === size.size);
    const part = `${v.sku}:${size.size}`;
    if (size.stock <= 0 && (!prev || prev.stock > 0)) add('admin.stock.out', {}, part);
    else if (size.stock > 0 && size.stock <= 10 && (!prev || prev.stock > 10)) add('admin.stock.low', {}, part);
    if (prev && prev.stock <= 0 && size.stock > 0) add('wishlist.stock', { sku: v.sku, size: size.size }, part);
    if (prev && size.price < prev.price) add('wishlist.price', { sku: v.sku, size: size.size, price: size.price }, part);
  }
  return events;
}

// Only event identity and safe eligibility data enter the embedded outbox.
// Business state and its event envelopes are committed by the SAME document write.
export function outboxPlugin(schema, { kind }) {
  schema.add({ notificationOutbox: { type: [mongoose.Schema.Types.Mixed], default: undefined, select: false }, notificationRevision: { type: String, select: false } });
  schema.index({ 'notificationOutbox.0': 1 });
  for (const option of ['toJSON', 'toObject']) {
    const previous = schema.get(option) || {}, transform = previous.transform;
    schema.set(option, { ...previous, transform(doc, result, options) { delete result.notificationOutbox; delete result.notificationRevision; return transform ? transform(doc, result, options) : result; } });
  }
  const envelopes = (before, after) => {
    const revision = randomUUID();
    return businessEvents(kind, before, after).map(({ event, data, discriminator }) => ({
      _id: digest([kind, String(after._id), event, ['account.profile', 'account.address', 'admin.stock.low', 'admin.stock.out', 'wishlist.stock', 'wishlist.price'].includes(event) ? before?.notificationRevision || 'initial' : '', discriminator,
        kind === 'order' && /^(return\.|refund\.|admin\.(return|received|refund|recovered)$)/.test(event) ? String(after.refundDetails?.requestedAt || 'first') : '']),
      event, source: kind, sourceId: String(after._id), customerId: kind === 'user' ? String(after._id) : identity(after.userId || after.user), revision,
      data, occurredAt: new Date(),
    }));
  };
  schema.pre('save', async function () {
    if (!notificationsEnabled()) return;
    const before = this.isNew ? null : await this.constructor.findById(this._id).select('+notificationRevision').lean();
    const after = before ? plain(before) : plain(this.toObject());
    if (before) for (const path of this.directModifiedPaths()) {
      const value = this.get(path);
      assignPath(after, path, value === undefined ? undefined : plain(value));
    }
    const events = envelopes(before, after);
    if (events.length) {
      this.notificationRevision = events[0].revision;
      if (!this.notificationOutbox) this.$__setValue('notificationOutbox', schema.path('notificationOutbox').cast([], this));
      this.notificationOutbox.push(...events);
    }
  });
  for (const operation of ['findOneAndUpdate', 'updateOne']) schema.pre(operation, async function () {
    if (!notificationsEnabled()) return;
    const update = this.getUpdate();
    if (!update || Array.isArray(update)) return;
    const before = await this.model.findOne(this.getFilter()).select('+notificationRevision').lean();
    if (!before) return;
    const after = plain(before);
    const assign = (path, value) => {
      if (path.includes('$')) return;
      const keys = path.split('.'), last = keys.pop(); let target = after;
      for (const key of keys) target = target[key] ||= {};
      target[last] = value;
    };
    for (const [key, value] of Object.entries(update.$set || {})) assign(key, value);
    for (const key of Object.keys(update.$unset || {})) assign(key, undefined);
    for (const [key, value] of Object.entries(update)) if (!key.startsWith('$')) assign(key, value);
    const events = envelopes(before, after);
    if (events.length) { update.$push ||= {}; update.$push.notificationOutbox = { $each: events }; update.$set ||= {}; update.$set.notificationRevision = events[0].revision; this.setUpdate(update); }
  });
}
