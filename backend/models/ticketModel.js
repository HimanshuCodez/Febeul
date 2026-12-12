import mongoose from 'mongoose';
import { outboxPlugin } from '../notifications/outbox.js';

const messageSchema = new mongoose.Schema({
    sender: { type: String, enum: ['user', 'admin'], required: true },
    message: { type: String },
    images: [{ type: String }], // Array to store Cloudinary image URLs for this specific message
    createdAt: { type: Date, default: Date.now }
});

const ticketSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'user', required: true },
    subject: { type: String, required: true },
    description: { type: String, required: true },
    contactInfo: { type: String }, // Email or Phone Number
    status: { type: String, enum: ['open', 'pending', 'closed'], default: 'open' },
    ticketNumber: { type: String, required: true, unique: true }, // Added numeric ticket ID
    lastSeenByUserAt: { type: Date }, // Last time the ticket owner opened this ticket — drives the unread-reply dot
    // Messages are append-only. Record how far the admin has actually read,
    // so a reply arriving during a read acknowledgement remains unread.
    lastSeenByAdminMessageCount: { type: Number, default: 0, min: 0 },
    messages: [messageSchema],
    images: [{ type: String }], // Array to store Cloudinary image URLs
    type: { type: String, enum: ['support', 'appeal'], default: 'support' },
    appealDetails: {
        phone: { type: String },
        blockedAt: { type: Date },
        activeAt: { type: Date },
    },
}, { timestamps: true });

ticketSchema.plugin(outboxPlugin, { kind: 'ticket' });
export const ticketModel = mongoose.models.ticket || mongoose.model('ticket', ticketSchema);

