import { envAccounts } from '../utils/authTokens.js';
import userModel from '../models/userModel.js';
import orderModel from '../models/orderModel.js';
import productModel from '../models/productModel.js';
import reviewModel from '../models/reviewModel.js';
import couponModel from '../models/couponModel.js';
import { digest } from './outbox.js';
import { NOTIFICATION_CATALOG, NOTIFICATION_CATEGORIES } from '../../shared/notifications.js';
import { NotificationCampaign } from './models.js';
import { couponDiscountFor } from '../utils/checkoutSecurity.js';

export const adminIdentity = email => `env:${digest(email.toLowerCase())}`;
export const configuredZone = () => process.env.NOTIFICATION_TIMEZONE || 'Asia/Kolkata';
export function notificationPreferences(audience, saved) {
  const defaults = { marketingEmail: true, marketingPush: true, engagementEmail: true, engagementPush: true, sound: audience === 'admin', timezone: configuredZone(), quietStart: 21, quietEnd: 9 };
  const categories = Object.fromEntries(NOTIFICATION_CATEGORIES.map(category => [category, { email: true, push: true, ...saved?.categories?.[category] }]));
  return { ...defaults, ...Object.fromEntries(Object.keys(defaults).filter(key => saved?.[key] !== undefined).map(key => [key, saved[key]])), categories };
}
export function localTime(now = new Date(), timezone = configuredZone()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(part => [part.type, part.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}
export function quietUntil(now, preference = {}) {
  const zone = preference?.timezone || configuredZone(), start = preference?.quietStart ?? 21, end = preference?.quietEnd ?? 9;
  const quiet = hour => start === end ? false : start > end ? hour >= start || hour < end : hour >= start && hour < end;
  if (!quiet(localTime(now, zone).hour)) return null;
  // Advancing UTC time handles DST and zones with non-integer offsets safely.
  for (let minutes = 1; minutes <= 1440; minutes++) {
    const candidate = new Date(now.getTime() + minutes * 60000);
    if (!quiet(localTime(candidate, zone).hour)) return candidate;
  }
  return new Date(now.getTime() + 86400000);
}
export const permitted = (recipient, definition) => recipient.role === 'admin' || Boolean(definition.permission && recipient.permissions?.includes(definition.permission));
export async function recipientAccount(recipient, audience) {
  if (recipient.startsWith('env:')) {
    const account = envAccounts().find(a => adminIdentity(a.email) === recipient);
    return audience === 'admin' && account ? { ...account, permissions: (process.env.STAFF_PERMISSIONS || '').split(',').map(p => p.trim()) } : null;
  }
  const account = await userModel.findById(recipient).select('email name role permissions isBlocked cartData wishlistItems isLuxeMember createdAt').lean();
  if (!account || account.isBlocked || (audience === 'admin' && !['admin', 'staff'].includes(account.role))) return null;
  return account;
}
export async function recipientsFor(event) {
  const definition = NOTIFICATION_CATALOG[event.event];
  if (definition.audience === 'admin') {
    const users = await userModel.find({ role: { $in: ['admin', 'staff'] }, isBlocked: { $ne: true } }).select('email role permissions').lean();
    const accounts = users.map(user => ({ recipient: String(user._id), ...user }));
    for (const account of envAccounts()) if (!accounts.some(user => user.email === account.email)) accounts.push({ ...account, recipient: adminIdentity(account.email), permissions: (process.env.STAFF_PERMISSIONS || '').split(',').map(p => p.trim()) });
    return accounts.filter(account => permitted(account, definition));
  }
  if (event.event.startsWith('wishlist.')) return (await userModel.find({ 'wishlistItems.product': event.sourceId, isBlocked: { $ne: true } }).select('_id wishlistItems').lean())
    .filter(user => user.wishlistItems.some(item => String(item.product) === event.sourceId && item.sku === event.data.sku)).map(user => ({ recipient: String(user._id) }));
  return event.customerId ? [{ recipient: event.customerId }] : [];
}
export const optedIn = (definition, channel, preference) => !definition.marketing || Boolean(notificationPreferences(definition.audience, preference)[`${definition.category}${channel === 'email' ? 'Email' : 'Push'}`]);
export async function eventEligible(event, recipient, now = new Date()) {
  if (!event) return false;
  if (['admin.critical', 'admin.lost', 'admin.claim'].includes(event.event)) {
    const order = await orderModel.findById(event.sourceId).lean();
    const r = order?.refundDetails, rt = r?.returnTracking;
    if (!rt?.pickupDate || rt.receivedDate || ['completed', 'rejected'].includes(r.status) || ['CLAIM_APPROVED', 'CLAIM_REJECTED'].includes(rt.manualStatus)) return false;
    if (event.event === 'admin.claim') return ['pending', 'filed'].includes(rt.claimStatus);
    return now - new Date(rt.pickupDate) >= (event.event === 'admin.lost' ? 50 : 10) * 86400000;
  }
  if (event.event.startsWith('cart.')) {
    const user = await userModel.findById(recipient).select('cartData').lean();
    if (!user?.cartData?.length || digest(user.cartData) !== event.data.cartHash) return false;
    const products = await productModel.find({ _id: { $in: user.cartData.map(item => item.product) }, isActive: true }).select('variations').lean();
    const available = user.cartData.some(item => {
      const size = products.find(product => String(product._id) === String(item.product))?.variations?.find(variation => variation.color === item.color)?.sizes?.find(size => size.size === item.size);
      return size && size.stock >= item.quantity;
    });
    if (!available) return false;
    return !await orderModel.exists({ userId: recipient, date: { $gte: event.data.cartAt }, $or: [{ payment: true }, { paymentMethod: 'COD' }] });
  }
  if (event.event.startsWith('wishlist.')) {
    const [user, product] = await Promise.all([userModel.findById(recipient).select('wishlistItems').lean(), productModel.findById(event.sourceId).lean()]);
    const item = product?.variations?.find(v => v.sku === event.data.sku)?.sizes?.find(size => size.size === event.data.size);
    return Boolean(product?.isActive && user?.wishlistItems?.some(w => String(w.product) === event.sourceId && w.sku === event.data.sku) && item?.stock > 0 && (event.event !== 'wishlist.price' || item.price <= event.data.price));
  }
  if (event.event === 'review.request') {
    const order = await orderModel.findById(event.sourceId).lean();
    return Boolean(order && String(order.userId) === recipient && order.orderStatus === 'Delivered' && now - new Date(order.deliveredAt) <= 7 * 86400000 && !await reviewModel.exists({ userId: recipient, productId: { $in: order.items.map(item => item.productId) } }));
  }
  if (event.event === 'marketing.coupon') {
    const [coupon, user] = await Promise.all([couponModel.findById(event.sourceId).lean(), userModel.findById(recipient).select('email isLuxeMember luxeMembershipExpires cartData').lean()]);
    if (!coupon || !user || coupon.isLifetime || new Date(coupon.expiryDate) <= now || new Date(coupon.expiryDate).getTime() !== new Date(event.data.expiry).getTime()) return false;
    const products = await productModel.find({ _id: { $in: user.cartData.map(item => item.product) }, isActive: true }).select('variations').lean();
    const items = user.cartData.flatMap(item => {
      const variation = products.find(product => String(product._id) === String(item.product))?.variations?.find(variation => variation.color === item.color), size = variation?.sizes?.find(size => size.size === item.size);
      return size && size.stock >= item.quantity ? [{ sku: variation.sku, quantity: item.quantity, price: size.price }] : [];
    });
    try { return couponDiscountFor(coupon, items, user, coupon.offerType === 'cod' ? 'COD' : 'Razorpay') > 0; } catch { return false; }
  }
  if (event.data?.campaignId) {
    const user = await recipientAccount(recipient, 'customer');
    const campaign = await NotificationCampaign.findById(event.data.campaignId).select('+specificUsers').lean();
    return Boolean(user && campaign && campaign.status !== 'cancelled' && (campaign.segment === 'all' || (campaign.segment === 'luxe' ? user.isLuxeMember : campaign.segment === 'regular' ? !user.isLuxeMember : campaign.segment === 'new' ? now - new Date(user.createdAt) < 30 * 86400000 : campaign.specificUsers?.includes(recipient))));
  }
  return true;
}
