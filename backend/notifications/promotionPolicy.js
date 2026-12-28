import mongoose from 'mongoose';
import { randomInt } from 'node:crypto';
import userModel from '../models/userModel.js';
import orderModel from '../models/orderModel.js';
import { NotificationPreference, PromotionSettings, PromotionUserState } from './models.js';
import { configuredZone, localTime } from './policy.js';
import { validPromotionLink } from '../../shared/notifications.js';
import { applicationOrigins } from './transport.js';

export const PROMOTION_AUDIENCES = ['all', 'new', 'customers', 'inactive', 'never-purchased'];
export const promotionDefaults = () => ({ enabled: false, minDaily: 3, maxDaily: 4, startHour: 9, endHour: 21, minIntervalMinutes: 90, maxIntervalMinutes: 240, timezone: configuredZone(), audience: 'all', cooldownHours: 24, missedGraceMinutes: 15 });
export async function promotionSettings() { return { ...promotionDefaults(), ...await PromotionSettings.findById('global').lean() }; }
const invalid = message => { const error = new Error(message); error.status = 400; throw error; };
export function validatePromotionSettings(input, previous = promotionDefaults()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('Invalid settings.');
  const values = {};
  for (const key of Object.keys(promotionDefaults())) if (Object.hasOwn(input, key)) values[key] = input[key];
  const settings = { ...previous, ...values };
  if (typeof settings.enabled !== 'boolean') invalid('Enabled must be a boolean.');
  for (const [key, min, max] of [['minDaily', 1, 24], ['maxDaily', 1, 24], ['startHour', 0, 23], ['endHour', 1, 24], ['minIntervalMinutes', 15, 720], ['maxIntervalMinutes', 15, 720], ['cooldownHours', 1, 8760], ['missedGraceMinutes', 1, 60]]) {
    if (!Number.isInteger(settings[key]) || settings[key] < min || settings[key] > max) invalid(`${key} must be an integer between ${min} and ${max}.`);
  }
  if (settings.minDaily > settings.maxDaily || settings.startHour >= settings.endHour || settings.minIntervalMinutes > settings.maxIntervalMinutes || (settings.maxDaily - 1) * settings.minIntervalMinutes >= (settings.endHour - settings.startHour) * 60) invalid('The frequency and minimum intervals must fit inside the allowed hours.');
  if (!PROMOTION_AUDIENCES.includes(settings.audience)) invalid('Choose a valid target audience.');
  try { if (typeof settings.timezone !== 'string' || settings.timezone.length > 80) throw new Error(); new Intl.DateTimeFormat('en', { timeZone: settings.timezone }); } catch { invalid('Choose a valid IANA timezone.'); }
  return values;
}
const plainText = (value, name, max) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max || /[<>\u0000-\u001f\u007f]/.test(value)) invalid(`${name} must be plain text, up to ${max} characters.`);
  return value.trim();
};
export function validatePromotionCampaign(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('Invalid campaign.');
  const values = { name: plainText(input.name, 'Name', 100), title: plainText(input.title, 'Title', 80), message: plainText(input.message, 'Message', 240) };
  let destination = input.destination;
  if (typeof destination === 'string' && destination.startsWith('https://')) {
    try { const url = new URL(destination); if (url.username || url.password || !applicationOrigins('customer').includes(url.origin)) throw new Error(); destination = url.pathname + url.search; if (url.hash) throw new Error(); } catch { invalid('Destination must be a storefront page on your own site.'); }
  }
  if (!validPromotionLink(destination)) invalid('Choose a storefront home, product, collection, category, or offer page.');
  values.destination = destination;
  if (input.image) {
    try { const url = new URL(input.image); if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash || url.href.length > 2048 || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|\[)/i.test(url.hostname)) throw new Error(); values.image = url.href; } catch { invalid('Image must be a public HTTPS image URL.'); }
  } else values.image = '';
  values.startAt = new Date(input.startAt); values.endAt = new Date(input.endAt);
  if (!input.startAt || !input.endAt || !Number.isFinite(+values.startAt) || !Number.isFinite(+values.endAt) || values.endAt <= values.startAt) invalid('End date must be later than the start date.');
  if (!PROMOTION_AUDIENCES.includes(input.audience)) invalid('Choose a valid target audience.');
  if (!Number.isInteger(input.priority) || input.priority < 1 || input.priority > 10) invalid('Priority must be between 1 and 10.');
  if (!['active', 'paused'].includes(input.status)) invalid('Campaign status must be active or paused.');
  return { ...values, audience: input.audience, priority: input.priority, status: input.status };
}
// Convert a local clock boundary without depending on the host machine's zone.
export function localBoundary(day, hour, timezone) {
  const target = Date.parse(`${day}T00:00:00Z`) + hour * 3600000;
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  let candidate = target;
  for (let attempt = 0; attempt < 5; attempt++) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(candidate)).map(part => [part.type, part.value]));
    const observed = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`);
    if (observed === target) return new Date(candidate);
    candidate += target - observed;
  }
  // A DST-skipped boundary makes this day unschedulable, never a send outside hours.
  throw new Error('PROMOTION_LOCAL_BOUNDARY_UNAVAILABLE');
}
export function promotionWindow(now, settings) {
  const day = localTime(now, settings.timezone).day;
  return { day, start: localBoundary(day, settings.startHour, settings.timezone), end: localBoundary(day, settings.endHour, settings.timezone) };
}
export function randomizedSlots(day, settings, integer = randomInt) {
  const start = +localBoundary(day, settings.startHour, settings.timezone), end = +localBoundary(day, settings.endHour, settings.timezone);
  const count = integer(settings.minDaily, settings.maxDaily + 1), min = settings.minIntervalMinutes * 60000, max = settings.maxIntervalMinutes * 60000;
  if ((count - 1) * min >= end - start) return [];
  const offsets = [0];
  for (let index = 1; index < count; index++) offsets.push(offsets.at(-1) + integer(min, Math.min(max, end - start - offsets.at(-1) - (count - index - 1) * min - 1) + 1));
  const first = integer(start, end - offsets.at(-1));
  return offsets.map(offset => new Date(first + offset));
}
export function matchesPromotionAudience(audience, account, purchase, now) {
  if (audience === 'all') return true;
  if (audience === 'new') return +new Date(account.createdAt) >= +now - 30 * 86400000;
  if (audience === 'never-purchased') return !purchase;
  if (audience === 'customers') return Boolean(purchase);
  return audience === 'inactive' && Boolean(purchase) && purchase.lastPurchase < +now - 30 * 86400000;
}
export async function promotionRecipients(recipients, { cooldowns = true } = {}) {
  const ids = recipients.filter(id => /^[a-f\d]{24}$/i.test(id)).map(id => new mongoose.Types.ObjectId(id));
  const [accounts, preferences, states, purchases] = await Promise.all([
    userModel.find({ _id: { $in: ids }, isBlocked: { $ne: true }, role: { $nin: ['admin', 'staff'] } }).select('_id createdAt').lean(),
    NotificationPreference.find({ recipient: { $in: recipients }, audience: 'customer' }).lean(),
    cooldowns ? PromotionUserState.find({ _id: { $in: recipients } }).lean() : [],
    orderModel.aggregate([{ $match: { userId: { $in: ids }, isCancelled: { $ne: true }, orderStatus: { $nin: ['Cancelled', 'Failed'] }, $or: [{ payment: true }, { paymentMethod: 'COD' }] } }, { $group: { _id: '$userId', lastPurchase: { $max: '$date' } } }]),
  ]);
  const map = (rows, key) => new Map(rows.map(row => [String(row[key]), row]));
  return { accounts: map(accounts, '_id'), preferences: map(preferences, 'recipient'), states: map(states, '_id'), purchases: map(purchases, '_id') };
}
export const promotionOptedIn = preference => preference?.marketingPush !== false && preference?.categories?.marketing?.push !== false;
export const campaignEligible = (campaign, now) => campaign?.status === 'active' && +new Date(campaign.startAt) <= +now && +new Date(campaign.endAt) > +now;
export function choosePromotion(campaigns, settings, recipient, context, now, integer = randomInt) {
  const account = context.accounts.get(recipient), purchase = context.purchases.get(recipient), state = context.states.get(recipient);
  if (!account || !promotionOptedIn(context.preferences.get(recipient)) || !matchesPromotionAudience(settings.audience, account, purchase, now)) return null;
  const eligible = campaigns.filter(campaign => campaignEligible(campaign, now) && matchesPromotionAudience(campaign.audience, account, purchase, now) && (!state?.campaigns?.[campaign._id] || +now - +new Date(state.campaigns[campaign._id]) >= settings.cooldownHours * 3600000));
  if (!eligible.length) return null;
  let choice = integer(0, eligible.reduce((sum, campaign) => sum + campaign.priority, 0));
  return eligible.find(campaign => (choice -= campaign.priority) < 0);
}
