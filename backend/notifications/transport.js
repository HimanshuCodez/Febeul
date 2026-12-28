import * as webpush from 'web-push';
import { Resend } from 'resend';
import { createHash, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { signToken, verifyToken } from '../utils/authTokens.js';
import { getSavedEmail } from '../utils/emailTemplates.js';
import orderModel from '../models/orderModel.js';
import { NOTIFICATION_CATALOG } from '../../shared/notifications.js';
import { eventLink } from './events.js';
import { NotificationCampaign, NotificationDelivery } from './models.js';

// Freeze provider payloads across retries (including template edits), encrypted
// at rest and excluded from queries, feeds and attempt/error logs.
const payloadKey = () => createHash('sha256').update(`febeul-notification-payload:${process.env.JWT_SECRET}`).digest();
const seal = value => { const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', payloadKey(), iv), encrypted = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]); return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64'); };
const unseal = value => { const bytes = Buffer.from(value, 'base64'), decipher = createDecipheriv('aes-256-gcm', payloadKey(), bytes.subarray(0, 12)); decipher.setAuthTag(bytes.subarray(12, 28)); return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString()); };

export const emailReady = () => process.env.NOTIFICATION_EMAIL_ENABLED === 'true' && Boolean(process.env.RESEND_API_KEY && process.env.NOTIFICATION_EMAIL_FROM);
export const pushReady = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);
export const scopedToken = (purpose, claims) => signToken({ purpose, ...claims }, 'notification', '90d');
export const readScopedToken = (token, purpose) => { const claims = verifyToken(token, 'notification'); if (claims.purpose !== purpose) throw new Error('Invalid scope'); return claims; };
export const applicationOrigin = audience => new URL(audience === 'admin' ? process.env.ADMIN_URL || 'http://localhost:5174' : process.env.STOREFRONT_URL || 'http://localhost:5173').origin;
export function applicationOrigins(audience) {
  const origin = applicationOrigin(audience);
  const storefront = ['https://febeul.com', 'https://www.febeul.com'];
  return audience === 'customer' && storefront.includes(origin) ? storefront : [origin];
}
export async function sendNotificationEmail(job, event, account, now = new Date()) {
  if (!emailReady()) return { status: 'disabled', code: 'EMAIL_NOT_CONFIGURED' };
  const definition = NOTIFICATION_CATALOG[job.event];
  const template = job.event === 'order.placed' && event.data?.prepaidPending ? 'notification-update' : definition.template || 'notification-update';
  const origin = applicationOrigin(job.audience), url = `${origin}${eventLink(event, job.audience)}`;
  const data = { userName: account.name || 'Customer', customerEmail: account.email, notificationTitle: definition.title, notificationBody: definition.body, notificationSummary: event.data?.summary, notificationUrl: url, orderUrl: url };
  if (event.source === 'order' && template !== 'notification-update') {
    data.order = await orderModel.findById(event.sourceId).lean();
    if (!data.order) return { status: 'cancelled', code: 'SOURCE_REMOVED' };
    Object.assign(data, { amount: data.order.refundDetails?.amount, method: data.order.paymentMethod, requestType: data.order.refundDetails?.requestType, refundStatus: data.order.refundDetails?.gatewayStatus });
  }
  let { subject, html } = await getSavedEmail(template, data);
  if (event.data?.campaignId) {
    const campaign = await NotificationCampaign.findById(event.data.campaignId).select('+subject +templateHtml').lean();
    if (campaign?.templateHtml) { html = campaign.templateHtml; subject = campaign.subject; }
  }
  const api = (process.env.NOTIFICATION_API_URL || process.env.BACKEND_URL || '').replace(/\/$/, '');
  const token = scopedToken('click', { delivery: job._id, recipient: job.recipient, audience: job.audience });
  const click = api ? `${api}/api/notifications/click?token=${encodeURIComponent(token)}` : url;
  const unsubscribe = definition.marketing && api ? `${api}/api/notifications/unsubscribe?token=${encodeURIComponent(scopedToken('unsubscribe', { recipient: job.recipient, audience: job.audience, category: definition.category, channel: 'email' }))}` : null;
  if (definition.marketing && !unsubscribe) return { status: 'disabled', code: 'PUBLIC_API_URL_REQUIRED' };
  const footer = `<p style="text-align:center;padding:20px"><a href="${click}">View this update</a>${unsubscribe ? ` &middot; <a href="${unsubscribe}">Unsubscribe from these emails</a>` : ''}</p>`;
  let stored = await NotificationDelivery.findById(job._id).select('+emailPayload').lean();
  if (!stored?.emailPayload) {
    const payload = seal({ from: process.env.NOTIFICATION_EMAIL_FROM, to: account.email, subject, html: html + footer, ...(unsubscribe ? { headers: { 'List-Unsubscribe': `<${unsubscribe}>` } } : {}) });
    await NotificationDelivery.updateOne({ _id: job._id, emailPayload: null }, { $set: { emailPayload: payload } });
    stored = await NotificationDelivery.findById(job._id).select('+emailPayload').lean();
  }
  if (!stored?.emailPayload) throw new Error('Missing delivery payload');
  const provider = new Resend(process.env.RESEND_API_KEY);
  let providerStatus;
  // Suppress the SDK's development response dump. Persist only a status code.
  provider.logError = (_error, _path, status) => { providerStatus = status; };
  const { data: response, error } = await provider.emails.send(unseal(stored.emailPayload), { idempotencyKey: `notification/${job._id}`, signal: AbortSignal.timeout(15000) });
  if (error) { const issue = new Error('Email provider rejected notification'); issue.statusCode = providerStatus || error.statusCode || (['validation_error', 'invalid_parameter', 'restricted_api_key'].includes(error.name) ? 400 : 503); throw issue; }
  return { status: 'accepted', providerId: response?.id, acceptedAt: now };
}
export async function sendNotificationPush(job, event, subscription, now = new Date()) {
  if (!pushReady()) return { status: 'disabled', code: 'PUSH_NOT_CONFIGURED' };
  const definition = NOTIFICATION_CATALOG[job.event];
  const automated = job.automation === true;
  const payload = {
    title: automated ? event.data.title : job.audience === 'admin' ? 'Febeul Admin' : 'Febeul',
    body: automated ? event.data.body : definition.body,
    ...(automated && event.data.image ? { image: event.data.image } : {}),
    ...(automated ? { expiresAt: +new Date(job.expiresAt) } : {}),
    link: eventLink(event, job.audience), audience: job.audience, binding: subscription.sessionHash, tag: job._id,
    clickToken: scopedToken('push-click', { delivery: job._id, subscription: String(subscription._id), recipient: job.recipient, audience: job.audience }),
    api: process.env.NOTIFICATION_API_URL || process.env.BACKEND_URL || '',
  };
  await webpush.sendNotification({ endpoint: subscription.endpoint, keys: subscription.keys }, JSON.stringify(payload), {
    vapidDetails: { subject: process.env.VAPID_SUBJECT, publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY },
    TTL: automated ? Math.max(0, Math.min(3600, Math.floor((+new Date(job.expiresAt) - +now) / 1000))) : 3600,
    timeout: 10000, topic: job._id.slice(0, 32),
  });
  return { status: 'accepted', acceptedAt: now };
}
