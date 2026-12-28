import mongoose from 'mongoose';
const { Schema } = mongoose;
const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);
const event = new Schema({ _id: String, event: String, source: String, sourceId: String, customerId: String, revision: String, data: Schema.Types.Mixed, occurredAt: Date, expandedAt: Date, disabledAt: Date }, { timestamps: true });
event.index({ expandedAt: 1, occurredAt: 1 });
export const NotificationEvent = model('NotificationEvent', event);
const feed = new Schema({ recipient: String, audience: String, eventKey: String, event: String, category: String, priority: String, permission: String, sourceId: String, title: String, body: String, link: String, readAt: Date, clickedAt: Date }, { timestamps: true });
feed.index({ recipient: 1, audience: 1, eventKey: 1 }, { unique: true });
feed.index({ recipient: 1, audience: 1, createdAt: -1, _id: -1 });
feed.index({ recipient: 1, audience: 1, readAt: 1 });
export const Notification = model('Notification', feed);
const delivery = new Schema({ _id: String, eventKey: String, recipient: String, audience: String, event: String, category: String, permission: String, channel: String, subscription: Schema.Types.ObjectId, sourceId: String, status: { type: String, default: 'pending' }, attempts: { type: Number, default: 0 }, dueAt: Date, leaseUntil: Date, lease: String, acceptedAt: Date, deliveredAt: Date, clickedAt: Date, providerId: String, errorCode: String, attemptHistory: [{ _id: false, at: Date, result: String, code: String }], budgetDay: String, campaignId: String }, { timestamps: true });
delivery.index({ status: 1, dueAt: 1, leaseUntil: 1 });
delivery.add({ emailPayload: { type: String, select: false } });
delivery.add({ automation: Boolean, dispatchId: String, campaignName: String, targetAudience: String, globalAudience: String, expiresAt: Date, providerStartedAt: Date });
delivery.index({ automation: 1, status: 1, dueAt: 1, leaseUntil: 1 });
delivery.index({ automation: 1, createdAt: -1, _id: -1 });
delivery.index({ campaignId: 1, status: 1, acceptedAt: 1 });
delivery.index({ eventKey: 1, recipient: 1, audience: 1, channel: 1, subscription: 1 }, { unique: true });
export const NotificationDelivery = model('NotificationDelivery', delivery);
const subscription = new Schema({ endpointHash: { type: String, unique: true }, endpoint: { type: String, select: false }, keys: { type: Schema.Types.Mixed, select: false }, device: String, recipient: String, audience: String, sessionHash: String, active: Boolean, origin: String, attachedAt: Date }, { timestamps: true });
subscription.index({ recipient: 1, audience: 1, active: 1 });
subscription.index({ audience: 1, active: 1, recipient: 1, updatedAt: -1 });
export const PushSubscription = model('NotificationPushSubscription', subscription);
// Missing channel choices use the audience defaults; explicit false values
// remain opt-outs, including on records created by an email unsubscribe.
const preference = new Schema({ recipient: String, audience: String, marketingEmail: Boolean, marketingPush: Boolean, engagementEmail: Boolean, engagementPush: Boolean, categories: { type: Schema.Types.Mixed, default: {} }, sound: Boolean, timezone: { type: String, default: 'Asia/Kolkata' }, quietStart: { type: Number, default: 21 }, quietEnd: { type: Number, default: 9 }, version: { type: Number, default: 0 } }, { timestamps: true });
preference.add({ consentHistory: { type: [Schema.Types.Mixed], select: false, default: undefined } });
preference.index({ recipient: 1, audience: 1 }, { unique: true });
export const NotificationPreference = model('NotificationPreference', preference);
const consent = new Schema({ recipient: String, audience: String, channel: String, enabled: Boolean, source: String, at: Date });
consent.index({ recipient: 1, audience: 1, at: -1 });
export const NotificationConsent = model('NotificationConsent', consent);
const budget = new Schema({ _id: String, slots: { type: [String], default: [] }, expiresAt: Date });
budget.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const NotificationBudget = model('NotificationBudget', budget);
const campaign = new Schema({ kind: String, segment: String, createdBy: String, status: String, processedAfter: String, completedAt: Date }, { timestamps: true });
campaign.add({ subject: { type: String, select: false }, templateHtml: { type: String, select: false }, specificUsers: { type: [String], default: undefined, select: false } });
export const NotificationCampaign = model('NotificationCampaign', campaign);
export const NotificationClock = model('NotificationClock', new Schema({ _id: String, value: Schema.Types.Mixed, leaseUntil: Date }));

// Separate promotional templates from the existing one-time email campaigns.
export const PromotionSettings = model('NotificationPromotionSettings', new Schema({
  _id: { type: String, default: 'global' }, enabled: { type: Boolean, default: false },
  minDaily: { type: Number, default: 3 }, maxDaily: { type: Number, default: 4 },
  startHour: { type: Number, default: 9 }, endHour: { type: Number, default: 21 },
  minIntervalMinutes: { type: Number, default: 90 }, maxIntervalMinutes: { type: Number, default: 240 },
  timezone: String, audience: { type: String, default: 'all' }, cooldownHours: { type: Number, default: 24 },
  missedGraceMinutes: { type: Number, default: 15 }, updatedBy: String,
}, { timestamps: true }));
const promotion = new Schema({
  name: String, title: String, message: String, image: String, destination: String,
  startAt: Date, endAt: Date, audience: String, priority: { type: Number, default: 1 },
  status: { type: String, default: 'paused' }, createdBy: String, updatedBy: String, deletedAt: Date,
}, { timestamps: true });
promotion.index({ status: 1, startAt: 1, endAt: 1 });
export const PromotionCampaign = model('NotificationPromotionCampaign', promotion);
export const PromotionDay = model('NotificationPromotionDay', new Schema({
  _id: String, timezone: String, slots: [Date], settings: Schema.Types.Mixed,
}, { timestamps: true }));
const dispatch = new Schema({
  _id: String, day: String, slot: Number, scheduledAt: Date, expiresAt: Date,
  status: { type: String, default: 'pending' }, processedAfter: { type: String, default: '' },
  lease: String, leaseUntil: Date, completedAt: Date, errorCode: String,
}, { timestamps: true });
dispatch.index({ day: 1, slot: 1 }, { unique: true });
dispatch.index({ status: 1, scheduledAt: 1, leaseUntil: 1 });
export const PromotionDispatch = model('NotificationPromotionDispatch', dispatch);
// Only the latest attempt per template is retained; no ever-growing send log.
export const PromotionUserState = model('NotificationPromotionUserState', new Schema({
  _id: String, activeJob: String, lastAttemptAt: Date, campaigns: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true }));
