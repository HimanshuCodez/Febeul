import orderModel from '../models/orderModel.js';
import userModel from '../models/userModel.js';
import { getOrderGiftWrap } from '../../shared/giftWrap.js';
import { isLuxeMembershipItem } from '../../shared/orderItems.js';

export const usedComplimentaryGiftWrap = order => {
    const wrap = getOrderGiftWrap(order);
    const recordedBenefit = order?.giftWrap?.isComplimentary;
    const legacyBenefit = recordedBenefit === undefined || order?.$isDefault?.('giftWrap.isComplimentary');
    return Boolean(wrap && wrap.price === 0 &&
        (recordedBenefit === true || (legacyBenefit && order.isLuxeMemberAtTimeOfOrder)) &&
        (order.payment || order.paymentMethod === 'COD') &&
        !order.items?.some(isLuxeMembershipItem));
};

export async function restoreCancelledGiftWrap(order) {
    if (!order?.isCancelled || !usedComplimentaryGiftWrap(order) || order.cancellation?.giftWrapRestoredAt) return false;
    try {
        // The credit and its receipt live in one atomic user update. Retrying
        // after an order-marker write fails cannot award a second free wrap.
        const result = await userModel.updateOne({
            _id: order.userId?._id || order.userId,
            restoredGiftWrapOrders: { $ne: order._id },
        }, {
            $inc: { giftWrapsLeft: 1 },
            $addToSet: { restoredGiftWrapOrders: order._id },
        });
        if (!result.modifiedCount && !await userModel.exists({ _id: order.userId?._id || order.userId, restoredGiftWrapOrders: order._id })) throw new Error('Customer account unavailable.');
        const now = new Date();
        await orderModel.updateOne({ _id: order._id, isCancelled: true, 'cancellation.giftWrapRestoredAt': null }, {
            $set: { 'cancellation.giftWrapRestoredAt': now, 'cancellation.giftWrapRestorePending': false, 'cancellation.giftWrapRestoreError': '' },
            $push: { 'refundDetails.returnTracking.history': { status: 'GIFT_WRAP_RESTORED', note: 'One complimentary Luxe gift wrap returned to the customer allowance.', by: 'system', date: now } },
        });
        return true;
    } catch {
        await orderModel.updateOne({ _id: order._id, 'cancellation.giftWrapRestoredAt': null }, {
            $set: { 'cancellation.giftWrapRestorePending': true, 'cancellation.giftWrapRestoreError': 'Gift-wrap allowance restoration will be retried.' },
        });
        return false;
    }
}

export async function restorePendingCancelledGiftWraps() {
    const pending = await orderModel.find({ isCancelled: true, 'cancellation.giftWrapRestorePending': true }).sort({ 'cancellation.requestedAt': 1 }).limit(10);
    for (const order of pending) await restoreCancelledGiftWrap(order);
}
