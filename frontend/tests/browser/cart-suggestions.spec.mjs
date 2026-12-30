import { test, expect } from '@playwright/test';

const shop = 'http://127.0.0.1:5177';
const catalog = Array.from({ length: 12 }, (_, index) => ({
  _id: (index + 100).toString(16).padStart(24, '0'), name: index === 1 ? 'A beautifully detailed nightwear style with a longer product name' : `Suggested satin style ${index + 1}`,
  category: index % 2 ? 'PAJAMAS' : 'NIGHTY', isActive: true,
  variations: [{ sku: `STYLE-${index}`, color: 'Rose', images: index === 2 ? [] : [`${shop}/suggestion-${index}.svg`], sizes: [{ size: 'M', price: 399 + index * 100, mrp: 999 + index * 100, stock: 0 }, { size: 'L', price: 499 + index * 100, mrp: 999 + index * 100, stock: index === 10 ? 0 : 4 }] }],
}));
async function fixture(page, options = {}) {
  const state = { products: [...catalog, { ...catalog[0], _id: 'hidden', name: 'Hidden listing', isActive: false }, { ...catalog[0], _id: 'private', name: 'Luxe private listing', isLuxePrive: true }], fail: Boolean(options.fail), requests: [], errors: [] };
  if (options.empty) state.products = [];
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => { localStorage.setItem('token', 'cart-suggestion-test'); Object.defineProperty(window, 'Notification', { configurable: true, value: class { static permission = 'denied'; } }); });
  page.on('pageerror', error => state.errors.push(error.message));
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname.startsWith('/api/')) {
      state.requests.push(url.pathname);
      if (url.pathname === '/api/product/list') return state.fail ? route.fulfill({ status: 503, json: { success: false } }) : route.fulfill({ json: { success: true, products: state.products } });
      if (url.pathname === '/api/product/single') return route.fulfill({ json: { success: true, product: catalog.find(product => product._id === req.postDataJSON().productId) } });
      if (url.pathname === '/api/user/profile') return route.fulfill({ json: { success: true, user: { _id: '507f1f77bcf86cd799439022', name: 'Shopper', email: 'shopper@example.test', isLuxeMember: false, addresses: [] } } });
      if (url.pathname === '/api/cart/get') return route.fulfill({ json: { success: true, cartItems: [{ _id: '507f1f77bcf86cd799439011', name: 'Existing cart item', price: 499, quantity: 1, color: 'Rose', size: 'M', image: `${shop}/cart-test.svg`, variations: [{ sku: 'CART', color: 'Rose', images: [`${shop}/cart-test.svg`], sizes: [{ size: 'M', price: 499, mrp: 599, stock: 10 }] }] }], giftWrap: null } });
      if (url.pathname === '/api/cms/siteSettings') return route.fulfill({ json: { success: true, content: { shippingThreshold: 499, defaultShippingCharge: 50 } } });
      if (url.pathname === '/api/analytics/config') return route.fulfill({ json: { success: true, enabled: false } });
      if (url.pathname.startsWith('/api/notifications/')) return route.fulfill({ json: { success: true, items: [], unread: 0, preferences: {}, categories: [], pushAvailable: false } });
      return route.fulfill({ json: { success: true, content: null, products: [], wishlist: [], reviews: [], coupons: [], policies: [] } });
    }
    if (/\/(suggestion-\d+|cart-test)\.svg$/.test(url.pathname)) return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500"><rect width="400" height="500" fill="${Number(url.pathname.match(/\d+/)?.[0] || 0) % 2 ? '#d7b7ad' : '#e5c5c0'}"/><path d="M140 95h120l45 290H95z" fill="#fff7f2" opacity=".7"/></svg>` });
    return url.origin === shop ? route.continue() : route.abort();
  });
  await page.goto(shop + '/cart');
  await expect(page.getByRole('button', { name: 'Proceed to Checkout', exact: true })).toBeEnabled();
  return state;
}
const section = page => page.getByRole('region', { name: 'You might also like', exact: true });
const previous = page => section(page).getByRole('button', { name: 'Previous suggested products', exact: true });
const next = page => section(page).getByRole('button', { name: 'Next suggested products', exact: true });

test('all published suggestions align below the cart on desktop, tablet and narrow mobile', async ({ page }) => {
  const state = await fixture(page);
  await expect(section(page).getByRole('listitem')).toHaveCount(12);
  await expect(section(page).getByText('Hidden listing')).toHaveCount(0); await expect(section(page).getByText('Luxe private listing')).toHaveCount(0);
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await section(page).scrollIntoViewIfNeeded();
    await expect(next(page)).toBeVisible(); await expect(previous(page)).toBeVisible();
    const layout = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth, outside: [...document.querySelectorAll('body *')].filter(node => node.getBoundingClientRect().right > innerWidth + 1 && !node.closest('.cart-suggestions-rail')).slice(0, 8).map(node => ({ tag: node.tagName, class: String(node.className).slice(0, 120), right: node.getBoundingClientRect().right })) }));
    expect(layout.document, JSON.stringify(layout)).toBeLessThanOrEqual(layout.viewport);
    const cardHeights = await section(page).locator('.cart-suggestion-card').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height));
    expect(Math.max(...cardHeights) - Math.min(...cardHeights)).toBeLessThan(2);
    const summary = await page.locator('main aside').boundingBox(), suggestions = await section(page).boundingBox();
    expect(suggestions.y).toBeGreaterThan(summary.y + summary.height);
    if ([1440, 390].includes(width)) await section(page).screenshot({ path: test.info().outputPath(`suggestions-${width}.png`) });
  }
  expect(state.requests.filter(path => path === '/api/product/list').length).toBeLessThan(4);
  expect(state.requests.filter(path => path === '/api/user/wishlist').length).toBeLessThan(4);
  expect(state.errors).toEqual([]);
});

test('arrows and keyboard reach the last product and correctly stop at each end', async ({ page }) => {
  const state = await fixture(page);
  const rail = section(page).getByRole('list', { name: 'Suggested products', exact: true });
  await expect(rail.getByRole('listitem')).toHaveCount(12); await expect(previous(page)).toBeDisabled(); await expect(next(page)).toBeEnabled();
  await next(page).click(); await expect(previous(page)).toBeEnabled(); expect(await rail.evaluate(node => node.scrollLeft)).toBeGreaterThan(0);
  await rail.focus(); await page.keyboard.press('End'); await expect(next(page)).toBeDisabled();
  const last = await rail.getByRole('listitem').last().boundingBox(), viewport = await rail.boundingBox();
  expect(last.x + last.width).toBeLessThanOrEqual(viewport.x + viewport.width + 2);
  await previous(page).click(); await expect(next(page)).toBeEnabled();
  await rail.focus(); await page.keyboard.press('Home'); await expect(previous(page)).toBeDisabled();
  await page.keyboard.press('ArrowRight'); await expect(previous(page)).toBeEnabled(); expect(state.errors).toEqual([]);
});

test('mobile supports a native horizontal touch swipe without overflowing the page', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage(); const state = await fixture(page);
  const rail = section(page).getByRole('list', { name: 'Suggested products', exact: true });
  await expect(rail.getByRole('listitem')).toHaveCount(12); await rail.scrollIntoViewIfNeeded();
  const box = await rail.boundingBox(), cdp = await context.newCDPSession(page);
  const x = box.x + box.width - 20, y = Math.max(80, box.y + 80);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let step = 1; step <= 8; step++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - step * 30, y }] }); await page.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => rail.evaluate(node => node.scrollLeft)).toBeGreaterThan(50);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); expect(state.errors).toEqual([]);
  await context.close();
});

test('suggestion failures retry independently and never lock checkout or change totals', async ({ page }) => {
  const state = await fixture(page, { fail: true });
  await expect(section(page).getByText('We couldn’t load suggestions right now.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Proceed to Checkout', exact: true })).toBeEnabled();
  const total = await page.getByLabel('Product line total', { exact: true }).textContent();
  state.fail = false; await section(page).getByRole('button', { name: 'Retry suggestions', exact: true }).click();
  await expect(section(page).getByRole('listitem')).toHaveCount(12); await expect(page.getByLabel('Product line total', { exact: true })).toHaveText(total);
  expect(state.errors).toEqual([]);
});

test('empty catalog keeps the populated cart usable', async ({ page }) => {
  const empty = await fixture(page, { empty: true });
  await expect(section(page).getByText('New styles will appear here soon.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Proceed to Checkout', exact: true })).toBeEnabled(); expect(empty.errors).toEqual([]);
});

test('suggestion prices link to the matching available variant and size', async ({ page }) => {
  const state = await fixture(page);
  const card = section(page).getByRole('link', { name: 'View Suggested satin style 1', exact: true });
  await expect(card).toContainText('₹499.00'); await expect(card).toHaveAttribute('href', new RegExp('size=L$'));
  await card.click();
  await expect(page).toHaveURL(new RegExp(`/product/${catalog[0]._id}\\?sku=STYLE-0&color=Rose&size=L$`));
  await expect(page.getByRole('button', { name: 'L', exact: true })).toHaveClass(/bg-black/);
  expect(state.errors).toEqual([]);
});
