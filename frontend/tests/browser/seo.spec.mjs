import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createSeoHandler } from '../../seo/compiled/storefront.mjs';
import { publicDiscovery } from '../../../shared/storefrontDiscovery.js';

const origin = 'http://127.0.0.1:5177';
const products = JSON.parse(await readFile(new URL('../fixtures/seo-catalog.json', import.meta.url), 'utf8')).filter(product => product.isActive !== false && !product.isLuxePrive);
const id = products[0]._id;
const startupHero = { slides: [{ desktop: '/startup-desktop.svg', mobile: '/startup-mobile.svg', alt: 'Current featured collection', link: '/products' }], intervalSeconds: 8 };
const savedPolicy = { policyName: 'ReturnRefund', pageTitle: 'Published returns and refunds', content: [{ title: 'Saved policy terms', content: [{ type: 'paragraph', text: 'Check the saved exclusions and contact support before requesting a return.' }] }] };
const discovery = publicDiscovery({ sameAs: ['https://www.instagram.com/febeul.official'], policies: [savedPolicy] });
async function serveDiscoveryPage(page, path) {
  const handler = createSeoHandler({ loadCatalog: async () => products, loadDiscovery: async () => discovery });
  const response = { setHeader() {}, end(body) { this.body = body; } };
  await handler({ method: 'GET', url: path }, response);
  await page.route(origin + path, route => route.fulfill({ contentType: 'text/html', body: response.body }));
}

test('brand, contact and saved policy pages expose useful content without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage(); await fixture(page);
    for (const [path, heading] of [['/about', 'About FEBEUL'], ['/contact', 'Contact FEBEUL'], ['/ReturnRefund', savedPolicy.pageTitle]]) {
      await serveDiscoveryPage(page, path); await page.goto(origin + path);
      await expect(page.getByRole('heading', { level: 1, name: heading, exact: true })).toBeVisible();
      await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute('href', `https://www.febeul.com${path}`);
      await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', 'index,follow,max-image-preview:large');
      if (path === '/ReturnRefund') await expect(page.getByText(savedPolicy.content[0].content[0].text, { exact: true })).toBeVisible();
      else await expect(page.getByRole('link', { name: 'Support@Febeul.com', exact: true })).toBeVisible();
    }
  } finally { await context.close(); }
});

test('brand links and saved policies preserve content and metadata after React navigation', async ({ page }) => {
  const errors = await fixture(page);
  await page.route('**/api/cms/storefront_discovery', route => route.fulfill({ json: { success: true, content: discovery } }));
  await page.route('**/api/policy/ReturnRefund', route => route.fulfill({ json: savedPolicy }));
  await serveDiscoveryPage(page, '/about'); await page.goto(origin + '/about');
  await expect(page.locator('header[data-active-theme]')).toBeVisible();
  await page.locator('main').getByRole('link', { name: 'Contact FEBEUL', exact: true }).click();
  await expect(page).toHaveTitle('Contact FEBEUL | FEBEUL');
  await expect(page.locator('main').getByRole('heading', { level: 1, name: 'Contact FEBEUL', exact: true })).toBeVisible();
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.locator('main').getByRole('link', { name: 'Returns and refunds', exact: true }).click();
  await expect(page).toHaveTitle(`${savedPolicy.pageTitle} | FEBEUL`);
  await expect(page.getByRole('heading', { level: 1, name: savedPolicy.pageTitle, exact: true })).toBeVisible();
  await expect(page.getByText(savedPolicy.content[0].content[0].text, { exact: true })).toBeVisible();
  await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', 'index,follow,max-image-preview:large');
  await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute('href', 'https://www.febeul.com/ReturnRefund');
  expect(errors).toEqual([]);
});
async function startupHtml(theme = 'none') {
  const handler = createSeoHandler({ loadCatalog: async () => products, loadBootstrap: async () => ({ settings: { maintenanceMode: false }, typographySettings: {}, themeSettings: { activeTheme: theme }, hero_carousel: startupHero }) });
  const response = { setHeader() {}, end(body) { this.body = body; } };
  await handler({ method: 'GET', url: '/' }, response);
  return response.body;
}
async function serveStartup(page, theme = 'none') {
  const html = await startupHtml(theme);
  await page.route(origin + '/', route => route.fulfill({ contentType: 'text/html', body: html }));
  await page.route('**/startup-*.svg', route => route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="${route.request().url().includes('mobile') ? 2276 : 720}"><rect width="100%" height="100%" fill="#f5d4dc"/></svg>` }));
  await page.route('**/api/cms/hero_carousel', route => route.fulfill({ json: { success: true, content: startupHero } }));
}

for (const theme of ['none', 'new-year']) {
  test(`production header keeps messages, search and category navigation visible in the ${theme} theme`, async ({ page }) => {
    await page.setViewportSize({ width: 1906, height: 900 });
    const errors = await fixture(page);
    await serveStartup(page, theme);
    await page.route('**/api/cms/swiping_messages', route => route.fulfill({ json: { success: true, content: ['Free shipping on orders over Rs 499', 'New collections daily'] } }));
    await page.goto(origin);
    const header = page.locator('header[data-active-theme]');
    const message = header.locator('.christmas-topbar [aria-hidden="false"]');
    const search = header.getByRole('textbox', { name: 'Search products', exact: true });
    const categoryLinks = header.locator('.christmas-category-links');
    await expect(header).toBeVisible();
    await expect(message).toBeVisible();
    await expect(search).toBeVisible();
    await expect(categoryLinks.getByRole('link', { name: 'BABYDOLL', exact: true })).toBeVisible();
    await expect(categoryLinks.getByRole('link', { name: 'NEW & NOW', exact: true })).toBeVisible();
    await expect(page.locator('style[data-storefront-critical]')).toHaveCount(0);
    await header.screenshot({ path: test.info().outputPath(`header-${theme}-desktop.png`) });
    const originalMessage = await message.textContent();
    await expect.poll(() => message.textContent(), { timeout: 5000 }).not.toBe(originalMessage);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(header.getByRole('button', { name: 'Open menu', exact: true })).toBeVisible();
    await expect(header.locator('.christmas-desktop-search')).toBeHidden();
    await expect(page.locator('.mobile-only [aria-hidden="false"]')).toBeVisible();
    await header.screenshot({ path: test.info().outputPath(`header-${theme}-mobile.png`) });
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(search).toBeVisible();
    await expect(message).toBeVisible();
    await expect(categoryLinks.getByRole('link', { name: 'BABYDOLL', exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });
}
async function fixture(page, { waitForSettings } = {}) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/cms/settings' && waitForSettings) await waitForSettings();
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

for (const width of [390, 1440]) {
  test(`the configured collection is visible before JavaScript and hands over to the carousel at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors = await fixture(page);
    await serveStartup(page);
    let release;
    const bundleReady = new Promise(resolve => { release = resolve; });
    await page.route(/\/assets\/index-[^/]+\.js$/, async route => { await bundleReady; await route.continue(); });
    try {
      await page.goto(origin, { waitUntil: 'commit' });
      const initial = page.locator('.storefront-initial-hero');
      await expect(initial).toBeVisible();
      await expect(initial).toHaveAttribute('fetchpriority', 'high');
      await expect.poll(() => initial.evaluate((image, expectedSource) => image.naturalWidth > 0 && image.currentSrc.endsWith(expectedSource), width < 768 ? '/startup-mobile.svg' : '/startup-desktop.svg')).toBe(true);
      await expect(page.locator('#storefront-boot-loader')).toBeHidden();
      await expect(page.locator('.seo-document')).toBeHidden();
    } finally { release(); }
    await expect(page.locator('header[data-active-theme]')).toBeVisible();
    await expect(page.locator('.storefront-initial-home')).toHaveCount(0);
    await expect(page.getByRole('img', { name: 'Current featured collection', exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test(`refresh shows the branded loader before JavaScript and while settings load at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    let settingsReady, bundleReady;
    const errors = await fixture(page, { waitForSettings: () => settingsReady });
    await page.route(/\/assets\/index-[^/]+\.js$/, async route => { await bundleReady; await route.continue(); });
    for (const refresh of [false, true]) {
      let releaseBundle, releaseSettings;
      bundleReady = new Promise(resolve => { releaseBundle = resolve; });
      settingsReady = new Promise(resolve => { releaseSettings = resolve; });
      if (refresh) await page.reload({ waitUntil: 'commit' });
      else await page.goto(origin, { waitUntil: 'commit' });
      try {
        await expect(page.locator('#storefront-boot-loader')).toBeVisible();
        // The useful public document is still delivered, but never flashes while the app starts.
        await expect(page.locator('.seo-document')).toHaveCount(1);
        await expect(page.locator('.seo-document')).toBeHidden();
        await expect(page.locator('head meta[name="google-site-verification"]')).toHaveAttribute('content', 'FC_OB8MgdVZgVziOfxmRaavRcQ3y1LZeGgmmy5iJHhM');
        releaseBundle();
        await expect(page.locator('#storefront-boot-loader')).toHaveCount(0);
        await expect(page.getByRole('status', { name: 'Loading FEBEUL', exact: true })).toBeVisible();
        await expect(page.locator('.seo-document')).toHaveCount(0);
        await expect(page.locator('header[data-active-theme]')).toHaveCount(0);
        releaseSettings();
        await expect(page.locator('header[data-active-theme]')).toBeVisible();
        await expect(page.getByRole('status', { name: 'Loading FEBEUL', exact: true })).toHaveCount(0);
        await expect(page.locator('html')).not.toHaveClass(/storefront-booting/);
      } finally { releaseBundle(); releaseSettings(); }
    }
    expect(errors).toEqual([]);
  });
}

test('the initial collection preserves readable content with JavaScript disabled or a failed bundle', async ({ browser, page }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const noScript = await context.newPage();
    await fixture(noScript); await serveStartup(noScript); await noScript.goto(origin);
    await expect(noScript.locator('.seo-document')).toBeVisible();
    await expect(noScript.locator('.storefront-initial-home')).toBeHidden();
    await expect(noScript.locator('#storefront-boot-loader')).toBeHidden();
  } finally { await context.close(); }
  await fixture(page); await serveStartup(page);
  await page.route(/\/assets\/index-[^/]+\.js$/, route => route.abort());
  await page.goto(origin);
  await expect(page.locator('.seo-document')).toBeVisible();
  await expect(page.locator('.storefront-initial-home')).toBeHidden();
  await expect(page.locator('#storefront-boot-loader')).toHaveCount(0);
});

test('critical homepage styles display the collection while the full stylesheet is still downloading', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const errors = await fixture(page); await serveStartup(page);
  let release;
  const stylesReady = new Promise(resolve => { release = resolve; });
  await page.route(/\/assets\/index-[^/]+\.css$/, async route => { await stylesReady; await route.continue(); });
  try {
    await page.goto(origin, { waitUntil: 'commit' });
    await expect(page.locator('.storefront-initial-hero')).toBeVisible();
    const bounds = await page.locator('.storefront-initial-hero').boundingBox();
    expect(bounds.width).toBe(390);
    await expect(page.locator('.storefront-initial-home header .christmas-mainbar')).toHaveCSS('background-color', 'rgb(249, 174, 175)');
    await expect(page.locator('header[data-active-theme]')).toHaveCount(0);
  } finally { release(); }
  await expect(page.locator('header[data-active-theme]')).toBeVisible();
  await expect(page.locator('.storefront-initial-home')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('scrolling the initial collection before JavaScript loads keeps the shopper position when React starts', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  const errors = await fixture(page); await serveStartup(page);
  let release;
  const bundleReady = new Promise(resolve => { release = resolve; });
  await page.route(/\/assets\/index-[^/]+\.js$/, async route => { await bundleReady; await route.continue(); });
  try {
    await page.goto(origin, { waitUntil: 'commit' });
    await expect(page.locator('.storefront-initial-hero')).toBeVisible();
    await page.mouse.wheel(0, 120);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  } finally { release(); }
  await expect(page.locator('header[data-active-theme]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  expect(errors).toEqual([]);
});

test('public content stays readable without JavaScript and when the application bundle fails', async ({ browser, page }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const noScript = await context.newPage(); await fixture(noScript);
    await noScript.goto(origin + `/product/${id}`);
    await expect(noScript.locator('.seo-document')).toBeVisible();
    await expect(noScript.getByRole('heading', { level: 1, name: products[0].name })).toBeVisible();
    await expect(noScript.locator('#storefront-boot-loader')).toBeHidden();
  } finally { await context.close(); }
  await fixture(page);
  await page.route(/\/assets\/index-[^/]+\.js$/, route => route.abort());
  await page.goto(origin);
  await expect(page.locator('.seo-document')).toBeVisible();
  await expect(page.locator('#storefront-boot-loader')).toHaveCount(0);
});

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
