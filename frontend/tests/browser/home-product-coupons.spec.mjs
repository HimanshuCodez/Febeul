import { test, expect } from '@playwright/test';

const shop = 'http://127.0.0.1:5177';
const id = '650000000000000000000001';
const image = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="160" height="200"%3E%3Crect width="160" height="200" fill="pink"/%3E%3C/svg%3E';
const product = { _id: id, name: 'Satin coupon preview', category: 'Lingerie', variations: [
  { color: 'Rose', sku: 'STYLE-ROSE', images: [image], sizes: [{ size: 'S', price: 500, mrp: 900, stock: 10 }] },
  { color: 'Black', sku: 'STYLE-BLACK', images: [image], sizes: [{ size: 'S', price: 800, mrp: 1000, stock: 10 }] },
] };
const customer = { _id: '650000000000000000000002', email: 'shopper@example.test', name: 'Shopper', addresses: [], isLuxeMember: false };
const offer = (code, extra = {}) => ({ code, _id: code, isActive: true, expiryDate: '2099-12-31', userType: 'normal', discountType: 'percentage', discountValue: 20, applicableSKUs: ['STYLE-ROSE'], ...extra });
const coupons = [offer('ROSE20'), offer('ROSEFIX', { discountType: 'fixed', discountValue: 25 }), offer('CODPAY', { offerType: 'cod', minOrderAmount: 1200, minQuantity: 2 }), offer('PREPAID', { offerType: 'prepaid' }), offer('BLACK20', { applicableSKUs: ['STYLE-BLACK'] }), offer('UNRELATED', { applicableSKUs: ['UNRELATED-SKU'] }), offer('MEMBERSHIP', { userType: 'membership' }), offer('EXPIRED', { expiryDate: '2020-01-01' }), offer('INACTIVE', { isActive: false }), offer('LUXE', { userType: 'luxe' }), offer('PRIVATE', { specificUsers: [customer.email] })];

async function fixture(page, { signedIn = false, user = customer } = {}) {
  const state = { user, couponRequests: [], errors: [], holdPublic: false, releasePublic: null };
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (signedIn) await page.addInitScript(() => localStorage.setItem('token', 'local-coupon-preview'));
  page.on('pageerror', error => state.errors.push(error.message));
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname === '/coupon-preview/reel.mp4') return route.fulfill({ contentType: 'video/mp4', body: '' });
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/user/profile') return route.fulfill({ json: { success: true, user: state.user } });
      if (url.pathname === '/api/cms/black_banner') return route.fulfill({ json: { success: true, content: { backgroundColor: '#272525', productRailTextColor: '#ef4444', shows: [{ title: 'Reel coupon preview', desktopVideo: '/coupon-preview/reel.mp4' }] } } });
      if (url.pathname === '/api/cms/luxePopup') return route.fulfill({ json: { success: true, content: { enabled: false } } });
      if (url.pathname === '/api/product/bestsellers' || url.pathname === '/api/product/list') return route.fulfill({ json: { success: true, products: url.searchParams.has('isLuxePrive') ? [] : [product] } });
      if (url.pathname === '/api/coupon/active' || url.pathname === '/api/coupon/all') {
        const privateRequest = url.pathname.endsWith('/all');
        state.couponRequests.push({ path: url.pathname, token: req.headers().token });
        if (!privateRequest && state.holdPublic) await new Promise(resolve => { state.releasePublic = resolve; });
        const visible = coupons.filter(coupon => !coupon.specificUsers?.length || (privateRequest && coupon.specificUsers.includes(state.user.email)));
        return route.fulfill({ json: { success: true, coupons: visible.map(coupon => { const result = { ...coupon }; delete result.specificUsers; return result; }) } });
      }
      return route.fulfill({ json: { success: true, enabled: false, content: null, products: [], coupons: [], reviews: [], policies: [], wishlist: [], cartItems: [], messages: [], tickets: [] } });
    }
    return url.origin === shop || url.protocol === 'data:' ? route.continue() : route.abort();
  });
  return state;
}

const section = (page, name) => page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) });
const productCard = (page, name) => section(page, name).getByRole('heading', { name: product.name, exact: true }).locator('../../../..');
const reel = page => section(page, 'Reel coupon preview');
const reelCard = (page, mobile) => mobile
  ? page.getByRole('heading', { name: 'Shop This Look', exact: true }).locator('..').locator(`a[href="/product/${id}"]`).first()
  : reel(page).getByRole('button', { name: 'Add to Cart', exact: true }).locator('..');
const offers = card => card.getByRole('list', { name: 'Available coupons', exact: true });

async function loadShoppingSections(page) {
  for (const name of ['Live shopping', 'Trending products', 'Bestselling products']) {
    await page.getByRole('region', { name, exact: true }).scrollIntoViewIfNeeded();
    if (name === 'Live shopping') await expect(page.getByRole('heading', { name: 'Reel coupon preview', exact: true })).toBeVisible();
    else await expect(page.getByRole('heading', { name: product.name, exact: true }).first()).toBeVisible();
  }
}

for (const width of [390, 1024]) {
  test(`reel, Best Sellers and Trending show matching coupon codes and conditions at ${width}px`, async ({ page }) => {
    const state = await fixture(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(shop);
    await loadShoppingSections(page);
    for (const card of [reelCard(page, width < 768), productCard(page, 'Trendings'), productCard(page, 'Our Best Seller')]) {
      const list = offers(card);
      await list.scrollIntoViewIfNeeded();
      for (const code of ['ROSE20', 'ROSEFIX', 'CODPAY', 'PREPAID']) await expect(list.getByText(code, { exact: true })).toBeVisible();
      await expect(list.getByText('Min. ₹1,200 · Min. 2 items · COD only', { exact: true })).toBeVisible();
      await expect(list.getByText('Prepaid only', { exact: true })).toBeVisible();
      for (const code of ['BLACK20', 'UNRELATED', 'MEMBERSHIP', 'EXPIRED', 'INACTIVE', 'LUXE', 'PRIVATE']) await expect(list.getByText(code, { exact: true })).toHaveCount(0);
    }
    expect(state.couponRequests).toEqual([{ path: '/api/coupon/active', token: undefined }]);
    expect(state.errors).toEqual([]);
    await reelCard(page, width < 768).screenshot({ path: test.info().outputPath(`reel-coupons-${width}.png`) });
  });
}

test('Best Seller coupon codes follow its selected variation independently of Trending and the reel', async ({ page }) => {
  const state = await fixture(page);
  await page.goto(shop);
  await loadShoppingSections(page);
  const best = productCard(page, 'Our Best Seller');
  await best.getByRole('button', { name: 'Select Black', exact: true }).click();
  await expect(offers(best).getByText('BLACK20', { exact: true })).toBeVisible();
  await expect(offers(best).getByText('ROSE20', { exact: true })).toHaveCount(0);
  await expect(offers(productCard(page, 'Trendings')).getByText('ROSE20', { exact: true })).toBeVisible();
  await expect(offers(reelCard(page, false)).getByText('ROSE20', { exact: true })).toBeVisible();
  expect(state.couponRequests).toHaveLength(1);
  expect(state.errors).toEqual([]);
});

test('eligible members receive their Luxe and personal coupons through the authenticated endpoint', async ({ page }) => {
  const state = await fixture(page, { signedIn: true, user: { ...customer, isLuxeMember: true, luxeMembershipExpires: '2099-12-31' } });
  await page.goto(shop);
  await loadShoppingSections(page);
  for (const card of [reelCard(page, false), productCard(page, 'Trendings'), productCard(page, 'Our Best Seller')]) {
    await expect(offers(card).getByText('LUXE', { exact: true })).toBeVisible();
    await expect(offers(card).getByText('PRIVATE', { exact: true })).toBeVisible();
    await expect(offers(card).getByText('MEMBERSHIP', { exact: true })).toHaveCount(0);
  }
  expect(state.couponRequests).toEqual([{ path: '/api/coupon/all', token: 'local-coupon-preview' }]);
  expect(state.errors).toEqual([]);
});

test('logging out removes personal offers immediately while the public request is pending', async ({ page }) => {
  const state = await fixture(page, { signedIn: true });
  await page.goto(shop);
  await loadShoppingSections(page);
  const best = productCard(page, 'Our Best Seller');
  await expect(offers(best).getByText('PRIVATE', { exact: true })).toBeVisible();
  state.holdPublic = true;
  await page.evaluate(async () => { const { default: store } = await import('/src/store/authStore.js'); store.getState().logout(); });
  await expect.poll(() => Boolean(state.releasePublic)).toBe(true);
  await expect(best.getByText('PRIVATE', { exact: true })).toHaveCount(0);
  state.releasePublic();
  await expect(offers(best).getByText('ROSE20', { exact: true })).toBeVisible();
  await expect(best.getByText('PRIVATE', { exact: true })).toHaveCount(0);
  await expect(best.getByText('LUXE', { exact: true })).toHaveCount(0);
  expect(state.couponRequests.map(request => request.path)).toEqual(['/api/coupon/all', '/api/coupon/active']);
  expect(state.errors).toEqual([]);
});
