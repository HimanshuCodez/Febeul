import mongoose from 'mongoose'
import { outboxPlugin } from '../notifications/outbox.js';

const orderSchema = new mongoose.Schema({
    orderItemId: { type: String, unique: true, sparse: true, index: true }, // Random 8-digit customer/admin-facing order reference
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'user', required: true },
    items: [{
        productId: { type: mongoose.Schema.Types.ObjectId, ref: 'product', required: true },
        quantity: { type: Number, required: true },
        size: { type: String },
        color: { type: String },
        sku: { type: String }, // Adding sku field
        hsn: { type: String }, // HSN code snapshot from the product at order time
        name: { type: String, required: true}, // Adding name for easier access without populating
        image: { type: String, required: true}, // Adding image for easier access without populating
        price: { type: Number, required: true },
        discountAmount: { type: Number, default: 0 },
        appliedCoupon: { type: String, default: null }
    }],
    orderTotal: { type: Number, required: true }, // Renamed from 'amount' for clarity
    productAmount: { type: Number, default: 0 }, // Sum of product prices only
    affiliateAttribution: {
        // New orders need only the token. Keep legacy product context readable.
        type: new mongoose.Schema({ token: String, productId: String, sku: String, color: String }, { _id: false }),
        default: undefined,
    },
    shippingCharge: { type: Number, default: 0 },
    codCharge: { type: Number, default: 0 },
    refundRequestAmount: { type: Number },
    razorpayPaymentId: { type: String }, // For prepaid refunds
    bankRRN: { type: String }, // Bank Reference (RRN) from Razorpay's acquirer_data, for UPI/netbanking reconciliation
    address: { type: Object, required: true },
    orderStatus: { type: String, enum: ['Order Placed', 'Processing', 'Confirmed', 'Shipped', 'Out for delivery', 'Delivered', 'Cancelled', 'Returned', 'Refund Initiated', 'Refunded', 'Failed'], default:'Order Placed' },
    shiprocketStatus: { type: String, enum: ['NEW', 'AWB_ASSIGNED', 'PICKUP SCHEDULED', 'PICKED UP', 'SHIPPED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'RTO', 'RTO_INITIATED', 'RTO_DELIVERED', 'UNDELIVERED', 'LOST', 'CANCELLED', 'UNKNOWN'], default: 'NEW' }, // Shiprocket status
    shippedAt: { type: Date },
    deliveredAt: { type: Date },
    paymentMethod: { type: String, required: true, enum: ['COD', 'Stripe', 'Razorpay'] },
    payment: { type: Boolean, required: true , default: false },
    paymentDetails: { type: Object },
    date: {type: Number, required:true},
    couponCode: { type: String },
    couponOfferType: { type: String, enum: ['none', 'prepaid', 'cod'], default: 'none' },
    couponDiscount: { type: Number, default: 0 },
    isLuxeMemberAtTimeOfOrder: { type: Boolean, default: false },
    invoiceNumber: { type: Number },
    taxableValue: { type: Number, default: 0 },
    cgstAmount: { type: Number, default: 0 },
    sgstAmount: { type: Number, default: 0 },
    igstAmount: { type: Number, default: 0 },

    // Refund details
    refundDetails: {
        status: { type: String, enum: ['none', 'pending', 'initiated', 'processing', 'completed', 'failed', 'rejected'], default: 'none' },
        // What kind of event created this refund record — drives admin queue split (Return Requests vs Refund Requests)
        // and customer-facing labels ("Courier Return" vs a customer-initiated return/refund).
        requestType: { type: String, enum: ['cancellation', 'return', 'refund', 'courier_return'] },
        amount: { type: Number, default: 0 },
        id: { type: String }, // Razorpay refund ID
        reason: { type: String },
        rejectionReason: { type: String }, // Reason for rejecting the refund/return
        adminRefundComment: { type: String }, // Explanation for partial/full refund sent to customer
        payoutNote: { type: String }, // Explicitly customer-visible COD settlement note.
        payout: {
            id: String, key: String, status: String, sequence: Number,
            amountPaise: Number, payload: mongoose.Schema.Types.Mixed,
            lockUntil: Date, lockToken: String, updatedAt: Date, lastCheckedAt: Date,
            adminError: String, failureCode: String, customerMessage: String,
        },
        isPartialRefund: { type: Boolean, default: false }, // Flag for partial refunds
        images: { type: [String], default: [] }, // Added images for refund request
        requestedAt: { type: Date },
        processedAt: { type: Date },
        gatewayStatus: { type: String },
        lastError: { type: String }, // Admin-only provider/retry diagnostics.
        autoProcess: { type: Boolean, default: false },
        attempts: { type: Number, default: 0 },
        lastAttemptAt: { type: Date },
        nextRetryAt: { type: Date },
        processingUntil: { type: Date },
        attemptToken: { type: String },
        customerPayoutDetails: { // For COD refunds and Return requests
            type: { type: String, enum: ['upi', 'bank'] },
            upiId: { type: String },
            bankAccount: { type: String },
            ifsc: { type: String },
            accountHolderName: { type: String },
            bankName: { type: String }
        },
        // Reverse pickup (courier collecting the returned item from the customer)
        pickup: {
            status: { type: String, enum: ['none', 'scheduled', 'failed', 'picked_up', 'in_transit', 'delivered_to_warehouse'], default: 'none' },
            shiprocketReturnOrderId: { type: String },
            shipmentId: { type: String },
            awb: { type: String },
            courier: { type: String },
            trackingUrl: { type: String },
            scheduledDate: { type: Date },
            failureReason: { type: String }, // Set when auto-scheduling with Shiprocket fails, so admin can arrange manually
            lastTrackedAt: { type: Date }, // Last time we polled Shiprocket's live tracking API for this return leg
            trackingHistory: [{
                status: { type: String },
                activity: { type: String },
                location: { type: String },
                date: { type: Date }
            }]
        },

        // --- Return journey (post-pickup): warehouse receipt → QC → settlement ---
        //
        // The return's internal status is NEVER stored. It is derived on every
        // read from the three date fields below (see utils/returnStatus.js), so
        // there is no cron job to fail, no order can get stranded in a stale
        // status, and changing a threshold (10 → 12 days) re-classifies every
        // existing order instantly. Everything else here is evidence and audit
        // trail, not state.
        returnTracking: {
            approvedAt: { type: Date },
            approvedBy: { type: String },
            pickupDate: { type: Date },   // Day 0 — courier collected the parcel. Every day-count is measured from here.
            receivedDate: { type: Date }, // Warehouse receipt. Setting this stops the clock permanently.
            manualStatus: {               // Admin override. Wins over the computed status (see returnStatus.js for the one exception).
                type: String,
                enum: ['CRITICAL_RETURN', 'INVESTIGATION_OPEN', 'LOST_RETURN', 'COURIER_CLAIM_PENDING', 'CLAIM_APPROVED', 'CLAIM_REJECTED', 'RECEIVED', 'LATE_RECEIVED']
            },

            // Quality check (performed by admin from the panel)
            qcResult: { type: String, enum: ['PASS', 'FAIL'] },
            qcBy: { type: String },
            qcDate: { type: Date },
            qcNotes: { type: String },
            qcPhotos: { type: [String], default: [] }, // Mandatory when qcResult is FAIL

            // Settlement — the gateway refund id lives in refundDetails.id; this is
            // the bank reference for manually paid out (COD/UPI) refunds.
            refundUtr: { type: String },
            refundInitiatedAt: { type: Date },
            refundPaidAt: { type: Date },
            refundDecidedBy: { type: String },
            refundDecisionReason: { type: String },

            // Courier investigation (opened when a parcel goes past the critical threshold)
            investigationTicket: { type: String },
            investigationOpenedAt: { type: Date },
            investigationBy: { type: String },
            followups: [{
                note: { type: String },
                by: { type: String },
                date: { type: Date, default: Date.now }
            }],

            // Courier claim, filed once a parcel is written off as lost
            claimStatus: { type: String, enum: ['none', 'pending', 'filed', 'approved', 'rejected'], default: 'none' },
            claimAmount: { type: Number },
            claimReference: { type: String },
            claimFiledAt: { type: Date },
            claimNotes: { type: String },

            // A parcel written off as lost that turned up afterwards. The lost
            // record is never erased — this is recorded on top of it.
            lateDeliveredAt: { type: Date },
            lateMarkedBy: { type: String },
            lateNote: { type: String },

            // Append-only. Entries are added, never edited or deleted — this is
            // what backs up every dispute, chargeback and courier claim.
            history: [{
                status: { type: String },   // Internal status or action name
                note: { type: String },
                by: { type: String },       // Admin name/email, or 'system'
                date: { type: Date, default: Date.now }
            }]
        }
    },
    // To prevent double refunds or conflicting operations
    isRefundable: { type: Boolean, default: true },
    isCancelled: { type: Boolean, default: false },
    emailNotifications: { type: Map, of: Date, default: undefined },
    cancellation: {
        requestedBy: { type: String, enum: ['customer', 'admin'] },
        requestedByName: { type: String },
        requestedAt: { type: Date },
        reason: { type: String },
        stockRestoredAt: { type: Date },
        giftWrapRestoredAt: { type: Date },
        giftWrapRestorePending: { type: Boolean, default: false },
        giftWrapRestoreError: { type: String },
        stockError: { type: String },
        shipmentError: { type: String },
    },
    giftWrap: {
        _id: { type: mongoose.Schema.Types.ObjectId, ref: 'giftWrap' },
        name: { type: String },
        image: { type: String },
        price: { type: Number, default: 0 },
        message: { type: String, maxlength: 200 },
        isComplimentary: { type: Boolean, default: false }
    },
    shiprocket: {
        ourOrderId: { type: String }, // Our internal order ID sent to Shiprocket
        srOrderId: { type: String }, // Shiprocket's internal order ID (integer from their response)
        shipmentId: { type: String },
        awb: { type: String },
        courier: { type: String },
        trackingUrl: { type: String },
        lastTrackedAt: { type: Date }, // Last time we polled Shiprocket's live tracking API
        edd: { type: Date }, // Estimated Delivery Date, as reported by Shiprocket's live tracking API
        trackingHistory: [{
            status: { type: String }, // Our normalized shiprocketStatus at this point
            activity: { type: String }, // Raw courier scan description (e.g. "Shipment out for delivery")
            location: { type: String },
            date: { type: Date }
        }]
    }
})

orderSchema.plugin(outboxPlugin, { kind: 'order' });
orderSchema.index({ 'refundDetails.autoProcess': 1, 'refundDetails.nextRetryAt': 1 });
orderSchema.index({ userId: 1, date: -1 }, { name: 'notification_promotion_purchase_history' });
const orderModel = mongoose.models.order || mongoose.model('order',orderSchema)
export default orderModel;
