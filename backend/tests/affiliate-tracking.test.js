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
const items = [{ productId: product, name: 'Purchased rose product', sku: 'ROSE', color: 'Rose', price: 250, quantity: 2 }, { productId: other, name: 'Purchased other product', sku: 'OTHER', price: 999, quantity: 1 }, { productId: product, name: 'Purchased black product', sku: 'BLACK', color: 'Black', price: 400, quantity: 1 }];
const attribution = { token: 'partner-a', productId: product, sku: 'ROSE' };
const order = (extra = {}) => ({ _id: orderId, items, affiliateAttribution: attribution, paymentMethod: 'COD', payment: false, orderStatus: 'Order Placed', productAmount: 1899, shippingCharge: 50, codCharge: 50, orderTotal: 1999, ...extra });

test('captures valid referral tokens from any landing page without requiring a matching product or variant', () => {
  const body = { febeul_ref: 'partner-a', febeul_product_id: product, febeul_sku: 'ROSE', amount: 1, affiliateTracking: { amount: 999999 } };
  assert.deepEqual(captureAffiliateAttribution(body), { token: 'partner-a' });
  assert.deepEqual(captureAffiliateAttribution({ ...body, febeul_product_id: '507f1f77bcf86cd799439099', febeul_sku: 'DIFFERENT' }), { token: 'partner-a' });
  for (const bad of [{ febeul_ref: { $ne: null } }, { febeul_ref: [] }, { febeul_ref: 'invalid token' }, { febeul_ref: '' }, { febeul_ref: 'a'.repeat(513) }]) assert.equal(captureAffiliateAttribution({ ...body, ...bad }), undefined);
  assert.equal(captureAffiliateAttribution({}, items), undefined);
  assert.deepEqual(captureAffiliateAttribution({ febeul_ref: 'partner-a' }), { token: 'partner-a' });
});

test('reports the entire purchased products subtotal and actual main product using the same ID as Shiprocket', () => {
  const saved = order();
  assert.deepEqual(affiliateTrackingFor(saved), { affiliateTracking: { token: 'partner-a', orderId, amount: 1899, item: { name: items[0].name, url: `https://shop.local.test/product/${product}` } } });
  const shipment = buildShiprocketOrderPayload({ ...saved, userId: { email: 'customer@test.example' }, address: { name: 'Test', street: 'Road', city: 'Delhi', state: 'Delhi', zipcode: '110001', phone: '9999999999' }, date: Date.now() }, 'COD');
  assert.equal(affiliateTrackingFor(saved).affiliateTracking.orderId, String(shipment._id));
  for (const savedAttribution of [{ token: 'partner-a' }, { token: 'partner-a', productId: other, color: 'Not purchased' }]) {
    assert.equal(affiliateTrackingFor(order({ affiliateAttribution: savedAttribution })).affiliateTracking.amount, 1899);
  }
  const anotherPurchase = affiliateTrackingFor(order({ items: [items[1]], productAmount: 999999, couponDiscount: 100, giftWrap: { price: 100, message: 'Private gift note' } })).affiliateTracking;
  assert.equal(anotherPurchase.amount, 999);
  assert.deepEqual(anotherPurchase.item, { name: items[1].name, url: `https://shop.local.test/product/${other}` });
});

test('unpaid, failed, cancelled and ordinary orders expose no conversion', () => {
  for (const method of ['Razorpay', 'Stripe']) {
    assert.deepEqual(affiliateTrackingFor(order({ paymentMethod: method })), {});
    assert.equal(affiliateTrackingFor(order({ paymentMethod: method, payment: true })).affiliateTracking.amount, 1899);
  }
  for (const extra of [{ affiliateAttribution: undefined }, { orderStatus: 'Cancelled' }, { orderStatus: 'Failed' }, { orderStatus: 'Returned' }, { orderStatus: 'Refunded' }, { isCancelled: true }, { items: [] }, { items: [{ ...items[0], price: NaN }] }]) assert.deepEqual(affiliateTrackingFor(order(extra)), {});
});

test('purchased product metadata uses public storefront URLs, including Luxe, without leaking configured URL parameters', () => {
  const previous = process.env.STOREFRONT_URL;
  try {
    process.env.STOREFRONT_URL = 'https://shop.local.test/internal?token=not-for-partners';
    const populated = order({ items: [{ ...items[1], productId: { _id: other } }] });
    assert.deepEqual(affiliateTrackingFor(populated).affiliateTracking.item, { name: items[1].name, url: `https://shop.local.test/product/${other}` });
    const membership = order({ items: [{ ...items[0], name: 'Febeul Luxe Membership', sku: 'LUXE-MEMBERSHIP' }] });
    assert.deepEqual(affiliateTrackingFor(membership).affiliateTracking.item, { name: 'Febeul Luxe Membership', url: 'https://shop.local.test/luxe' });
    process.env.STOREFRONT_URL = 'invalid-url';
    assert.equal(affiliateTrackingFor(populated).affiliateTracking.item.url, `https://www.febeul.com/product/${other}`);
  } finally {
    if (previous === undefined) delete process.env.STOREFRONT_URL;
    else process.env.STOREFRONT_URL = previous;
  }
});

test('order schema preserves an optional referral snapshot without changing existing orders', async () => {
  const base = { ...order(), userId: new mongoose.Types.ObjectId(), address: {}, date: Date.now(), items: [{ ...items[0], name: 'Local product', image: 'test.png' }] };
  const saved = new orderModel(base); await saved.validate();
  assert.equal(saved.affiliateAttribution.token, 'partner-a');
  assert.equal(affiliateTrackingFor(saved).affiliateTracking.amount, 500);
  assert.deepEqual(affiliateTrackingFor(saved).affiliateTracking.item, { name: 'Local product', url: `https://shop.local.test/product/${product}` });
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
  assert.equal(result.affiliateTracking.orderId, String(saved._id)); assert.equal(result.affiliateTracking.amount, 1400);
  assert.deepEqual(result.affiliateTracking.item, { name: 'Local product', url: `https://shop.local.test/product/${catalog._id}` });
  assert.equal(saved.productAmount, 1400); assert.equal(saved.orderTotal, 1450); assert.equal(saved.codCharge, 50);
  assert.equal(saved.affiliateAttribution.token, 'partner-a'); assert.equal(saved.shiprocket.srOrderId, '123');
  assert.equal((await productModel.findById(catalog._id)).variations[0].sizes[0].stock, 18);
  assert.deepEqual((await userModel.findById(user._id)).cartData, []);
});

test('ordinary orders and invalid referral tokens keep their existing success response and pricing', async () => {
  for (const extra of [{ febeul_ref: undefined, febeul_product_id: undefined }, { febeul_ref: {} }, { febeul_ref: 'invalid token' }]) {
    const result = await request('place', { ...payload(), ...extra });
    assert.equal(result.success, true); assert.equal(result.affiliateTracking, undefined); assert.equal(result.order.orderTotal, 1450);
  }
});

test('generic referral links and links to products not in the order report the full purchased subtotal', async () => {
  for (const extra of [{ febeul_product_id: undefined, febeul_sku: undefined }, { febeul_product_id: other, febeul_sku: 'NOT-IN-CART' }]) {
    const result = await request('place', { ...payload(), ...extra, productName: 'Untrusted product name', productUrl: 'https://untrusted.example' });
    assert.equal(result.success, true);
    assert.deepEqual(result.affiliateTracking, { token: 'partner-a', orderId: result.order._id, amount: 1400, item: { name: 'Local product', url: `https://shop.local.test/product/${catalog._id}` } });
    const saved = await orderModel.findById(result.order._id);
    assert.deepEqual(saved.affiliateAttribution.toObject(), { token: 'partner-a' });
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
  assert.deepEqual(success.affiliateTracking, { token: 'partner-a', orderId: String(saved._id), amount: 1400, item: { name: 'Local product', url: `https://shop.local.test/product/${catalog._id}` } });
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
  assert.deepEqual(success.affiliateTracking, { token: 'partner-a', orderId: String(saved._id), amount: 1400, item: { name: 'Local product', url: `https://shop.local.test/product/${catalog._id}` } });
  assert.deepEqual((await request('verifyStripe', verification)).affiliateTracking, success.affiliateTracking);
});
