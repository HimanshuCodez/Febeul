import userModel from '../models/userModel.js';
import orderModel from '../models/orderModel.js';
import productModel from '../models/productModel.js';
import couponModel from '../models/couponModel.js';
import { NotificationClock, NotificationCampaign, NotificationEvent } from './models.js';
import { recordEvent } from './events.js';
import { digest, businessEvents } from './outbox.js';
import { localTime } from './policy.js';

const scheduled = (event, source, sourceId, key, data = {}, customerId = '', now = new Date()) => recordEvent({ _id: digest([event, String(sourceId), key, customerId]), event, source, sourceId: String(sourceId), customerId, data, occurredAt: now });
export async function scheduleReturnAlerts(now = new Date()) {
  for await (const order of orderModel.find({ 'refundDetails.returnTracking.pickupDate': { $lte: new Date(now - 10 * 86400000) }, 'refundDetails.returnTracking.receivedDate': null, 'refundDetails.status': { $nin: ['completed', 'rejected'] } }).lean().cursor()) {
    const rt = order.refundDetails.returnTracking;
    if (['CLAIM_APPROVED', 'CLAIM_REJECTED'].includes(rt.manualStatus)) continue;
    await scheduled('admin.critical', 'order', order._id, 'day10', {}, '', now);
    if (now - new Date(rt.pickupDate) >= 50 * 86400000) await scheduled('admin.lost', 'order', order._id, 'day50', {}, '', now);
    if (['pending', 'filed'].includes(rt.claimStatus)) await scheduled('admin.claim', 'order', order._id, localTime(now).day, {}, '', now);
  }
}
export async function scheduleDigest(now = new Date()) {
  const time = localTime(now);
  if (time.hour !== 9) return;
  const from = new Date(now - 86400000), rows = await orderModel.find({ date: { $gte: from.getTime(), $lte: now.getTime() } }).select('payment paymentMethod orderTotal isCancelled refundDetails.requestedAt').lean();
  const placed = rows.filter(row => row.payment || row.paymentMethod === 'COD');
  const revenue = placed.filter(row => row.payment && !row.isCancelled).reduce((sum, row) => sum + row.orderTotal, 0);
  const returns = await orderModel.countDocuments({ 'refundDetails.requestedAt': { $gte: from, $lte: now }, 'refundDetails.requestType': { $in: ['return', 'refund'] } });
  await scheduled('admin.digest', 'summary', time.day, time.day, { summary: `Last 24 hours: ${placed.length} orders; confirmed prepaid revenue INR ${revenue.toFixed(2)}; ${returns} return/refund requests. COD collections are not included in confirmed revenue.` }, '', now);
}
async function observeProducts(now) {
  for await (const product of productModel.find({}).select('variations').lean().cursor()) {
    const id = `inventory:${product._id}`, before = await NotificationClock.findById(id).lean();
    const value = { variations: product.variations }, hash = digest(value);
    if (before && before.value.hash !== hash) {
      // Native inventory writes are reconciled here. Model writes already carry
      // atomic envelopes, so do not duplicate their alerts.
      const covered = await NotificationEvent.exists({ source: 'product', sourceId: String(product._id), occurredAt: { $gte: new Date(before.value.at) } });
      if (!covered) for (const event of businessEvents('product', before.value.snapshot, product)) await scheduled(event.event, 'product', product._id, `${before.value.hash}:${hash}:${before.value.at}:${event.discriminator}`, event.data, '', now);
    }
    await NotificationClock.updateOne({ _id: id }, { $set: { value: { hash, snapshot: value, at: now } } }, { upsert: true });
  }
}
async function scheduleEngagement(now) {
  for await (const user of userModel.find({ isBlocked: { $ne: true }, 'cartData.0': { $exists: true } }).select('cartData').lean().cursor()) {
    const id = `cart:${user._id}`, hash = digest(user.cartData);
    let clock = await NotificationClock.findById(id).lean();
    if (!clock || clock.value.hash !== hash) {
      await NotificationClock.updateOne({ _id: id }, { $set: { value: { hash, at: now } } }, { upsert: true });
      clock = { value: { hash, at: now } };
    }
    for (const [event, age] of [['cart.1h', 3600000], ['cart.24h', 86400000]]) if (now - new Date(clock.value.at) >= age) await scheduled(event, 'user', user._id, `${hash}:${new Date(clock.value.at).getTime()}`, { cartHash: hash, cartAt: new Date(clock.value.at).getTime() }, String(user._id), now);
  }
  for await (const order of orderModel.find({ orderStatus: 'Delivered', deliveredAt: { $lte: new Date(now - 5 * 86400000), $gte: new Date(now - 7 * 86400000) } }).select('userId').lean().cursor()) await scheduled('review.request', 'order', order._id, 'day5', {}, String(order.userId), now);
  for await (const coupon of couponModel.find({ isActive: true, isLifetime: false, expiryDate: { $gt: now, $lte: new Date(now.getTime() + 2 * 86400000) } }).lean().cursor()) {
    // Same scope and redemption rules as coupons; final eligibility rechecked by worker.
    const query = { isBlocked: { $ne: true }, ...(coupon.userType === 'luxe' ? { isLuxeMember: true } : {}) };
    if (coupon.specificUsers?.length) query.$or = [{ email: { $in: coupon.specificUsers } }, { _id: { $in: coupon.specificUsers.filter(value => /^[a-f\d]{24}$/i.test(value)) } }];
    for await (const user of userModel.find(query).select('_id').lean().cursor()) await scheduled('marketing.coupon', 'coupon', coupon._id, new Date(coupon.expiryDate).toISOString(), { expiry: coupon.expiryDate }, String(user._id), now);
  }
}
export async function expandCampaigns(now = new Date()) {
  for (const campaign of await NotificationCampaign.find({ status: 'queued' }).select('+specificUsers').limit(5).lean()) {
    const query = { isBlocked: { $ne: true }, ...(campaign.processedAfter ? { _id: { $gt: campaign.processedAfter } } : {}), ...(campaign.segment === 'luxe' ? { isLuxeMember: true } : campaign.segment === 'regular' ? { isLuxeMember: false } : {}) };
    if (campaign.segment === 'specific') query._id = { ...(query._id || {}), $in: campaign.specificUsers || [] };
    if (campaign.segment === 'new') query.createdAt = { $gte: new Date(now - 30 * 86400000) };
    const users = await userModel.find(query).select('_id').sort({ _id: 1 }).limit(100).lean();
    for (const user of users) await scheduled(`marketing.${campaign.kind}`, 'campaign', campaign._id, 'launch', { campaignId: String(campaign._id), segment: campaign.segment }, String(user._id), now);
    await NotificationCampaign.updateOne({ _id: campaign._id, processedAfter: campaign.processedAfter }, { $set: { processedAfter: users.length ? String(users.at(-1)._id) : campaign.processedAfter, ...(users.length < 100 ? { status: 'completed', completedAt: now } : {}) } });
  }
}
export async function scheduleNotifications(now = new Date()) {
  // Shared lease permits multiple web and dedicated worker processes safely.
  const id = 'notification-scheduler';
  await NotificationClock.updateOne({ _id: id }, { $setOnInsert: { leaseUntil: new Date(0) } }, { upsert: true }).catch(error => { if (error.code !== 11000) throw error; });
  const lock = await NotificationClock.findOneAndUpdate({ _id: id, leaseUntil: { $lte: now } }, { $set: { leaseUntil: new Date(now.getTime() + 300000) } }, { new: true });
  if (!lock) return;
  const day = localTime(now).day, daily = await NotificationClock.findById('notification-return-check-day').lean();
  if (daily?.value?.day !== day) {
    await scheduleReturnAlerts(now);
    await NotificationClock.updateOne({ _id: 'notification-return-check-day' }, { $set: { value: { day } } }, { upsert: true });
  }
  await scheduleDigest(now); await observeProducts(now); await scheduleEngagement(now); await expandCampaigns(now);
}
