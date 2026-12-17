import axios from 'axios';
import { processPrepaidRefund, processStripeRefund } from '../utils/paymentRefunds.js';
import orderModel from "../models/orderModel.js";
import userModel from "../models/userModel.js";
import Razorpay from "razorpay";
import { mediaStorage, sendMediaError } from '../services/mediaStorage.js';
import { cancelShiprocketOrder } from "../utils/shiprocket.js";
import { sendTemplateEmail } from "../utils/sendTemplateEmail.js";
import { sendRefundCompletedEmail } from '../utils/orderNotifications.js';
import { appendReturnHistory, INTERNAL_STATUS } from "../utils/returnStatus.js";
import { getReturnRefundBlockReason, hasReturnPickupBeenScheduled, RETURN_CANCELLATION_NOTICE } from '../../shared/returnWorkflow.js';

const razorpayInstance = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
});

const BUYER_FAULT_CONVENIENCE_FEE = 150;
const MAX_RETURNS_BEFORE_BLOCK = 5;

// --- 1. Refund Calculation Function ---
const calculateRefundAmount = async (order, returnReason, currentShiprocketStatus) => {
    let refund = 0;
    const productAmount = order.productAmount;
    const shippingCharge = order.shippingCharge;
    const codCharge = order.codCharge;

    const cmsModel = (await import('../models/cmsModel.js')).default;
    const siteSettingsDoc = await cmsModel.findOne({ name: 'siteSettings' });
    const siteSettings = siteSettingsDoc?.content || {
        membershipPrice: 129,
        shippingThreshold: 499,
        defaultShippingCharge: 50,
        codCharge: 50
    };

    switch (currentShiprocketStatus) {
        case 'NEW':
        case 'PICKUP SCHEDULED':
            refund = productAmount;
            if (productAmount < (siteSettings.shippingThreshold || 499) && order.paymentMethod !== 'COD') {
                refund -= shippingCharge;
            }
            if (order.paymentMethod === 'COD') {
                refund -= codCharge;
            }
            break;

        case 'SHIPPED':
        case 'IN_TRANSIT':
            refund = productAmount;
            if (order.paymentMethod === 'COD') {
                refund += codCharge;
            }
            break;

        case 'DELIVERED':
        case 'RTO':
            if (!returnReason) {
                refund = productAmount;
            } else if (returnReason === 'buyer_fault') {
                refund = productAmount - BUYER_FAULT_CONVENIENCE_FEE;
            } else if (returnReason === 'seller_fault' || returnReason === 'courier_fault') {
                refund = productAmount + shippingCharge + codCharge;
            }
            break;

        default:
            refund = 0;
            break;
    }

    return Math.max(0, refund);
};


// --- 4. COD Refund Handler ---
const processCodRefund = async (orderId, refundAmount, customerPayoutDetails) => {
    try {
        if (refundAmount <= 0) {
            return { success: true, message: "No amount to refund for COD order.", refundId: null };
        }
        const simulatedPayoutId = `MANUAL_PAYOUT_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        return { success: true, message: "COD refund marked for manual processing/payout.", refundId: simulatedPayoutId };
    } catch (error) {
        throw new Error(`Failed to process COD refund: ${error.message}`);
    }
};


// --- 5. Admin Approve Refund Handler ---
const approveRefund = async (req, res) => {
    const { orderId, returnReason, manualRefundAmount, adminRefundComment, isPartialRefund } = req.body;

    try {
        const order = await orderModel.findById(orderId).populate('userId');
        if (!order) {
            return res.json({ success: false, message: "Order not found." });
        }

        if (order.refundDetails.status === 'completed') {
            return res.json({ success: false, message: "Refund has already been completed." });
        }
        if (order.isCancelled || order.orderStatus === 'Cancelled' || order.refundDetails.requestType === 'cancellation') return res.status(409).json({ success: false, message: 'Use the cancellation refund retry action. Cancellation refunds must match the full paid amount.' });

        if (order.refundDetails.requestType === 'return') {
            const blockReason = getReturnRefundBlockReason(order);
            if (blockReason) return res.status(409).json({ success: false, message: blockReason });
            if (order.paymentMethod === 'COD') return res.status(409).json({ success: false, message: 'Use the COD payout action in the return settlement section.' });
        }

        const reason = returnReason || order.refundDetails.reason;
        const calculationReason = ['buyer_fault', 'seller_fault', 'courier_fault'].includes(reason) ? reason : undefined;
        const refundAmount = manualRefundAmount !== undefined ? Number(manualRefundAmount)
            : order.refundRequestAmount ?? await calculateRefundAmount(order, calculationReason, order.shiprocketStatus || 'UNKNOWN');

        if (!Number.isFinite(refundAmount) || refundAmount < 0 || refundAmount > order.orderTotal) return res.status(400).json({ success: false, message: 'Invalid refund amount.' });
        let refundResult = { success: false };

        if (order.paymentMethod === 'Razorpay') {
            const paymentId = order.razorpayPaymentId || order.paymentDetails?.razorpay_payment_id;
            if (!paymentId) return res.json({ success: false, message: "Razorpay Payment ID not found." });
            refundResult = await processPrepaidRefund(orderId, paymentId, refundAmount);
        } else if (order.paymentMethod === 'Stripe' && order.refundDetails.requestType === 'return') {
            refundResult = await processStripeRefund(orderId, refundAmount);
        } else if (order.paymentMethod === 'COD') {
            refundResult = await processCodRefund(orderId, refundAmount, order.refundDetails.customerPayoutDetails);
        } else {
            refundResult = { success: false, message: "Manual refund required for this payment method." };
        }

        if (refundResult.success) {
            const completed = !refundResult.status || refundResult.status === 'completed';
            order.orderStatus = completed ? 'Refunded' : 'Refund Initiated';
            order.refundDetails.status = completed ? 'completed' : 'processing';
            order.refundDetails.amount = refundAmount;
            order.refundDetails.id = refundResult.refundId;
            if (refundResult.gatewayStatus) order.refundDetails.gatewayStatus = refundResult.gatewayStatus;
            if (completed) order.refundDetails.processedAt = new Date();
            if (adminRefundComment !== undefined) order.refundDetails.adminRefundComment = adminRefundComment || "";
            order.refundDetails.isPartialRefund = isPartialRefund || (refundAmount < order.orderTotal);
            order.isRefundable = false;

            // Settlement timestamps the return status engine reads. Recorded on
            // the gateway path too, so a Razorpay refund and a manual COD payout
            // produce the same audit trail.
            if (!order.refundDetails.returnTracking) order.refundDetails.returnTracking = {};
            order.refundDetails.returnTracking.refundInitiatedAt = order.refundDetails.returnTracking.refundInitiatedAt || new Date();
            if (completed) order.refundDetails.returnTracking.refundPaidAt = new Date();
            order.refundDetails.returnTracking.refundDecidedBy = req.userName || req.userEmail || 'admin';
            if (adminRefundComment) order.refundDetails.returnTracking.refundDecisionReason = adminRefundComment;
            appendReturnHistory(order, {
                status: completed ? INTERNAL_STATUS.REFUND_COMPLETED : 'REFUND_INITIATED',
                note: `Refund of ₹${refundAmount} approved via ${order.paymentMethod}${refundResult.refundId ? ` (ref ${refundResult.refundId})` : ''}${adminRefundComment ? ` — ${adminRefundComment}` : ''}`,
                by: req.userName || req.userEmail || 'admin'
            });

            await order.save();

            await sendRefundCompletedEmail(order._id);

            return res.json({ success: true, message: completed ? `Refund successful. Amount: ₹${refundAmount}` : 'Refund accepted by the gateway and processing. Check its status before closing the return.' });
        }
        res.json({ success: false, message: refundResult.message });
    } catch (error) {
        res.json({ success: false, message: "Unable to complete request." });
    }
};

// --- 6. Admin Reject Refund Handler ---
const rejectRefund = async (req, res) => {
    const { orderId, rejectionReason } = req.body;
    try {
        if (!rejectionReason) return res.json({ success: false, message: "Rejection reason is required." });
        const order = await orderModel.findById(orderId);
        if (!order) return res.json({ success: false, message: "Order not found." });
        if (order.isCancelled || order.orderStatus === 'Cancelled' || order.refundDetails?.requestType === 'cancellation') return res.status(409).json({ success: false, message: 'A cancelled order refund cannot be rejected or removed.' });
        if (order.refundDetails.payout?.key || order.refundDetails.payout?.lockToken) return res.status(409).json({ success: false, message: 'A RazorpayX payout cannot be rejected or replaced. Check its payment status instead.' });
        order.$where = { 'refundDetails.payout.key': null, 'refundDetails.payout.lockToken': null };

        order.refundDetails.status = 'rejected';
        order.refundDetails.rejectionReason = rejectionReason;
        if (order.orderStatus === 'Refund Initiated') order.orderStatus = 'Delivered';
        appendReturnHistory(order, {
            status: 'REQUEST_REJECTED',
            note: rejectionReason,
            by: req.userName || req.userEmail || 'admin'
        });
        await order.save();
        res.json({ success: true, message: "Refund request rejected." });
    } catch (error) {
        res.json({ success: false, message: "Unable to complete request." });
    }
};

// --- 7. Request Refund Handler ---
const requestRefund = async (req, res) => {
    const { orderId, reason, payoutDetails, requestType } = req.body;
    const userId = req.userId;
    const uploadedImages = req.files;

    try {
        const order = await orderModel.findById(orderId);
        if (!order) return res.json({ success: false, message: "Order not found." });
        if (order.userId.toString() !== userId) return res.json({ success: false, message: "Unauthorized." });
        if (order.isCancelled || order.orderStatus === 'Cancelled' || order.refundDetails?.requestType === 'cancellation') return res.status(409).json({ success: false, message: 'Cancellation and refund history cannot be replaced or withdrawn.' });
        if (order.refundDetails.payout?.key || order.refundDetails.payout?.lockToken) return res.status(409).json({ success: false, message: 'Your existing refund payout is already being handled. Contact support to correct refund details.' });

        const isDelivered = order.orderStatus === 'Delivered';
        if (isDelivered) {
            if (uploadedImages && uploadedImages.length !== 4) return res.json({ success: false, message: "Please upload exactly 4 images." });
            const threeDays = 3 * 24 * 60 * 60 * 1000;
            if ((new Date() - new Date(order.deliveredAt)) > threeDays) return res.json({ success: false, message: "Return window closed." });
        }

        const imageUrls = [];
        if (uploadedImages) {
            for (const file of uploadedImages) {
                const result = await mediaStorage.upload(file.path, { folder: 'returns' });
                imageUrls.push(result.url);
            }
        }

        const requestedAt = new Date();
        const updateData = {
            'refundDetails.status': 'pending',
            'refundDetails.reason': reason,
            'refundDetails.requestType': requestType === 'return' ? 'return' : 'refund',
            'refundDetails.images': imageUrls,
            'refundDetails.requestedAt': requestedAt,
            // First entry in the append-only trail. Everything that happens to
            // this return from here on is added after it, never over it.
            'refundDetails.returnTracking.history': [{
                status: 'RETURN_REQUESTED',
                note: `Customer submitted a ${requestType === 'return' ? 'return' : 'refund'} request${reason ? ` — ${reason}` : ''}`,
                by: 'customer',
                date: requestedAt
            }]
        };
        if (isDelivered && updateData['refundDetails.requestType'] !== 'return') updateData.orderStatus = 'Refund Initiated';
        if (order.paymentMethod === 'COD' && payoutDetails) updateData['refundDetails.customerPayoutDetails'] = JSON.parse(payoutDetails);

        const updatedOrder = await orderModel.findOneAndUpdate({ _id: orderId, userId, 'refundDetails.payout.key': null, 'refundDetails.payout.lockToken': null }, updateData, { new: true });
        if (!updatedOrder) return res.status(409).json({ success: false, message: 'This refund changed while submitting. Refresh your order before continuing.' });

        const returnCount = await orderModel.countDocuments({ userId, 'refundDetails.status': { $ne: 'none' } });
        if (returnCount > MAX_RETURNS_BEFORE_BLOCK) {
            await userModel.findByIdAndUpdate(userId, { isBlocked: true, blockedAt: new Date() });
        }

        const user = await userModel.findById(userId);
        if (user?.email) {
            sendTemplateEmail(
                'return-request',
                user.email,
                { userName: user.name, order: updatedOrder, orderId: updatedOrder.orderItemId || order._id, requestType: updateData['refundDetails.requestType'] }
            );
        }

        res.json({ success: true, message: "Request submitted successfully." });
    } catch (error) {
        if (sendMediaError(res, error)) return;
        res.json({ success: false, message: "Unable to complete request." });
    }
};

// --- 8. Auto-refund a prepaid order once Shiprocket confirms the courier
// has fully returned it to origin (RTO_DELIVERED). Mirrors the instant
// refund already done for pre-ship cancellations, closing the gap where an
// RTO'd prepaid order would otherwise sit unrefunded until an admin noticed
// it. Idempotent against webhook redelivery via the refundDetails.status
// guard. Called from shiprocketWebhookController.js.
const autoRefundOnCourierReturn = async (order) => {
    try {
        if (order.paymentMethod !== 'Razorpay' || !order.payment || order.refundDetails.status !== 'none') {
            return;
        }

        const paymentId = order.razorpayPaymentId || order.paymentDetails?.razorpay_payment_id;
        if (!paymentId) return;

        const refundAmount = order.orderTotal || 0;
        const refundResult = await processPrepaidRefund(order._id, paymentId, refundAmount);

        if (!refundResult.success) {
            console.log("Auto-refund on courier RTO failed:", refundResult.message);
            return;
        }

        order.refundDetails.status = 'completed';
        order.refundDetails.requestType = 'courier_return';
        order.refundDetails.amount = refundAmount;
        order.refundDetails.id = refundResult.refundId;
        order.refundDetails.processedAt = new Date();
        order.refundDetails.reason = order.refundDetails.reason || 'Courier returned the parcel to origin (RTO)';
        order.isRefundable = false;
        await order.save();

        await sendRefundCompletedEmail(order._id);
    } catch (error) {
        console.log("Error auto-refunding courier return:", error.message);
    }
};

// --- 9. Customer Cancels Their Own Return/Refund Request ---
// Allowed only before courier pickup has been scheduled.
const cancelReturnRequest = async (req, res) => {
    const { orderId } = req.body;
    const userId = req.userId;

    try {
        const order = await orderModel.findById(orderId);
        if (!order) return res.json({ success: false, message: "Order not found." });
        if (order.userId.toString() !== userId) return res.json({ success: false, message: "Unauthorized." });
        if (order.isCancelled || order.orderStatus === 'Cancelled' || order.refundDetails?.requestType === 'cancellation') return res.status(409).json({ success: false, message: 'Cancellation and refund history cannot be replaced or withdrawn.' });

        const cancellableRequestStatuses = ['pending', 'initiated', 'processing'];
        const cancellablePickupStatuses = ['none', 'failed'];

        if (!cancellableRequestStatuses.includes(order.refundDetails.status)) {
            return res.json({ success: false, message: "This request can no longer be cancelled." });
        }
        if (hasReturnPickupBeenScheduled(order) || !cancellablePickupStatuses.includes(order.refundDetails.pickup?.status)) {
            return res.status(409).json({ success: false, message: RETURN_CANCELLATION_NOTICE });
        }

        // Reject a stale cancellation if scheduling or pickup wins the race
        // after this request has loaded the order.
        order.$where = {
            'refundDetails.status': { $in: cancellableRequestStatuses },
            'refundDetails.pickup.status': { $in: [...cancellablePickupStatuses, null] },
            'refundDetails.pickup.scheduledDate': null,
            'refundDetails.returnTracking.pickupDate': null,
            'refundDetails.returnTracking.receivedDate': null,
        };

        if (order.refundDetails.pickup?.shiprocketReturnOrderId) {
            try {
                await cancelShiprocketOrder([order.refundDetails.pickup.shiprocketReturnOrderId]);
            } catch (shiprocketError) {
                console.log("Error cancelling Shiprocket reverse pickup:", shiprocketError.message);
            }
        }

        if (order.orderStatus === 'Refund Initiated') {
            order.orderStatus = 'Delivered';
        }
        order.refundDetails.status = 'none';
        order.refundDetails.requestType = undefined;
        order.refundDetails.reason = undefined;
        order.refundDetails.images = [];
        order.refundDetails.customerPayoutDetails = undefined;
        order.refundDetails.pickup = { status: 'none' };
        // The request is withdrawn, so the journey's dates go with it — but the
        // history stays, since "customer opened and withdrew a return" is
        // exactly the kind of thing a later dispute turns on.
        order.refundDetails.returnTracking = {
            history: order.refundDetails.returnTracking?.history || []
        };
        appendReturnHistory(order, {
            status: 'REQUEST_CANCELLED',
            note: 'Customer cancelled their own return/refund request before pickup was scheduled',
            by: 'customer'
        });

        await order.save();
        res.json({ success: true, message: "Your request has been cancelled." });
    } catch (error) {
        res.json({ success: false, message: "Unable to complete request." });
    }
};

// --- Razorpay account activity (admin-only, read-only) ---------------------
// Lets the Refunds page show recent Razorpay settlement/payment/refund
// activity without the admin leaving the panel to check the Razorpay
// dashboard. Deliberately NOT called "balance": the standard Razorpay
// Payment Gateway API this app uses (RAZORPAY_KEY_ID/SECRET) has no endpoint
// that returns a live account balance — that figure only exists via
// RazorpayX (Razorpay's separate business-banking product), which this app
// isn't set up for. Settlements are the closest honest substitute: money
// that has actually moved from Razorpay to the merchant's bank account.
const getRazorpaySummary = async (req, res) => {
    try {
        const settlements = await razorpayInstance.settlements.all({ count: 5 });
        const items = settlements.items || [];
        const latest = items[0] || null;

        res.json({
            success: true,
            summary: {
                lastSettlement: latest ? {
                    id: latest.id,
                    amount: (latest.amount_settled || 0) / 100,
                    utr: latest.utr,
                    status: latest.status,
                    date: latest.processed_at ? new Date(latest.processed_at * 1000) : (latest.created_at ? new Date(latest.created_at * 1000) : null)
                } : null,
                // Sum of the last 5 settlements — a recent-activity signal, not
                // a running account balance.
                recentSettledTotal: items.reduce((sum, s) => sum + (s.amount_settled || 0), 0) / 100,
                recentSettlementCount: items.length
            }
        });
    } catch (error) {
        console.log(error);
        res.json({ success: false, message: error?.error?.description || error.message || 'Failed to reach Razorpay.' });
    }
};

const RAZORPAY_TX_RESOURCES = ['settlements', 'payments', 'refunds'];

const mapRazorpayItem = (type, item) => {
    const at = (unixSeconds) => unixSeconds ? new Date(unixSeconds * 1000) : null;
    if (type === 'settlements') {
        return {
            id: item.id,
            amount: (item.amount_settled || 0) / 100,
            fees: (item.fees || 0) / 100,
            tax: (item.tax || 0) / 100,
            utr: item.utr,
            status: item.status,
            date: at(item.processed_at) || at(item.created_at)
        };
    }
    if (type === 'payments') {
        return {
            id: item.id,
            amount: (item.amount || 0) / 100,
            method: item.method,
            status: item.status,
            captured: item.captured,
            email: item.email,
            contact: item.contact,
            orderId: item.order_id,
            date: at(item.created_at)
        };
    }
    // refunds
    return {
        id: item.id,
        amount: (item.amount || 0) / 100,
        paymentId: item.payment_id,
        status: item.status,
        speedProcessed: item.speed_processed,
        date: at(item.created_at)
    };
};

// One endpoint, three resources — mirrors exactly what the Razorpay
// dashboard's own "Settlements" / "Payments" / "Refunds" tabs show, so this
// really can replace the trip there rather than being a partial view of it.
const getRazorpayTransactions = async (req, res) => {
    try {
        const type = RAZORPAY_TX_RESOURCES.includes(req.query.type) ? req.query.type : 'settlements';
        const count = Math.min(Math.max(parseInt(req.query.count, 10) || 20, 1), 100);
        const skip = Math.max(parseInt(req.query.skip, 10) || 0, 0);

        const result = await razorpayInstance[type].all({ count, skip });
        res.json({
            success: true,
            type,
            total: result.count,
            items: (result.items || []).map((item) => mapRazorpayItem(type, item))
        });
    } catch (error) {
        console.log(error);
        res.json({ success: false, message: error?.error?.description || error.message || 'Failed to reach Razorpay.' });
    }
};

export { calculateRefundAmount, processPrepaidRefund, processCodRefund, requestRefund, approveRefund, rejectRefund, autoRefundOnCourierReturn, cancelReturnRequest, getRazorpaySummary, getRazorpayTransactions };
