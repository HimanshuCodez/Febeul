import { test } from 'node:test';
import assert from 'node:assert/strict';
import { productCouponOffers } from '../src/utils/productCouponOffers.js';

const now = new Date('2026-12-17T06:00:00Z').getTime();
const offer = (code, extra = {}) => ({ code, isActive: true, expiryDate: '2099-12-31', userType: 'normal', discountType: 'percentage', discountValue: 20, applicableSKUs: [], ...extra });
const codes = (coupons, sku = 'ROSE', options = {}) => productCouponOffers(coupons, sku, { now, ...options }).map(coupon => coupon.code);
const user = { _id: 'customer-a', email: 'a@example.test' };

test('all matching product coupons appear and membership or other SKU offers do not', () => {
  const coupons = [offer('ANY'), offer('ROSE20', { applicableSKUs: ['ROSE'] }), offer('BLACK20', { applicableSKUs: ['BLACK'] }), offer('MEMBER', { userType: 'membership' })];
  assert.deepEqual(codes(coupons), ['ANY', 'ROSE20']);
  assert.deepEqual(codes(coupons, 'BLACK'), ['ANY', 'BLACK20']);
  assert.deepEqual(codes(coupons, 'rose'), ['ANY']);
  assert.deepEqual(codes(coupons, ''), []);
});

test('inactive, expired, exhausted and invalid discounts stay off cards', () => {
  const coupons = [offer('OFF', { isActive: false }), offer('OLD', { expiryDate: '2020-01-01' }), offer('UNDATED', { expiryDate: null }), offer('USED', { usageLimit: 2, usageCount: 2 }), offer('INVALID', { discountValue: 101 }), offer('ZERO', { discountValue: 0 }), offer('LIFETIME', { isLifetime: true, expiryDate: null })];
  assert.deepEqual(codes(coupons), ['LIFETIME']);
});

test('Luxe coupons require a signed-in active member', () => {
  const coupons = [offer('VIP', { userType: 'luxe' })];
  assert.deepEqual(codes(coupons), []);
  assert.deepEqual(codes(coupons, 'ROSE', { signedIn: true, user }), []);
  assert.deepEqual(codes(coupons, 'ROSE', { signedIn: true, user: { ...user, isLuxeMember: true, luxeMembershipExpires: '2020-01-01' } }), []);
  assert.deepEqual(codes(coupons, 'ROSE', { signedIn: true, user: { ...user, isLuxeMember: true, luxeMembershipExpires: '2099-12-31' } }), ['VIP']);
});

test('customer restrictions and per-user usage remain scoped to the account', () => {
  const coupons = [offer('PRIVATE', { specificUsers: [user.email] }), offer('ID', { specificUsers: [user._id] }), offer('OTHER', { specificUsers: ['someone-else'] }), offer('REDEEMED', { usageLimitPerUser: 1, usersWhoUsed: [{ userId: user._id }] })];
  assert.deepEqual(codes(coupons.slice(0, 3)), []);
  assert.deepEqual(codes(coupons, 'ROSE', { signedIn: true, user }), ['PRIVATE', 'ID']);
});

test('conditional offers show minimums and payment terms without changing the product price', () => {
  const coupons = [offer('COD', { minOrderAmount: 1200, minQuantity: 2, offerType: 'cod' }), offer('ONLINE', { discountType: 'fixed', discountValue: 50, offerType: 'prepaid' })];
  const offers = productCouponOffers(coupons, 'ROSE', { now });
  assert.deepEqual(offers, [
    { code: 'COD', discount: '20% OFF', conditions: ['Min. ₹1,200', 'Min. 2 items', 'COD only'] },
    { code: 'ONLINE', discount: '₹50 OFF', conditions: ['Prepaid only'] },
  ]);
});
