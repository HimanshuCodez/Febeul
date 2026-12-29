import { AnalyticsEvent, AnalyticsPayment } from './models.js';
import orderModel from '../models/orderModel.js';
import userModel from '../models/userModel.js';
import productModel from '../models/productModel.js';
import { analyticsConfig } from './config.js';
import { FUNNEL_STAGES } from './validation.js';
import { AI_REFERRALS } from '../../shared/aiReferrals.js';

const run = (model, pipeline) => model.aggregate(pipeline).option({ maxTimeMS: 10000, allowDiskUse: true });
const retained = () => ({ expiresAt: { $gt: new Date() } });
const eventMatch = (range) => ({ ...retained(), timestamp: { $gte: range.start, $lt: range.end } });
const first = (rows, fallback = {}) => rows[0] || fallback;
const eventGroup = { $group: { _id: '$sessionId', visitorId: { $first: '$visitorId' }, names: { $addToSet: '$name' }, firstAt: { $min: '$timestamp' }, lastAt: { $max: '$timestamp' }, events: { $sum: 1 } } };
const has = name => ({ $in: [name, '$names'] });
const countIf = expression => ({ $sum: { $cond: [expression, 1, 0] } });

export function aiReferralReport(range) {
  return run(AnalyticsEvent, [
    { $match: eventMatch(range) }, { $sort: { timestamp: 1, _id: 1 } },
    { $group: { _id: '$sessionId', referral: { $first: '$referral' }, source: { $first: '$utm_source' }, names: { $addToSet: '$name' } } },
    { $set: { platform: { $switch: { branches: AI_REFERRALS.map(platform => ({ case: { $or: [{ $in: [{ $ifNull: ['$referral', ''] }, platform.hosts] }, { $in: [{ $ifNull: ['$source', ''] }, platform.sources] }] }, then: platform.name })), default: '' } } } },
    { $match: { platform: { $ne: '' } } },
    { $group: { _id: '$platform', sessions: { $sum: 1 }, purchasingSessions: countIf(has('purchase')) } },
    { $sort: { sessions: -1, _id: 1 } },
  ]);
}

export async function summaryReport(range) {
  const match = eventMatch(range);
  const config = analyticsConfig();
  const cutoff = new Date(Date.now() - config.abandonmentMinutes * 60000);
  const [aiReferrals, visitors, sessions, activity, products, searches, sources, operational, payments, trackedPayments, abandonment] = await Promise.all([
    aiReferralReport(range),
    run(AnalyticsEvent, [
      { $match: match }, { $group: { _id: '$visitorId' } },
      { $lookup: { from: AnalyticsEvent.collection.name, let: { visitor: '$_id' }, pipeline: [{ $match: { ...retained(), timestamp: { $lt: range.start }, $expr: { $eq: ['$visitorId', '$$visitor'] } } }, { $limit: 1 }, { $project: { _id: 1 } }], as: 'earlier' } },
      { $group: { _id: null, total: { $sum: 1 }, new: countIf({ $eq: [{ $size: '$earlier' }, 0] }), returning: countIf({ $gt: [{ $size: '$earlier' }, 0] }) } },
    ]),
    run(AnalyticsEvent, [{ $match: match }, eventGroup, { $group: {
      _id: null, total: { $sum: 1 }, purchasing: countIf(has('purchase')),
      product: countIf(has('product_view')),
      cart: countIf({ $and: [has('product_view'), has('add_to_cart')] }),
      checkout: countIf({ $and: [has('product_view'), has('add_to_cart'), has('checkout_started')] }),
      purchase: countIf({ $and: [has('product_view'), has('add_to_cart'), has('checkout_started'), has('purchase')] }),
    } }]),
    run(AnalyticsEvent, [{ $match: match }, { $group: { _id: '$name', events: { $sum: 1 }, quantity: { $sum: '$quantity' } } }]),
    run(AnalyticsEvent, [{ $match: { ...match, productId: { $exists: true } } }, { $group: { _id: '$productId', views: countIf({ $eq: ['$name', 'product_view'] }), adds: countIf({ $eq: ['$name', 'add_to_cart'] }), removes: countIf({ $eq: ['$name', 'remove_from_cart'] }) } }, { $sort: { views: -1, adds: -1, _id: 1 } }, { $limit: 20 }, { $lookup: { from: 'products', localField: '_id', foreignField: '_id', pipeline: [{ $project: { name: 1 } }], as: 'product' } }, { $set: { name: { $ifNull: [{ $arrayElemAt: ['$product.name', 0] }, 'Unavailable product'] } } }, { $unset: 'product' }]),
    run(AnalyticsEvent, [{ $match: { ...match, name: 'search' } }, { $group: { _id: '$searchTerm', count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }, { $limit: 20 }]),
    run(AnalyticsEvent, [{ $match: match }, { $sort: { timestamp: 1, _id: 1 } }, { $group: { _id: '$sessionId', referral: { $first: '$referral' }, source: { $first: '$utm_source' }, medium: { $first: '$utm_medium' }, campaign: { $first: '$utm_campaign' } } }, { $group: { _id: { referral: { $ifNull: ['$referral', 'Direct / unavailable'] }, source: { $ifNull: ['$source', ''] }, medium: { $ifNull: ['$medium', ''] }, campaign: { $ifNull: ['$campaign', ''] } }, sessions: { $sum: 1 } } }, { $sort: { sessions: -1 } }, { $limit: 30 }]),
    run(orderModel, [{ $match: { date: { $gte: +range.start, $lt: +range.end }, $or: [{ paymentMethod: 'COD' }, { payment: true }] } }, { $lookup: { from: AnalyticsPayment.collection.name, localField: '_id', foreignField: 'orderId', as: 'verified' } }, { $set: { currency: { $ifNull: [{ $arrayElemAt: ['$verified.currency', 0] }, { $cond: [{ $eq: ['$paymentMethod', 'COD'] }, 'INR', 'UNKNOWN'] }] } } }, { $group: { _id: '$currency', orders: { $sum: 1 }, orderValue: { $sum: '$orderTotal' }, codOrders: countIf({ $eq: ['$paymentMethod', 'COD'] }), cancelledOrders: countIf({ $in: ['$orderStatus', ['Cancelled', 'Failed']] }) } }, { $sort: { _id: 1 } }]),
    revenueReport(AnalyticsPayment, { timestamp: { $gte: range.start, $lt: range.end } }),
    revenueReport(AnalyticsEvent, { ...match, name: 'purchase' }),
    run(AnalyticsEvent, [{ $match: { ...match, name: 'checkout_started' } }, { $group: { _id: '$sessionId', checkoutAt: { $max: '$timestamp' } } }, { $lookup: { from: AnalyticsEvent.collection.name, let: { session: '$_id' }, pipeline: [{ $match: { ...retained(), $expr: { $eq: ['$sessionId', '$$session'] } } }, { $group: { _id: null, lastActivity: { $max: '$timestamp' }, purchaseAt: { $max: { $cond: [{ $eq: ['$name', 'purchase'] }, '$timestamp', null] } } } }], as: 'activity' } }, { $unwind: '$activity' }, { $group: { _id: null, checkouts: { $sum: 1 }, abandoned: countIf({ $and: [{ $lte: ['$activity.lastActivity', cutoff] }, { $lt: ['$activity.purchaseAt', '$checkoutAt'] }] }), purchased: countIf({ $gte: ['$activity.purchaseAt', '$checkoutAt'] }) } }]),
  ]);
  const sessionStats = first(sessions, { total: 0, purchasing: 0, product: 0, cart: 0, checkout: 0, purchase: 0 });
  return { config, from: range.from, to: range.to, visitors: first(visitors, { total: 0, new: 0, returning: 0 }), sessions: sessionStats, conversionRate: sessionStats.total ? sessionStats.purchasing / sessionStats.total * 100 : 0, activity, products, searches, sources, aiReferrals, operational, payments, trackedPayments, abandonment: first(abandonment, { checkouts: 0, abandoned: 0, purchased: 0 }) };
}

function revenueReport(model, match) {
  return run(model, [
    { $match: match },
    { $lookup: { from: orderModel.collection.name, localField: 'orderId', foreignField: '_id', pipeline: [{ $project: { 'refundDetails.status': 1, 'refundDetails.amount': 1 } }], as: 'order' } },
    { $set: { refund: { $arrayElemAt: ['$order.refundDetails', 0] } } },
    { $set: { completedRefund: { $cond: [{ $eq: ['$refund.status', 'completed'] }, { $min: ['$amount', { $max: [0, { $ifNull: ['$refund.amount', 0] }] }] }, 0] }, pendingRefund: { $cond: [{ $in: ['$refund.status', ['pending', 'initiated', 'processing']] }, { $min: ['$amount', { $max: [0, { $ifNull: ['$refund.amount', 0] }] }] }, 0] } } },
    { $group: { _id: '$currency', orders: { $sum: 1 }, gross: { $sum: '$amount' }, refunds: { $sum: '$completedRefund' }, pendingRefunds: { $sum: '$pendingRefund' }, net: { $sum: { $subtract: ['$amount', '$completedRefund'] } } } },
    { $sort: { _id: 1 } },
  ]);
}

function journeySelection(range, filters) {
  const required = filters.stage ? FUNNEL_STAGES[filters.stage] : filters.event ? [filters.event] : [];
  const selectedEvent = required.at(-1);
  const match = { ...eventMatch(range), ...(filters.sessionId ? { sessionId: filters.sessionId } : {}) };
  return { required, selectedEvent, match };
}

function journeyEventDetails() {
  return [
    { $lookup: { from: productModel.collection.name, localField: 'productId', foreignField: '_id', pipeline: [{ $project: { name: 1 } }], as: 'product' } },
    { $lookup: { from: orderModel.collection.name, let: { order: '$orderId', event: '$name' }, pipeline: [
      { $match: { $expr: { $and: [{ $eq: ['$$event', 'purchase'] }, { $eq: ['$_id', '$$order'] }] } } },
      { $project: { _id: 0, items: { $map: { input: { $slice: [{ $ifNull: ['$items', []] }, 100] }, as: 'item', in: { productId: '$$item.productId', name: '$$item.name', quantity: '$$item.quantity' } } } } },
    ], as: 'order' } },
    { $project: {
      _id: 0, eventId: 1, sessionId: 1, visitorId: 1, name: 1, timestamp: 1, path: 1, productId: 1, quantity: 1, searchTerm: 1, currency: 1, amount: 1, userId: 1, orderId: 1,
      productName: { $cond: [{ $ifNull: ['$productId', false] }, { $ifNull: [{ $arrayElemAt: ['$product.name', 0] }, 'Unavailable product'] }, '$$REMOVE'] },
      items: { $ifNull: [{ $arrayElemAt: ['$order.items', 0] }, []] },
    } },
  ];
}

export async function journeyReport(range, page = 1, filters = {}) {
  // Filter sessions before pagination; guest events keep their own anonymous identity.
  const { required, selectedEvent, match } = journeySelection(range, filters);
  const relevant = selectedEvent ? { $eq: ['$name', selectedEvent] } : true;
  const timeline = [
    { $match: { ...match, ...(selectedEvent ? { name: selectedEvent } : {}), $expr: { $eq: ['$sessionId', '$$session'] } } },
    { $sort: { timestamp: 1, _id: 1 } }, { $limit: 100 },
    ...journeyEventDetails(),
  ];
  const rows = await run(AnalyticsEvent, [
    { $match: match },
    { $group: { ...eventGroup.$group,
      matchingEvents: countIf(relevant),
      anonymousEvents: countIf({ $and: [relevant, { $eq: [{ $ifNull: ['$userId', null] }, null] }] }),
      accountIds: { $addToSet: { $cond: [relevant, { $ifNull: ['$userId', null] }, null] } },
    } },
    ...(required.length ? [{ $match: { names: { $all: required } } }] : []),
    { $sort: { lastAt: -1, _id: 1 } },
    { $facet: { total: [{ $count: 'count' }], rows: [
      { $skip: (page - 1) * 10 }, { $limit: 10 },
      { $set: { accountIds: { $setDifference: ['$accountIds', [null]] } } },
      { $lookup: { from: userModel.collection.name, localField: 'accountIds', foreignField: '_id', pipeline: [{ $project: { _id: 1, name: 1, email: 1 } }], as: 'accounts' } },
      { $lookup: { from: AnalyticsEvent.collection.name, let: { session: '$_id' }, pipeline: timeline, as: 'timeline' } },
    ] } },
  ]);
  const journeys = (rows[0]?.rows || []).map(({ accountIds, accounts, ...row }) => ({
    ...row,
    accounts: accountIds.map(id => accounts.find(account => String(account._id) === String(id)) || { _id: id, name: 'Unavailable account' }),
  }));
  return { page, pageSize: 10, total: rows[0]?.total[0]?.count || 0, rows: journeys };
}

// Stream individual matching events without the dashboard's page or timeline limits.
export function journeyExportRows(range, filters = {}) {
  const { required, selectedEvent, match } = journeySelection(range, filters);
  const earlierStages = required.slice(0, -1);
  return AnalyticsEvent.aggregate([
    { $match: { ...match, ...(selectedEvent ? { name: selectedEvent } : {}) } },
    { $sort: { timestamp: 1, _id: 1 } },
    ...(earlierStages.length ? [
      { $lookup: { from: AnalyticsEvent.collection.name, let: { session: '$sessionId' }, pipeline: [
        { $match: { ...match, name: { $in: earlierStages }, $expr: { $eq: ['$sessionId', '$$session'] } } },
        { $group: { _id: '$name' } },
      ], as: 'earlierStages' } },
      { $match: { 'earlierStages._id': { $all: earlierStages } } },
    ] : []),
    ...journeyEventDetails(),
    { $lookup: { from: userModel.collection.name, localField: 'userId', foreignField: '_id', pipeline: [{ $project: { _id: 0, name: 1, email: 1 } }], as: 'account' } },
    { $set: { account: { $arrayElemAt: ['$account', 0] } } },
  ]).option({ maxTimeMS: 30000, allowDiskUse: true }).cursor({ batchSize: 500 });
}
