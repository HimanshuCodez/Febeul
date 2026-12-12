import mongoose from "mongoose";
import { outboxPlugin } from '../notifications/outbox.js';

const userSchema = new mongoose.Schema({
    name: { type: String }, // Made optional
    email: { type: String, unique: true, required: true, trim: true, lowercase: true },
    password: { type: String }, // Made optional
    mobile: { type: String, unique: true, sparse: true },
    googleId: { type: String, unique: true, sparse: true },
    isLuxeMember: { type: Boolean, default: false },
    luxeMembershipExpires: { type: Date, default: null },
    giftWrapsLeft: { type: Number, default: 0 },
    restoredGiftWrapOrders: [{ type: mongoose.Schema.Types.ObjectId, ref: 'order' }],
    otp: { type: String },
    otp_expiry: { type: Date },
    otpPurpose: String,
    otpAttempts: Number,
    registrationNonce: String,
    registrationExpires: Date,
    tokenVersion: { type: Number, default: 0 },
    cartData: [{
        product: { type: mongoose.Schema.Types.ObjectId, ref: 'product' },
        size: { type: String, },
        quantity: { type: Number,  },
        color: { type: String,},
        appliedCoupon: { type: String, default: null },
        discountAmount: { type: Number, default: 0 }
    }],
    giftWrap: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'giftWrap',
        default: null
    },
    giftWrapMessage: { type: String, default: '', maxlength: 200 },
    // Legacy product-level wishlist; migrated lazily into wishlistItems by getWishlist.
    wishlist: [{ type: mongoose.Schema.Types.ObjectId, ref: 'product' }],
    wishlistItems: [{
        _id: false,
        product: { type: mongoose.Schema.Types.ObjectId, ref: 'product', required: true },
        sku: { type: String, required: true }
    }],
    addresses: [{
        name: { type: String, required: true },
        address: { type: String, required: true },
        locality: { type: String },
        landmark: { type: String },
        city: { type: String, required: true },
        zip: { type: String, required: true },
        state: { type: String, required: true },
        country: { type: String, required: true },
        phone: { type: String, required: true },
        alternatePhone: { type: String },
        addressType: { type: String, enum: ['Home', 'Business', 'Other'], default: 'Home' },
        saturdayDelivery: { type: Boolean, default: true },
        sundayDelivery: { type: Boolean, default: true },
    }],
    bankAccount: {
        accountHolderName: { type: String },
        accountNumber: { type: String },
        ifsc: { type: String },
        bankName: { type: String },
        addedAt: { type: Date }
    },
    upiDetails: { type: new mongoose.Schema({ upiId: { type: String, maxlength: 100 }, addedAt: Date }, { _id: false }), select: false },
    role: { type: String, default: 'user' },
    permissions: [{ type: String }],
    isBlocked: { type: Boolean, default: false },
    blockedAt: { type: Date, default: null },
    activeAt: { type: Date, default: null },
    lastAppealAt: { type: Date, default: null }
}, { minimize: false, timestamps: true })

userSchema.plugin(outboxPlugin, { kind: 'user' });
userSchema.set('toJSON', { transform(_doc, result) {
    for (const key of ['password', 'otp', 'otp_expiry', 'otpPurpose', 'otpAttempts', 'registrationNonce', 'registrationExpires', 'tokenVersion', 'restoredGiftWrapOrders']) delete result[key];
    delete result.notificationOutbox;
    delete result.notificationRevision;
    return result;
} });

const userModel = mongoose.models.user || mongoose.model('user',userSchema);

export default userModel
