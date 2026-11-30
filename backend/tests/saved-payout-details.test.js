import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import nock from 'nock';
import { MongoMemoryServer } from 'mongodb-memory-server';
import userModel from '../models/userModel.js';
import orderModel from '../models/orderModel.js';
import { userToken } from '../utils/authTokens.js';

Object.assign(process.env, { JWT_SECRET: 'saved-payout-tests-only-secret', RESEND_API_KEY: 're_local', NODE_ENV: 'test' });
const { default: userRouter } = await import('../routes/userRoute.js');
const bank = { type: 'bank', accountHolderName: 'Test Buyer', bankName: 'HDFC Bank', accountNumber: '123456789012', confirmAccountNumber: '123456789012', ifsc: 'hdfc0001234' };
const upi = { type: 'upi', upiId: 'buyer@upi' };
let server, database, base, buyer, other, token;
const request = async (path, body, auth = token) => {
  const response = await fetch(base + '/api/user' + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { token: auth } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
};
const save = (body, auth) => request('/payout-details/save', body, auth);
const profile = async () => (await request('/profile')).data.user;

before(async () => {
  nock.disableNetConnect(); nock.enableNetConnect(/127\.0\.0\.1/);
  database = await MongoMemoryServer.create(); await mongoose.connect(database.getUri(), { dbName: 'saved-payout-details-tests' });
  const app = express(); app.use(express.json()); app.use('/api/user', userRouter);
  server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(async () => {
  await Promise.all([userModel.deleteMany({}), orderModel.deleteMany({})]);
  [buyer, other] = await userModel.create([{ name: 'Test Buyer', email: 'buyer@saved.test' }, { name: 'Other Buyer', email: 'other@saved.test' }]);
  token = userToken(buyer);
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect(); await database?.stop(); nock.cleanAll(); nock.enableNetConnect();
});

test('bank and UPI persist together, normalize input, and appear in the authenticated profile', async () => {
  assert.equal((await save(upi)).data.success, true);
  const result = await save({ ...bank, accountHolderName: ' Test Buyer ', bankName: ' HDFC Bank ' });
  assert.equal(result.data.success, true, result.data.message);
  assert.equal(result.data.payoutDetails.upiDetails.upiId, upi.upiId);
  assert.equal(result.data.payoutDetails.bankAccount.ifsc, 'HDFC0001234');
  assert.equal(result.data.payoutDetails.bankAccount.accountHolderName, 'Test Buyer');
  assert.equal(result.data.payoutDetails.bankAccount.confirmAccountNumber, undefined);
  const user = await profile();
  assert.equal(user.bankAccount.accountNumber, bank.accountNumber);
  assert.equal(user.upiDetails.upiId, upi.upiId);
  assert.ok(user.upiDetails.addedAt); assert.ok(user.bankAccount.addedAt);
  assert.equal(user.password, undefined);
});

test('updating or removing one saved method preserves the other', async () => {
  await save(bank); await save(upi);
  const updated = await save({ type: 'upi', upiId: ' newbuyer@bank ' });
  assert.equal(updated.data.payoutDetails.upiDetails.upiId, 'newbuyer@bank');
  assert.equal(updated.data.payoutDetails.bankAccount.accountNumber, bank.accountNumber);
  let result = await request('/payout-details/remove', { type: 'bank' });
  assert.equal(result.data.payoutDetails.bankAccount, null);
  assert.equal(result.data.payoutDetails.upiDetails.upiId, 'newbuyer@bank');
  result = await request('/bank-account/add', bank);
  assert.equal(result.data.success, true);
  assert.equal((await profile()).upiDetails.upiId, 'newbuyer@bank');
  result = await request('/payout-details/remove', { type: 'upi' });
  assert.equal(result.data.payoutDetails.upiDetails, null);
  assert.equal(result.data.payoutDetails.bankAccount.accountNumber, bank.accountNumber);
  assert.equal((await request('/bank-account/remove', {})).data.success, true);
  assert.equal((await profile()).bankAccount?.accountNumber, undefined);
});

test('invalid bank and UPI details cannot overwrite saved recipients', async () => {
  await save(bank); await save(upi);
  const invalid = [{ ...bank, confirmAccountNumber: '999999999' }, { ...bank, accountNumber: 'letters' }, { ...bank, ifsc: 'INVALID' }, { ...bank, bankName: '' }, { ...bank, accountHolderName: {} }, { ...bank, bankName: 'x'.repeat(161) }, { ...upi, upiId: 'no-at-sign' }, { ...upi, upiId: {} }, { ...upi, upiId: 'x'.repeat(101) + '@upi' }, { type: 'wallet' }, {}];
  for (const body of invalid) {
    const result = await save(body);
    assert.equal(result.status, 400, JSON.stringify(body)); assert.equal(result.data.success, false);
  }
  assert.equal((await request('/payout-details/remove', { type: 'wallet' })).status, 400);
  const user = await profile();
  assert.equal(user.bankAccount.accountNumber, bank.accountNumber); assert.equal(user.upiDetails.upiId, upi.upiId);
});

test('saved recipients belong to the authenticated account, regardless of supplied user IDs', async () => {
  assert.equal((await save(bank, null)).status, 401);
  assert.equal((await request('/payout-details/remove', { type: 'bank' }, null)).status, 401);
  await save({ ...bank, userId: String(other._id) });
  await save({ ...upi, userId: String(other._id) });
  assert.equal((await userModel.findById(other._id).select('+upiDetails')).upiDetails, undefined);
  assert.equal((await userModel.findById(other._id)).bankAccount?.accountNumber, undefined);
  assert.equal((await profile()).bankAccount.accountNumber, bank.accountNumber);
  await save({ type: 'upi', upiId: 'other@upi' }, userToken(other));
  await request('/payout-details/remove', { type: 'upi', userId: String(other._id) });
  assert.equal((await userModel.findById(other._id).select('+upiDetails')).upiDetails.upiId, 'other@upi');
  await userModel.updateOne({ _id: buyer._id }, { $set: { isBlocked: true } });
  assert.equal((await save(upi)).status, 403);
});

test('UPI is private by default and both saved methods are excluded from the admin user list', async () => {
  await save(bank); await save(upi);
  assert.equal((await userModel.findById(buyer._id).lean()).upiDetails, undefined);
  const admin = await userModel.create({ name: 'Admin', email: 'admin@saved.test', role: 'admin' });
  const result = await request('/allusers', undefined, userToken(admin, 'admin'));
  assert.equal(result.data.success, true);
  const user = result.data.users.find(value => value._id === String(buyer._id));
  assert.equal(user.bankAccount, undefined); assert.equal(user.upiDetails, undefined);
});

test('profile edits do not change recipients already submitted with a refund request', async () => {
  await save(bank); await save(upi);
  const payout = { type: 'bank', accountHolderName: bank.accountHolderName, bankAccount: bank.accountNumber, ifsc: 'HDFC0001234', bankName: bank.bankName };
  const order = await orderModel.create({ userId: buyer._id, paymentMethod: 'COD', orderStatus: 'Delivered', orderTotal: 500, date: Date.now(), address: { name: buyer.name }, items: [{ productId: new mongoose.Types.ObjectId(), name: 'Test garment', image: 'test.png', quantity: 1, price: 500 }], refundDetails: { status: 'pending', customerPayoutDetails: payout } });
  await save({ ...bank, accountNumber: '999999999999', confirmAccountNumber: '999999999999' });
  await request('/payout-details/remove', { type: 'upi' });
  const snapshot = (await orderModel.findById(order._id)).refundDetails.customerPayoutDetails.toObject();
  assert.deepEqual(snapshot, payout);
});
