import { test, expect } from '@playwright/test';

const origin = 'http://127.0.0.1:5177';
const id = '507f1f77bcf86cd799439011';
const productPath = `/product/${id}?sku=ROSE&color=Rose`;
const imageUrl = 'https://images.example.test/product.png';
const policyImageUrl = 'https://images.example.test/policy.png';
const product = {
  _id: id, name: 'Scroll restoration satin set', category: 'PAJAMAS', fabric: 'Satin', materialComposition: '100% polyester',
  description: Array.from({ length: 80 }, (_, i) => `<p>Description line ${i + 1}. Fit notes and fabric information stay readable while returning to this product page. Detailed care information and measurements are listed here.</p>`).join(''),
  variations: [{ sku: 'ROSE', color: 'Rose', images: [imageUrl], sizes: [{ size: 'M', price: 499, mrp: 699, stock: 10 }] }],
};
const policy = { pageTitle: 'A policy to return to', content: [{ title: 'Your shopping guide', content: [
  { type: 'image', src: policyImageUrl, alt: 'Policy image with delayed dimensions' },
  ...Array.from({ length: 140 }, (_, i) => ({ type: 'paragraph', text: `Policy paragraph ${i + 1}. The original page should keep its position when you return from your cart, even if the policy response arrives later.` })),
] }] };
async function fixture(page) {
  const state = { errors: [], policyRequests: 0, productRequests: 0 };
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('token', 'local-scroll-test'));
  page.on('pageerror', error => state.errors.push(error.message));
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if ([imageUrl, policyImageUrl].includes(req.url())) {
      if (req.url() === policyImageUrl && state.imageGate) await state.imageGate;
      return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${req.url() === policyImageUrl ? 1600 : 1500}"><rect width="100%" height="100%" fill="#f9d1d1"/></svg>` });
    }
    if (url.pathname.startsWith('/api/')) {
      const reply = json => route.fulfill({ json });
      if (url.pathname === '/api/user/profile') return reply({ success: true, user: { _id: '507f1f77bcf86cd799439022', name: 'Local shopper', addresses: [], isLuxeMember: false } });
      if (url.pathname === '/api/product/single') { state.productRequests++; if (state.productGate) await state.productGate; return reply({ success: true, product }); }
      if (url.pathname === '/api/product/list') return reply({ success: true, products: url.searchParams.get('isLuxePrive') ? [] : [product] });
      if (url.pathname === '/api/policy') return reply([]);
      if (url.pathname.startsWith('/api/policy/')) { state.policyRequests++; if (state.policyGate) await state.policyGate; return reply(policy); }
      if (url.pathname === '/api/cart/get') return reply({ success: true, giftWrap: null, cartItems: [{ ...product, sku: 'ROSE', color: 'Rose', size: 'M', price: 499, quantity: 1, image: imageUrl }] });
      if (url.pathname === '/api/cms/luxePopup') return reply({ success: true, content: { enabled: false } });
      return reply({ success: true, enabled: false, content: null, products: [], coupons: [], wishlist: [], cartItems: [], reviews: [], tickets: [], messages: [] });
    }
    return url.origin === origin ? route.continue() : route.abort();
  });
  return state;
}
const y = page => page.evaluate(() => window.scrollY);
const at = async (page, target) => expect.poll(async () => Math.abs(await y(page) - target)).toBeLessThanOrEqual(2);
async function scroll(page, target) {
  await page.mouse.move(180, 450); await page.mouse.wheel(0, target - await y(page)); await at(page, target);
}
async function cart(page) {
  await page.locator('header[data-active-theme] a[href="/cart"]').click();
  await expect(page.getByRole('heading', { name: 'Shopping Cart', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: `View ${product.name}`, exact: true })).toBeVisible();
  await at(page, 0);
}
async function readyProduct(page) {
  await expect(page.getByRole('heading', { level: 1, name: product.name, exact: true })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Loading FEBEUL', exact: true })).toHaveCount(0);
}
async function settled(element) {
  await expect.poll(() => element.evaluate(node => {
    for (let current = node; current && current !== document.body; current = current.parentElement) {
      const style = getComputedStyle(current);
      if (style.opacity !== '1' || (style.transform !== 'none' && style.transform !== 'matrix(1, 0, 0, 1, 0, 0)')) return false;
    }
    return true;
  })).toBe(true);
}

for (const width of [390, 1440]) {
  test(`product -> cart -> Back waits for delayed product data and restores its position at ${width}px`, async ({ page }) => {
    const state = await fixture(page); await page.setViewportSize({ width, height: 900 });
    await page.goto(origin + productPath); await readyProduct(page);
    await scroll(page, 2300); const originalWidth = await page.evaluate(() => document.documentElement.clientWidth);
    await cart(page);
    let release; state.productGate = new Promise(resolve => { release = resolve; });
    const requests = state.productRequests;
    try {
      await page.goBack(); await expect.poll(() => state.productRequests).toBeGreaterThan(requests);
      release(); await readyProduct(page); await at(page, 2300);
      expect(await page.evaluate(() => document.documentElement.clientWidth)).toBe(originalWidth);
      await page.reload(); await readyProduct(page); await at(page, 2300);
    } finally { release(); }
    expect(state.errors).toEqual([]);
  });

  test(`policy -> cart -> Back restores after delayed text and image layout at ${width}px`, async ({ page }) => {
    const state = await fixture(page); await page.setViewportSize({ width, height: 900 });
    const path = width === 390 ? '/ReturnRefund' : '/DataPrivacy';
    await page.goto(origin + path);
    await expect(page.getByRole('img', { name: 'Policy image with delayed dimensions' })).toBeVisible();
    await scroll(page, 6200);
    const marker = page.getByText(policy.content[0].content[21].text, { exact: true });
    await settled(marker);
    const before = (await marker.boundingBox()).y;
    await cart(page);
    let releasePolicy, releaseImage;
    state.policyGate = new Promise(resolve => { releasePolicy = resolve; });
    state.imageGate = new Promise(resolve => { releaseImage = resolve; });
    const requests = state.policyRequests;
    try {
      await page.goBack(); await expect.poll(() => state.policyRequests).toBeGreaterThan(requests);
      releasePolicy(); await expect(page.getByRole('heading', { name: policy.pageTitle, exact: true })).toBeVisible();
      await at(page, 6200);
      releaseImage(); await expect(page.getByRole('img', { name: 'Policy image with delayed dimensions' })).toBeVisible();
      await at(page, 6200); await settled(marker);
      await expect.poll(async () => Math.abs((await marker.boundingBox()).y - before)).toBeLessThanOrEqual(2);
      await page.reload(); await expect(marker).toBeVisible(); await at(page, 6200);
      await page.screenshot({ path: test.info().outputPath(`restored-policy-${width}.png`), animations: 'disabled' });
    } finally { releasePolicy(); releaseImage(); }
    expect(state.errors).toEqual([]);
  });
}

test('separate visits to the same product keep separate Back and Forward positions', async ({ page }) => {
  const state = await fixture(page);
  await page.goto(origin + productPath); await readyProduct(page); await scroll(page, 2100);
  await cart(page);
  await page.getByRole('link', { name: `View ${product.name}`, exact: true }).click();
  await readyProduct(page); await at(page, 0); await scroll(page, 2900);
  await page.goBack(); await expect(page.getByRole('heading', { name: 'Shopping Cart', exact: true })).toBeVisible(); await at(page, 0);
  await page.goBack(); await readyProduct(page); await at(page, 2100);
  await page.goForward(); await expect(page.getByRole('heading', { name: 'Shopping Cart', exact: true })).toBeVisible(); await at(page, 0);
  await page.goForward(); await readyProduct(page); await at(page, 2900);
  await page.getByRole('button', { name: 'Back to top', exact: true }).click(); await at(page, 0);
  expect(state.errors).toEqual([]);
});

test('restoration yields to a shopper scrolling while a policy image is still loading', async ({ page }) => {
  const state = await fixture(page);
  await page.goto(origin + '/TermsConditions');
  await expect(page.getByRole('img', { name: 'Policy image with delayed dimensions' })).toBeVisible();
  await scroll(page, 2600); await cart(page);
  let release; state.imageGate = new Promise(resolve => { release = resolve; });
  try {
    await page.goBack(); await expect(page.getByRole('heading', { name: policy.pageTitle, exact: true })).toBeVisible(); await at(page, 2600);
    await scroll(page, 3200); release();
    await expect(page.getByRole('img', { name: 'Policy image with delayed dimensions' })).toBeVisible();
    await expect.poll(async () => await y(page)).toBeGreaterThan(3000);
    const width = await page.evaluate(() => document.documentElement.clientWidth);
    await page.evaluate(() => { document.body.style.overflow = 'hidden'; });
    expect(await page.evaluate(() => document.documentElement.clientWidth)).toBe(width);
    await page.evaluate(() => { document.body.style.overflow = ''; });
  } finally { release(); }
  expect(state.errors).toEqual([]);
});
