import { test, expect } from '@playwright/test';

const shop = 'http://127.0.0.1:5177';
const productId = '507f1f77bcf86cd799439011', userId = '507f1f77bcf86cd799439022', orderId = '507f1f77bcf86cd799439033';
const differentProductId = '507f1f77bcf86cd799439099';
const image = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="20" height="20"%3E%3Crect width="20" height="20" fill="pink"/%3E%3C/svg%3E';
const product = { _id: productId, name: 'Referral product', description: 'Local test', category: 'Test', variations: [{ color: 'Rose', sku: 'ROSE', images: [image], sizes: [{ size: 'M', price: 250, mrp: 300, stock: 20 }] }] };
const cart = [{ ...product, color: 'Rose', size: 'M', quantity: 2, price: 250, sku: 'ROSE' }];
const trackingFor = body => body?.febeul_ref ? { affiliateTracking: { orderId, token: body.febeul_ref, amount: 500, item: { name: product.name, url: `${shop}/product/${productId}` } } } : {};
const expectedReport = { p_tok: 'partner-a', p_oref: orderId, p_amt: 500, p_pname: product.name, p_purl: `${shop}/product/${productId}` };
async function setup(page, { failOrder = false, failPayment = false, failTracking = false, delayedTracking = false } = {}) {
  const state = { calls: [], reports: [], errors: [], creation: null, release: null };
  await page.addInitScript(() => {
    localStorage.setItem('token', 'local-affiliate-test');
    window.Razorpay = class { constructor(options) { window.paymentOptions = options; } open() { window.paymentOpened = true; } };
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  page.on('pageerror', error => state.errors.push(error.message));
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.host === 'xqbbnilrmticusvkzkkq.supabase.co') {
      state.reports.push(request.postDataJSON());
      if (delayedTracking) await new Promise(resolve => { state.release = resolve; });
      if (failTracking) return route.abort('failed');
      return route.fulfill({ json: { ok: true } });
    }
    if (url.pathname.startsWith('/api/')) {
      let body; try { body = request.postDataJSON(); } catch { /* GET */ }
      state.calls.push({ path: url.pathname, body });
      const tracking = trackingFor(state.creation);
      if (url.pathname === '/api/analytics/config') return route.fulfill({ json: { enabled: false } });
      if (url.pathname === '/api/user/profile') return route.fulfill({ json: { success: true, user: { _id: userId, name: 'Local Buyer', email: 'buyer@local.test', addresses: [{ name: 'Local Buyer', address: 'Test Road', city: 'Delhi', state: 'Delhi', zip: '110001', country: 'India', phone: '9999999999', addressType: 'Home' }] } } });
      if (url.pathname === '/api/product/single') return route.fulfill({ json: { success: true, product } });
      if (url.pathname === '/api/product/list') return route.fulfill({ json: { success: true, products: [product] } });
      if (url.pathname === '/api/cart/get') return route.fulfill({ json: { success: true, cartItems: cart, giftWrap: null } });
      if (url.pathname === '/api/order/razorpay-key') return route.fulfill({ json: { success: true, key: 'rzp_test_local' } });
      if (url.pathname === '/api/order/place') {
        state.creation = body;
        return route.fulfill({ json: failOrder ? { success: false, message: 'Local order failure' } : { success: true, order: { _id: orderId }, ...trackingFor(body) } });
      }
      if (url.pathname === '/api/order/razorpay') { state.creation = body; return route.fulfill({ json: { success: true, order: { id: 'order_local', receipt: orderId, amount: 50000, currency: 'INR' } } }); }
      if (url.pathname === '/api/order/verifyRazorpay') return route.fulfill({ json: failPayment ? { success: false } : { success: true, ...tracking } });
      if (url.pathname === '/api/cms/siteSettings') return route.fulfill({ json: { success: true, content: { shippingThreshold: 499, shippingCharge: 50, codCharge: 50, serviceableStates: [], serviceablePincodes: [] } } });
      return route.fulfill({ json: { success: true, content: null, products: [], coupons: [], wishlist: [], reviews: [], tickets: [], messages: [], policies: [] } });
    }
    if (url.origin !== shop && url.protocol !== 'data:') return route.abort();
    return route.continue();
  });
  return state;
}
async function openCheckout(page, referral = true) {
  if (referral) {
    await page.goto(shop + (typeof referral === 'string' ? referral : `/product/${productId}?febeul_ref=partner-a&sku=ROSE`));
    await expect.poll(() => page.evaluate(() => window.febeulToken?.())).toBe('partner-a');
  }
  await page.goto(shop + '/checkout');
  await page.getByRole('button', { name: 'Use this address', exact: true }).click();
}
async function confirm(page, payment = 'cod') {
  await page.getByRole('radio', { name: payment === 'cod' ? 'Cash on Delivery' : /UPI/ }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Place Order', exact: true }).click();
}

test('COD captures a landing referral across page loads and reports the confirmed ID and amount once', async ({ page }) => {
  const state = await setup(page); await openCheckout(page); await confirm(page);
  await expect.poll(() => state.reports.length).toBe(1);
  expect(state.creation.febeul_ref).toBe('partner-a'); expect(state.creation.febeul_product_id).toBeUndefined();
  expect(state.reports[0]).toEqual(expectedReport);
  expect(state.errors).toEqual([]);
});

for (const landing of ['/?febeul_ref=partner-a', `/product/${differentProductId}?febeul_ref=partner-a&sku=NOT-PURCHASED`]) {
  test(`a referral from ${landing.startsWith('/?') ? 'the homepage' : 'another product'} reports the actual purchased product`, async ({ page }) => {
    const state = await setup(page); await openCheckout(page, landing); await confirm(page);
    await expect.poll(() => state.reports.length).toBe(1);
    expect(state.creation.febeul_ref).toBe('partner-a'); expect(state.reports[0]).toEqual(expectedReport);
    expect(state.errors).toEqual([]);
  });
}

for (const [name, referral, failOrder] of [['ordinary successful orders', false, false], ['failed referred orders', true, true]]) {
  test(name + ' do not report a conversion', async ({ page }) => {
    const state = await setup(page, { failOrder }); await openCheckout(page, referral); await confirm(page);
    await expect.poll(() => state.calls.some(call => call.path === '/api/order/place')).toBe(true);
    expect(state.creation.febeul_ref).toBe(referral ? 'partner-a' : undefined);
    expect(state.reports).toEqual([]); expect(state.errors).toEqual([]);
  });
}

test('prepaid conversion waits for verified payment and retains the original referral after another visit', async ({ page }) => {
  const state = await setup(page); await openCheckout(page); await confirm(page, 'card');
  await expect.poll(() => page.evaluate(() => window.paymentOpened)).toBe(true);
  expect(state.reports).toEqual([]);
  await page.evaluate(() => window.febeulCapture(window.location.origin + '/?febeul_ref=later-partner'));
  await page.evaluate(() => window.paymentOptions.handler({ razorpay_order_id: 'order_local', razorpay_payment_id: 'pay_local', razorpay_signature: 'local-proof' }));
  await expect.poll(() => state.reports.length).toBe(1);
  expect(state.reports[0]).toEqual(expectedReport); expect(state.errors).toEqual([]);
});

test('failed prepaid verification and cart activity never report', async ({ page }) => {
  const state = await setup(page, { failPayment: true }); await openCheckout(page);
  expect(state.reports).toEqual([]); await confirm(page, 'card');
  await expect.poll(() => page.evaluate(() => window.paymentOpened)).toBe(true);
  await page.evaluate(() => window.paymentOptions.handler({ razorpay_order_id: 'order_local', razorpay_payment_id: 'pay_local', razorpay_signature: 'local-proof' }));
  expect(state.reports).toEqual([]); expect(state.errors).toEqual([]);
});

test('slow partner reporting cannot delay the checkout success screen', async ({ page }) => {
  const state = await setup(page, { delayedTracking: true }); await openCheckout(page); await confirm(page);
  try {
    await expect.poll(() => state.reports.length).toBe(1);
    await expect(page.getByText('Order Placed!', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('febeul_sent'))).toBeNull();
  } finally { state.release?.(); }
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('febeul_sent') || '[]').length)).toBe(1);
  expect(state.errors).toEqual([]);
});

test('client-side route changes capture a new referral without reloading the app', async ({ page }) => {
  const state = await setup(page); await openCheckout(page, false);
  await page.evaluate(productId => { history.pushState({}, '', '/product/' + productId + '?febeul_ref=spa-partner&sku=ROSE'); dispatchEvent(new PopStateEvent('popstate')); }, productId);
  await expect.poll(() => page.evaluate(() => window.febeulToken?.())).toBe('spa-partner');
  expect(state.reports).toEqual([]); expect(state.errors).toEqual([]);
});
