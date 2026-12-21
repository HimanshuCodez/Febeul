import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import nock from 'nock';
import { createHmac } from 'node:crypto';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { Sessions } from '../node_modules/stripe/esm/resources/Checkout/Sessions.js';
import userModel from '../models/userModel.js';
import productModel from '../models/productModel.js';
import { userToken } from '../utils/authTokens.js';
import { captureAffiliateAttribution, affiliateTrackingFor } from '../utils/affiliateTracking.js';
import orderModel from '../models/orderModel.js';
import { buildShiprocketOrderPayload } from '../utils/shiprocket.js';

const product = '507f1f77bcf86cd799439011', other = '507f1f77bcf86cd799439012', orderId = '507f1f77bcf86cd799439033';
const items = [{ productId: product, sku: 'ROSE', color: 'Rose', price: 250, quantity: 2 }, { productId: other, sku: 'OTHER', price: 999, quantity: 1 }, { productId: product, sku: 'BLACK', color: 'Black', price: 400, quantity: 1 }];
const attribution = { token: 'partner-a', productId: product, sku: 'ROSE' };
const order = (extra = {}) => ({ _id: orderId, items, affiliateAttribution: attribution, paymentMethod: 'COD', payment: false, orderStatus: 'Order Placed', productAmount: 1899, shippingCharge: 50, codCharge: 50, orderTotal: 1999, ...extra });

test('captures only valid matching product/variant attribution without trusting a client amount', () => {
  const body = { febeul_ref: 'partner-a', febeul_product_id: product, febeul_sku: 'ROSE', amount: 1, affiliateTracking: { amount: 999999 } };
  assert.deepEqual(captureAffiliateAttribution(body, items), attribution);
  assert.equal(captureAffiliateAttribution({ ...body, febeul_product_id: '507f1f77bcf86cd799439099' }, items), undefined);
  for (const bad of [{ febeul_ref: { $ne: null } }, { febeul_product_id: 'bad' }, { febeul_sku: [] }, { febeul_color: {} }, { febeul_ref: 'invalid token' }, { febeul_ref: 'a'.repeat(513) }]) assert.equal(captureAffiliateAttribution({ ...body, ...bad }, items), undefined);
  assert.equal(captureAffiliateAttribution({}, items), undefined);
  assert.equal(captureAffiliateAttribution({ febeul_ref: 'partner-a' }, items), undefined);
});

test('tracks only the referred product/variant subtotal and uses the same ID as Shiprocket', () => {
  const saved = order();
  assert.deepEqual(affiliateTrackingFor(saved), { affiliateTracking: { token: 'partner-a', orderId, amount: 500 } });
  const shipment = buildShiprocketOrderPayload({ ...saved, userId: { email: 'customer@test.example' }, address: { name: 'Test', street: 'Road', city: 'Delhi', state: 'Delhi', zipcode: '110001', phone: '9999999999' }, date: Date.now() }, 'COD');
  assert.equal(affiliateTrackingFor(saved).affiliateTracking.orderId, String(shipment._id));
  assert.equal(affiliateTrackingFor(order({ affiliateAttribution: { token: 'partner-a', productId: product } })).affiliateTracking.amount, 900);
  assert.equal(affiliateTrackingFor(order({ affiliateAttribution: { token: 'partner-a', productId: product, color: 'Black' } })).affiliateTracking.amount, 400);
});

test('unpaid, failed, cancelled, ordinary and mismatched orders expose no conversion', () => {
  for (const method of ['Razorpay', 'Stripe']) {
    assert.deepEqual(affiliateTrackingFor(order({ paymentMethod: method })), {});
    assert.equal(affiliateTrackingFor(order({ paymentMethod: method, payment: true })).affiliateTracking.amount, 500);
  }
  for (const extra of [{ affiliateAttribution: undefined }, { orderStatus: 'Cancelled' }, { orderStatus: 'Failed' }, { orderStatus: 'Returned' }, { orderStatus: 'Refunded' }, { isCancelled: true }, { items: [] }, { items: [{ ...items[0], price: NaN }] }]) assert.deepEqual(affiliateTrackingFor(order(extra)), {});
});

test('order schema preserves an optional referral snapshot without changing existing orders', async () => {
  const base = { ...order(), userId: new mongoose.Types.ObjectId(), address: {}, date: Date.now(), items: [{ ...items[0], name: 'Local product', image: 'test.png' }] };
  const saved = new orderModel(base); await saved.validate();
  assert.equal(saved.affiliateAttribution.token, 'partner-a');
  assert.equal(affiliateTrackingFor(saved).affiliateTracking.amount, 500);
  const existing = new orderModel({ ...base, affiliateAttribution: undefined });
  assert.equal(existing.toObject().affiliateAttribution, undefined);
  assert.deepEqual(affiliateTrackingFor(existing), {});
});

// Real order routes and disposable MongoDB; gateways, courier and email are mocked.
Object.assign(process.env, { JWT_SECRET: 'local-affiliate-tests', STRIPE_SECRET_KEY: 'sk_test_local', RAZORPAY_KEY_ID: 'rzp_test_local', RAZORPAY_KEY_SECRET: 'local-affiliate-secret', RESEND_API_KEY: 're_local', ANALYTICS_ENABLED: 'false', NOTIFICATIONS_ENABLED: 'false', STOREFRONT_URL: 'https://shop.local.test' });
let database, server, base, user, catalog, token;
const address = { name: 'Local buyer', address: 'Test Road', city: 'Delhi', state: 'Delhi', zip: '110001', country: 'India', phone: '9999999999' };
before(async () => {
  nock.disableNetConnect(); nock.enableNetConnect(/127\.0\.0\.1/);
  database = await MongoMemoryServer.create(); await mongoose.connect(database.getUri());
  const app = express(); app.use(express.json()); app.use('/api/order', (await import('../routes/orderRoute.js')).default);
  server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); base = 'http://127.0.0.1:' + server.address().port;
});
beforeEach(async () => {
  nock.cleanAll(); await Promise.all([orderModel.deleteMany({}), productModel.deleteMany({}), userModel.deleteMany({})]);
  user = await userModel.create({ name: 'Local buyer', email: 'buyer@affiliate.test' }); token = userToken(user);
  catalog = await productModel.create({ name: 'Local product', description: 'Test', category: 'Test', date: Date.now(), variations: [
    { color: 'Rose', sku: 'ROSE', images: ['test.png'], sizes: [{ size: 'M', price: 250, stock: 20 }] },
    { color: 'Black', sku: 'BLACK', images: ['test.png'], sizes: [{ size: 'M', price: 900, stock: 20 }] },
  ] });
  nock('https://api.resend.com').persist().post('/emails').reply(200, { id: 'local-mail' });
  nock('https://apiv2.shiprocket.in').persist().post('/v1/external/auth/login').reply(200, { token: 'local-ship-token' });
  nock('https://apiv2.shiprocket.in').persist().post('/v1/external/orders/create/adhoc').reply(200, { order_id: 123, shipment_id: 456 });
});
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); await mongoose.disconnect(); await database?.stop(); nock.cleanAll(); nock.enableNetConnect(); });
const payload = () => ({ address, amount: 1, productAmount: 999999, febeul_ref: 'partner-a', febeul_product_id: String(catalog._id), febeul_sku: 'ROSE', items: [
  { productId: String(catalog._id), color: 'Rose', size: 'M', quantity: 2, price: 1 },
  { productId: String(catalog._id), color: 'Black', size: 'M', quantity: 1, price: 1 },
] });
async function request(path, body) {
  const response = await fetch(base + '/api/order/' + path, { method: 'POST', headers: { token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return response.json();
}

test('COD succeeds with authoritative referral data while pricing, stock, cart and courier behaviour stay intact', async () => {
  const result = await request('place', payload());
  assert.equal(result.success, true);
  const saved = await orderModel.findOne();
  assert.equal(result.affiliateTracking.orderId, String(saved._id)); assert.equal(result.affiliateTracking.amount, 500);
  assert.equal(saved.productAmount, 1400); assert.equal(saved.orderTotal, 1450); assert.equal(saved.codCharge, 50);
  assert.equal(saved.affiliateAttribution.token, 'partner-a'); assert.equal(saved.shiprocket.srOrderId, '123');
  assert.equal((await productModel.findById(catalog._id)).variations[0].sizes[0].stock, 18);
  assert.deepEqual((await userModel.findById(user._id)).cartData, []);
});

test('ordinary orders and invalid metadata keep their existing success response and pricing', async () => {
  for (const extra of [{ febeul_ref: undefined, febeul_product_id: undefined }, { febeul_ref: {} }, { febeul_sku: 'NOT-IN-CART' }]) {
    const result = await request('place', { ...payload(), ...extra });
    assert.equal(result.success, true); assert.equal(result.affiliateTracking, undefined); assert.equal(result.order.orderTotal, 1450);
  }
});

test('Razorpay reports only after verified payment and uses the referral saved at creation', async () => {
  nock('https://api.razorpay.com').post('/v1/orders').reply(200, (_uri, body) => ({ ...body, id: 'order_affiliate', currency: 'INR' }));
  const created = await request('razorpay', payload()); assert.equal(created.success, true); assert.equal(created.affiliateTracking, undefined);
  const saved = await orderModel.findOne(); let paid = false;
  nock('https://api.razorpay.com').persist().get('/v1/orders/order_affiliate').reply(200, () => ({ id: 'order_affiliate', receipt: String(saved._id), amount: 140000, amount_paid: paid ? 140000 : 0, currency: 'INR', status: paid ? 'paid' : 'created' }));
  nock('https://api.razorpay.com').get('/v1/payments/payment_affiliate').reply(200, { id: 'payment_affiliate', order_id: 'order_affiliate', amount: 140000, currency: 'INR', status: 'captured' });
  const verification = { razorpay_order_id: 'order_affiliate', razorpay_payment_id: 'payment_affiliate', razorpay_signature: createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update('order_affiliate|payment_affiliate').digest('hex'), febeul_ref: 'wrong-later-referral', febeul_product_id: other };
  const failed = await request('verifyRazorpay', verification); assert.equal(failed.success, false); assert.equal(failed.affiliateTracking, undefined);
  paid = true;
  const success = await request('verifyRazorpay', verification); assert.equal(success.success, true);
  assert.deepEqual(success.affiliateTracking, { token: 'partner-a', orderId: String(saved._id), amount: 500 });
  assert.deepEqual((await request('verifyRazorpay', verification)).affiliateTracking, success.affiliateTracking);
});

test('Stripe creation and failed verification never report; paid and repeated verification retain the same order snapshot', async t => {
  t.mock.method(Sessions.prototype, 'create', async () => ({ id: 'cs_affiliate', url: 'https://checkout.local.test' }));
  const created = await request('stripe', payload()); assert.equal(created.success, true); assert.equal(created.affiliateTracking, undefined);
  const saved = await orderModel.findOne(); let paid = false;
  t.mock.method(Sessions.prototype, 'retrieve', async () => ({ id: 'cs_affiliate', client_reference_id: String(saved._id), payment_status: paid ? 'paid' : 'unpaid', amount_total: 140000, currency: 'inr', payment_intent: 'pi_local' }));
  const verification = { orderId: String(saved._id), success: 'true', febeul_ref: 'later-referral' };
  const failed = await request('verifyStripe', verification); assert.equal(failed.success, false); assert.equal(failed.affiliateTracking, undefined);
  paid = true;
  const success = await request('verifyStripe', verification); assert.equal(success.success, true);
  assert.deepEqual(success.affiliateTracking, { token: 'partner-a', orderId: String(saved._id), amount: 500 });
  assert.deepEqual((await request('verifyStripe', verification)).affiliateTracking, success.affiliateTracking);
});
