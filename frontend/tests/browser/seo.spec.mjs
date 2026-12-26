import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const origin = 'http://127.0.0.1:5177';
const products = JSON.parse(await readFile(new URL('../fixtures/seo-catalog.json', import.meta.url), 'utf8')).filter(product => product.isActive !== false && !product.isLuxePrive);
const id = products[0]._id;
async function fixture(page) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/product/list' || url.pathname === '/api/product/bestsellers') return route.fulfill({ json: { success: true, products: products.filter(product => !url.searchParams.get('category') || product.category.toLowerCase() === url.searchParams.get('category').toLowerCase()) } });
      if (url.pathname === '/api/product/single') return route.fulfill({ json: { success: true, product: products.find(product => product._id === request.postDataJSON().productId) } });
      if (url.pathname === '/api/cms/luxePopup') return route.fulfill({ json: { success: true, content: { enabled: false } } });
      return route.fulfill({ json: { success: true, enabled: false, content: null, products: [], wishlist: [], cartItems: [], coupons: [], messages: [], tickets: [], reviews: [], policies: [] } });
    }
    if (url.host === 'images.example') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400"><rect width="300" height="400" fill="#f5d4dc"/></svg>' });
    return url.origin === origin || url.protocol === 'data:' ? route.continue() : route.abort();
  });
  return errors;
}

test('production HTML exposes canonical content, XML sitemap and real status codes without JavaScript', async ({ request }) => {
  for (const path of ['/', '/products/babydoll', `/product/${id}`, `/product/${products[1]._id}`, '/guides/nightwear-size-guide']) {
    const response = await request.get(origin + path); const html = await response.text();
    expect(response.status()).toBe(200); expect(html).toContain('<h1>'); expect(html).toContain(`rel="canonical" href="https://www.febeul.com${path}"`);
    expect(html).toContain('<a href="/products"'); expect(html).not.toContain('Unpublished draft'); expect(html).not.toContain('Private Luxe item');
  }
  const sitemap = await request.get(origin + '/sitemap.xml');
  expect(sitemap.headers()['content-type']).toContain('application/xml'); expect(await sitemap.text()).toContain(`<loc>https://www.febeul.com/product/${id}</loc>`);
  expect(await sitemap.text()).not.toContain('/profile');
  const robots = await request.get(origin + '/robots.txt'); expect(robots.headers()['content-type']).toContain('text/plain'); expect(await robots.text()).toContain('Allow: /');
  expect((await request.get(origin + '/product/507f1f77bcf86cd799439014')).status()).toBe(404);
  const privatePage = await request.get(origin + '/profile'); expect(privatePage.headers()['x-robots-tag']).toContain('noindex');
  const alias = await request.get(origin + '/collections/babydoll-nightwear', { maxRedirects: 0 }); expect(alias.status()).toBe(308);
});

test('React navigation keeps metadata current and the satin price filter uses available sizes', async ({ page }) => {
  const errors = await fixture(page); await page.goto(origin);
  await expect(page.locator('header[data-active-theme]')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Nightwear & lingerie by FEBEUL' })).toBeVisible();
  await page.getByRole('link', { name: 'Shop satin nightwear', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Satin nightwear', exact: true })).toBeVisible();
  await expect(page).toHaveTitle('Satin nightwear in India | FEBEUL');
  await expect(page.getByRole('link', { name: 'Satin Robe', exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Satin nightwear under Rs 1,500' }).click();
  await expect(page.getByLabel('Maximum price (INR)')).toHaveValue('1500');
  await expect(page.getByRole('link', { name: 'Satin Robe', exact: true })).toHaveCount(0);
  await page.locator(`main a[href^="/product/${id}"]`).first().click();
  await expect(page.getByRole('heading', { level: 1, name: products[0].name, exact: true })).toBeVisible();
  await expect(page).toHaveTitle(`${products[0].name} | FEBEUL`);
  await expect(page.locator('head link[rel="canonical"]')).toHaveCount(1);
  await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute('href', `https://www.febeul.com/product/${id}`);
  await page.getByRole('link', { name: 'How to measure and choose your nightwear size' }).click();
  await page.getByLabel('Measurement in centimetres').fill('90');
  await expect(page.getByText('90 cm = 35.4 inches', { exact: true })).toBeVisible();
  await expect(page).toHaveTitle('How to choose your nightwear size | FEBEUL');
  await page.goBack(); await expect(page).toHaveTitle(`${products[0].name} | FEBEUL`);
  await page.goto(origin + '/auth'); await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', 'noindex,follow');
  await expect(page.locator('#seo-schema')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('new collection and guide content fits mobile and desktop layouts', async ({ page }) => {
  const errors = await fixture(page);
  for (const path of ['/collections/satin-nightwear', '/guides/nightwear-size-guide', '/guides/nightwear-gifts']) {
    await page.goto(origin + path); await expect(page.locator('header[data-active-theme]')).toBeVisible();
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      const bounds = await page.locator('main').boundingBox(); expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      expect(await page.locator('main').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      if (width === 390) await page.screenshot({ path: test.info().outputPath(path.split('/').pop() + '-mobile.png'), animations: 'disabled' });
    }
    await page.screenshot({ path: test.info().outputPath(path.split('/').pop() + '.png'), fullPage: true });
  }
  expect(errors).toEqual([]);
});
