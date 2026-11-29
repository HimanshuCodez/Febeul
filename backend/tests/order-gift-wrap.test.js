import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { inflateSync } from 'node:zlib';
import express from 'express';
import mongoose from 'mongoose';
import nock from 'nock';
import { Sessions } from '../node_modules/stripe/esm/resources/Checkout/Sessions.js';
import { MongoMemoryServer } from 'mongodb-memory-server';
import userModel from '../models/userModel.js';
import productModel from '../models/productModel.js';
import giftWrapModel from '../models/giftWrapModel.js';
import orderModel from '../models/orderModel.js';
import cartRouter from '../routes/cartRoute.js';
import { userToken } from '../utils/authTokens.js';
import { getOrderGiftWrap } from '../../shared/giftWrap.js';
import { getDefaultOrderEmailContent, renderOrderEmail } from '../utils/orderEmailTemplate.js';
import { buildInvoicePDF } from '../templates/invoiceGenerator.js';

// Disposable database and intercepted providers; never load production configuration.
Object.assign(process.env, { JWT_SECRET: 'local-gift-wrap-tests', STRIPE_SECRET_KEY: 'sk_test_local', RAZORPAY_KEY_ID: 'rzp_test_local', RAZORPAY_KEY_SECRET: 'local-gift-wrap-secret', RESEND_API_KEY: 're_local', ANALYTICS_ENABLED: 'false', FRONTEND_URL: 'http://localhost:5173' });
const { default: orderRouter } = await import('../routes/orderRoute.js');
let database, server, base, user, token, product, wrap, messages;
const message = 'Happy birthday!\nWith love, A & B <3';
const address = { name: 'Gift buyer', email: 'buyer@gift.test', address: '12 Test Road', city: 'Delhi', state: 'Delhi', country: 'India', zip: '110001', phone: '9999999999' };
const request = async (path, body) => {
  const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { token, origin: process.env.FRONTEND_URL, 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
};
const payload = () => ({ address, items: [{ productId: String(product._id), color: 'Rose', size: 'M', quantity: 1 }], giftWrap: { _id: String(wrap._id), name: 'Forged name', price: -999, isComplimentary: true, message } });
const waitForEmail = async () => {
  for (let count = 0; count < 100 && !messages.length; count++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(messages.length, 1);
  return messages[0];
};
before(async () => {
  nock.disableNetConnect(); nock.enableNetConnect(/127\.0\.0\.1/);
  database = await MongoMemoryServer.create();
  await mongoose.connect(database.getUri(), { dbName: 'order-gift-wrap-tests' });
  const app = express(); app.use(express.json()); app.use('/api/cart', cartRouter); app.use('/api/order', orderRouter);
  server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(async () => {
  nock.cleanAll(); messages = [];
  nock('https://api.resend.com').persist().post('/emails').reply((_uri, body) => { messages.push(body); return [200, { id: 'local-email' }]; });
  nock('https://apiv2.shiprocket.in').persist().post('/v1/external/auth/login').reply(401, { message: 'Courier disabled in this local test' });
  await Promise.all(Object.values(mongoose.connection.collections).map(collection => collection.deleteMany({})));
  user = await userModel.create({ email: address.email, name: address.name }); token = userToken(user);
  product = await productModel.create({ name: 'Rose set', description: 'Local test product', category: 'Test', date: Date.now(), variations: [{ color: 'Rose', sku: 'GIFT-ROSE', images: ['https://example.test/product.png'], sizes: [{ size: 'M', price: 500, stock: 20 }] }] });
  wrap = await giftWrapModel.create({ name: 'Rose gift box', image: 'https://example.test/wrap.png', price: 35 });
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect(); await database?.stop(); nock.cleanAll(); nock.enableNetConnect();
});

test('cart gift-wrap messages survive reload, edits and removal, with catalogue prices', async () => {
  const added = await request('/api/cart/add-giftwrap', { giftWrapId: String(wrap._id), message, price: 0 });
  assert.equal(added.data.success, true);
  assert.equal(added.data.giftWrap.message, message);
  assert.equal(added.data.giftWrap.price, 35);
  const reloaded = await request('/api/cart/get');
  assert.equal(reloaded.data.giftWrap.message, message);
  assert.equal(reloaded.data.giftWrap.usersWhoUsed, undefined);
  await request('/api/cart/remove-giftwrap', {});
  assert.equal((await request('/api/cart/get')).data.giftWrap, null);
  assert.equal((await userModel.findById(user._id)).giftWrapMessage, '');
});

test('invalid gift-wrap IDs and messages cannot replace a saved selection', async () => {
  await request('/api/cart/add-giftwrap', { giftWrapId: String(wrap._id), message });
  for (const body of [{ giftWrapId: 'bad' }, { giftWrapId: String(new mongoose.Types.ObjectId()) }, { giftWrapId: String(wrap._id), message: 'x'.repeat(201) }, { giftWrapId: String(wrap._id), message: {} }]) assert.equal((await request('/api/cart/add-giftwrap', body)).status, 400);
  assert.equal((await request('/api/cart/get')).data.giftWrap.message, message);
});

for (const method of ['place', 'razorpay', 'stripe']) for (const membership of ['regular', 'luxe', 'exhausted']) {
  test(`${method}: ${membership} order preserves wrap/message and records the actual gift-wrap charge`, async t => {
    const member = membership !== 'regular', free = membership === 'luxe';
    await userModel.updateOne({ _id: user._id }, { $set: { isLuxeMember: member, luxeMembershipExpires: new Date(Date.now() + 86400000), giftWrapsLeft: free ? 2 : 0, giftWrap: wrap._id, giftWrapMessage: message } });
    const total = 500 + (free ? 0 : 35) + (method === 'place' && !member ? 50 : 0);
    if (method === 'razorpay') nock('https://api.razorpay.com').post('/v1/orders', body => body.amount === total * 100).reply(200, { id: 'order_local_gift', amount: total * 100, currency: 'INR' });
    if (method === 'stripe') t.mock.method(Sessions.prototype, 'create', async options => {
      assert.equal(options.line_items[0].price_data.unit_amount, total * 100);
      return { id: 'cs_local_gift', url: 'https://checkout.example.test/local' };
    });
    const result = await request('/api/order/' + method, payload());
    assert.equal(result.data.success, true, result.data.message);
    const order = await orderModel.findOne();
    assert.equal(String(order.giftWrap._id), String(wrap._id));
    assert.equal(order.giftWrap.name, wrap.name);
    assert.equal(order.giftWrap.message, message);
    assert.equal(order.giftWrap.price, free ? 0 : 35);
    assert.equal(order.giftWrap.isComplimentary, free);
    assert.equal(order.isLuxeMemberAtTimeOfOrder, member);
    assert.equal(order.orderTotal, total);
    assert.equal((await userModel.findById(user._id)).giftWrapsLeft, free ? (method === 'place' ? 1 : 2) : 0);
    if (method === 'place') {
      const email = await waitForEmail();
      assert.ok(email.html.includes('Gift Wrap (Rose gift box)'));
      assert.ok(email.html.includes('A &amp; B &lt;3'));
      assert.ok(email.html.includes(free ? 'Free for Luxe member' : '₹35.00'));
      assert.equal((await userModel.findById(user._id)).giftWrap, null);
    }
  });
}

for (const method of ['razorpay', 'stripe']) test(`${method}: verified payment retains the gift message, spends one free wrap and clears the cart selection`, async t => {
  await userModel.updateOne({ _id: user._id }, { $set: { isLuxeMember: true, luxeMembershipExpires: new Date(Date.now() + 86400000), giftWrapsLeft: 2, giftWrap: wrap._id, giftWrapMessage: message } });
  if (method === 'razorpay') nock('https://api.razorpay.com').post('/v1/orders').reply(200, { id: 'order_local_gift', amount: 50000, currency: 'INR' });
  else t.mock.method(Sessions.prototype, 'create', async () => ({ id: 'cs_local_gift', url: 'https://checkout.example.test/local' }));
  assert.equal((await request('/api/order/' + method, payload())).data.success, true);
  const order = await orderModel.findOne();
  let proof;
  if (method === 'razorpay') {
    nock('https://api.razorpay.com').get('/v1/orders/order_local_gift').reply(200, { id: 'order_local_gift', receipt: String(order._id), status: 'paid', currency: 'INR', amount_paid: 50000 });
    nock('https://api.razorpay.com').get('/v1/payments/pay_local_gift').reply(200, { id: 'pay_local_gift', order_id: 'order_local_gift', status: 'captured', currency: 'INR', amount: 50000 });
    proof = { razorpay_order_id: 'order_local_gift', razorpay_payment_id: 'pay_local_gift', razorpay_signature: createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update('order_local_gift|pay_local_gift').digest('hex') };
  } else {
    t.mock.method(Sessions.prototype, 'retrieve', async () => ({ id: 'cs_local_gift', client_reference_id: String(order._id), payment_status: 'paid', currency: 'inr', amount_total: 50000, payment_intent: 'pi_local_gift' }));
    proof = { orderId: String(order._id), success: 'true' };
  }
  const verified = await request('/api/order/' + (method === 'stripe' ? 'verifyStripe' : 'verifyRazorpay'), proof);
  assert.equal(verified.data.success, true, verified.data.message);
  await waitForEmail();
  const saved = await orderModel.findById(order._id), buyer = await userModel.findById(user._id);
  assert.equal(saved.giftWrap.message, message);
  assert.equal(buyer.giftWrapsLeft, 1);
  assert.equal(buyer.giftWrap, null);
  assert.equal(buyer.giftWrapMessage, '');
  assert.equal((await giftWrapModel.findById(wrap._id)).usersWhoUsed.length, 1);
});

const invoice = order => new Promise((resolve, reject) => {
  const stream = new PassThrough(), chunks = [];
  stream.setHeader = () => {};
  stream.status = () => ({ json: value => reject(new Error(value.message)) });
  stream.on('data', chunk => chunks.push(chunk)); stream.on('error', reject);
  stream.on('end', () => resolve(Buffer.concat(chunks)));
  buildInvoicePDF(order, stream);
});
// Read actual PDF content streams; PDFKit uses hex strings for its Helvetica text.
const pdfText = buffer => {
  const source = buffer.toString('latin1'), texts = [];
  for (const start of source.matchAll(/stream\r?\n/g)) {
    const end = source.indexOf('\nendstream', start.index + start[0].length);
    try {
      const content = inflateSync(buffer.subarray(start.index + start[0].length, end)).toString('latin1');
      for (const row of content.matchAll(/\[([^\]]*)\]\s*TJ/g)) texts.push([...row[1].matchAll(/<([a-f\d]+)>/gi)].map(match => Buffer.from(match[1], 'hex').toString('latin1')).join(''));
    } catch { /* Image streams are not PDF text. */ }
  }
  return texts.join('\n');
};
for (const free of [true, false]) test(`invoice and confirmation email show ${free ? 'the Luxe benefit' : 'the charged price'} below subtotal, with the gift message`, async () => {
  const order = { _id: new mongoose.Types.ObjectId(), invoiceNumber: 1, date: Date.now(), address, userId: { name: 'Gift buyer', isLuxeMember: !free }, items: [{ name: 'Rose set', price: 500, quantity: 1 }], orderTotal: free ? 500 : 535, shippingCharge: 0, paymentMethod: 'Razorpay', payment: true, isLuxeMemberAtTimeOfOrder: free, giftWrap: { name: 'Rose gift box', image: wrap.image, price: free ? 0 : 35, isComplimentary: free, message } };
  const pdf = await invoice(order);
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  const text = pdfText(pdf);
  assert.ok(text.includes('Style: Rose gift box'), text);
  assert.ok(text.includes('Happy birthday!'), text);
  assert.match(text, free ? /Subtotal:\s*INR 500.00\s*Gift Wrap:\s*Free for Luxe member/ : /Subtotal:\s*INR 500.00\s*Gift Wrap:\s*INR 35.00/);
  const email = renderOrderEmail(getDefaultOrderEmailContent(), order).html;
  const subtotalIndex = email.indexOf('Subtotal');
  assert.ok(subtotalIndex < email.indexOf('Gift Wrap (Rose gift box)'));
  assert.ok(email.indexOf('Gift Wrap (Rose gift box)') < email.indexOf('Shipping', subtotalIndex));
  assert.ok(email.includes('A &amp; B &lt;3'));
  assert.ok(email.includes(free ? 'Free for Luxe member' : '₹35.00'));
});

test('orders without a gift wrap do not gain a free-wrap row from schema defaults', () => {
  const order = new orderModel({ userId: user._id, orderTotal: 500, date: Date.now(), address, items: [{ name: 'Rose set', price: 500, quantity: 1 }], paymentMethod: 'COD' });
  assert.equal(getOrderGiftWrap(order), null);
  assert.ok(!renderOrderEmail(getDefaultOrderEmailContent(), order).html.includes('Gift Wrap ('));
});
