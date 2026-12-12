import mongoose from "mongoose";
import { outboxPlugin } from '../notifications/outbox.js';

const reviewSchema = new mongoose.Schema({
    productId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'product', // Reference to the Product model
        required: true
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'user', // Reference to the User model
        required: true
    },
    rating: {
        type: Number,
        min: 1,
        max: 5,
        required: true
    },
    comment: {
        type: String,
        required: true
    },
    images: {
        type: [String], // Array of image URLs
        default: []
    },
    status: {
        type: String,
        enum: ['pending', 'approved', 'rejected'],
        default: 'pending'
    },
    date: {
        type: Date,
        default: Date.now
    }
});

reviewSchema.plugin(outboxPlugin, { kind: 'review' });
const reviewModel = mongoose.models.review || mongoose.model("review", reviewSchema);

export default reviewModel;
