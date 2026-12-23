import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const shop = 'http://127.0.0.1:5177';
const product = { _id: '650000000000000000000001', name: 'Satin favourite', description: 'Test product', category: 'LINGERIE', variations: [{ color: 'Rose', sku: 'ROSE', images: ['/christmas-test/mobile.jpg'], sizes: [{ size: 'M', price: 499, mrp: 699, stock: 10 }] }] };
async function fixture(page, reducedMotion = 'no-preference', signedIn = false) {
  const errors = [];
  await page.emulateMedia({ reducedMotion });
  if (signedIn) await page.addInitScript(() => localStorage.setItem('token', 'local-christmas-test'));
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/christmas-test/')) {
      const type = url.pathname.includes('desktop') ? 'desktop' : 'mobile';
      if (process.env.FEBEUL_CHRISTMAS_PREVIEW_ASSETS) return route.fulfill({ contentType: 'image/jpeg', body: await readFile(join(process.env.FEBEUL_CHRISTMAS_PREVIEW_ASSETS, type + '.jpg')) });
      return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${type === 'desktop' ? '1440 650' : '600 800'}"><rect width="100%" height="100%" fill="#e5d1c9"/><circle cx="70%" cy="45%" r="240" fill="#c8949a"/><text x="7%" y="48%" fill="#5c3040" font-size="45" font-family="Georgia">The holiday collection</text></svg>` });
    }
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/analytics/config') return route.fulfill({ json: { enabled: false } });
      if (url.pathname === '/api/user/profile') return route.fulfill({ json: { success: true, user: { _id: '650000000000000000000002', name: 'Local shopper', email: 'shopper@test.example', addresses: [] } } });
      if (url.pathname === '/api/cms/luxePopup') return route.fulfill({ json: { success: true, content: { enabled: false } } });
      if (url.pathname === '/api/cms/hero_carousel') return route.fulfill({ json: { success: true, content: { slides: [{ desktop: '/christmas-test/desktop.jpg', mobile: '/christmas-test/mobile.jpg', link: '/products' }], intervalSeconds: 8 } } });
      if (url.pathname === '/api/product/list' || url.pathname === '/api/product/bestsellers') return route.fulfill({ json: { success: true, products: url.searchParams.has('isLuxePrive') ? [] : [product] } });
      if (url.pathname === '/api/product/single') return route.fulfill({ json: { success: true, product } });
      return route.fulfill({ json: { success: true, enabled: false, content: null, products: [], coupons: [], reviews: [], policies: [], wishlist: [], cartItems: [], messages: [], tickets: [] } });
    }
    return url.origin === shop || url.protocol === 'data:' ? route.continue() : route.abort();
  });
  return errors;
}

for (const width of [320, 390, 1440]) {
  test(`Christmas home looks festive without obstructing shopping controls at ${width}px`, async ({ page }) => {
    const errors = await fixture(page, 'no-preference', width === 320);
    await page.setViewportSize({ width, height: 1000 }); await page.goto(shop);
    await expect(page.locator('header.christmas-header')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Christmas at Febeul' })).toHaveCount(0);
    await expect(page.locator('.christmas-snowfall')).toHaveAttribute('data-motion', 'falling');
    expect(await page.locator('.christmas-snowfall').evaluate(element => getComputedStyle(element).pointerEvents)).toBe('none');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`christmas-home-${width}.png`), fullPage: false });
    if (width < 768) {
      await page.getByRole('button', { name: 'Open menu', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Menu', exact: true })).toBeVisible();
      await page.locator('header h2').filter({ hasText: /^Menu$/ }).locator('..').getByRole('button').click();
      await page.getByRole('button', { name: 'Open search', exact: true }).click();
      await expect(page.locator('header input:visible').first()).toBeVisible();
    } else {
      const input = page.locator('header input:visible').first();
      await input.fill('satin'); await expect(input).toHaveValue('satin');
    }
    expect(errors).toEqual([]);
  });
}

test('snow stays enabled only on home while the same Christmas navbar remains across pages', async ({ page }) => {
  const errors = await fixture(page);
  await page.addInitScript(() => sessionStorage.setItem('febeul.christmas.snow', 'off'));
  await page.goto(shop);
  await expect(page.locator('.christmas-snowfall')).toHaveAttribute('data-motion', 'falling');
  await expect(page.getByRole('button', { name: /Turn (on|off) snowfall/ })).toHaveCount(0);
  await expect(page.getByText('A little festive. A little Febeul.', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Wrapped in holiday magic' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Unwrap your favourites' })).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.christmas-snowfall')).toHaveCount(1);
  const homeBackground = await page.locator('header .christmas-mainbar').evaluate(element => getComputedStyle(element).backgroundImage);
  await page.getByRole('region', { name: 'Featured collections' }).getByRole('link').first().click();
  await expect(page).toHaveURL(/\/products$/);
  await expect(page.locator('.christmas-snowfall')).toHaveCount(0);
  await expect(page.locator('header.christmas-header')).toBeVisible();
  await expect(page.locator('.christmas-lights')).toHaveCount(1);
  await expect(page.locator('.christmas-hat')).toHaveCount(1);
  expect(await page.locator('header .christmas-mainbar').evaluate(element => getComputedStyle(element).backgroundImage)).toBe(homeBackground);
  await page.locator('header a[href="/"]').first().click();
  await expect(page.locator('.christmas-snowfall')).toHaveAttribute('data-motion', 'falling');
  expect(errors).toEqual([]);
});

test('reduced motion keeps the holiday design with still snow and steady lights', async ({ page }) => {
  const errors = await fixture(page, 'reduce'); await page.goto(shop);
  await expect(page.locator('.christmas-snowfall')).toHaveAttribute('data-motion', 'reduced');
  expect(await page.locator('.christmas-light').first().evaluate(element => getComputedStyle(element).animationName)).toBe('none');
  expect(errors).toEqual([]);
});
