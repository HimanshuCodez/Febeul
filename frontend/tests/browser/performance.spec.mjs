import { test, expect } from '@playwright/test';

const origin = 'http://127.0.0.1:5177';
const photo = 'https://ik.imagekit.io/local-test/product.jpg';
const hero = { slides: [0, 1, 2].map(index => ({ desktop: `https://ik.imagekit.io/local-test/hero-${index}.jpg`, mobile: `https://ik.imagekit.io/local-test/mobile-${index}.jpg`, alt: `Configured collection ${index + 1}`, link: '/products' })), intervalSeconds: 8 };
const product = { _id: '507f1f77bcf86cd799439011', name: 'Accessible satin set', category: 'PAJAMAS', variations: [{ sku: 'SATIN', color: 'Rose', images: [photo], sizes: [{ size: 'M', price: 499, mrp: 699, stock: 10 }] }] };
async function fixture(page) {
  const state = { errors: [], requests: [] };
  await page.emulateMedia({ reducedMotion: 'reduce' });
  page.on('pageerror', error => state.errors.push(error.message));
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()); state.requests.push(req.url());
    if (req.isNavigationRequest() && url.origin === origin && url.pathname === '/') {
      const response = await route.fetch();
      const bootstrap = { settings: { maintenanceMode: false }, typographySettings: {}, themeSettings: { activeTheme: 'none' }, hero_carousel: hero };
      return route.fulfill({ response, body: (await response.text()).replace('</body>', `<script id="storefront-bootstrap" type="application/json">${JSON.stringify(bootstrap)}</script></body>`) });
    }
    if (url.hostname === 'ik.imagekit.io') return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${url.pathname.includes('mobile') ? 2400 : 800}"><rect width="100%" height="100%" fill="#f9d1d1"/></svg>` });
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/cms/settings' && state.settingsGate) await state.settingsGate;
      if (url.pathname === '/api/cms/hero_carousel') return route.fulfill({ json: { success: true, content: hero } });
      if (url.pathname === '/api/cms/black_banner') return route.fulfill({ json: { success: true, content: { backgroundColor: '#2a2727', textColor: '#df6868', productRailTextColor: '#cc2e2e', shows: [{ title: 'Featured satin set', mobileVideo: 'https://media.example.test/clip.mp4', productLink: '/products' }] } } });
      if (url.pathname === '/api/product/list' || url.pathname === '/api/product/bestsellers') return route.fulfill({ json: { success: true, products: [product] } });
      if (url.pathname === '/api/policy') return route.fulfill({ json: [] });
      if (['/api/cms/luxePopup', '/api/cms/homeGiftOffer'].includes(url.pathname)) return route.fulfill({ json: { success: true, content: { enabled: false } } });
      return route.fulfill({ json: { success: true, enabled: false, content: null, products: [], coupons: [], messages: [], wishlist: [] } });
    }
    return url.origin === origin ? route.continue() : route.abort();
  });
  return state;
}

test('the configured hero renders before background settings complete, with responsive high-priority media and no global vendor SDKs', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 }); const state = await fixture(page);
  let release; state.settingsGate = new Promise(resolve => { release = resolve; });
  try {
    await page.goto(origin);
    const image = page.getByRole('img', { name: 'Configured collection 1', exact: true });
    await expect(image).toBeVisible(); await expect(image).toHaveAttribute('fetchpriority', 'high'); await expect(image).toHaveAttribute('srcset', /w-640/);
    await expect(page.locator('main#main-content')).toHaveCount(1);
    expect(state.requests.filter(url => /hero-2|mobile-2/.test(url))).toEqual([]);
    expect(state.requests.filter(url => /checkout\.razorpay|accounts\.google\.com/.test(url))).toEqual([]);
    expect(state.requests.filter(url => /qramazon|clip\.mp4/.test(url))).toEqual([]);
    expect(state.requests.filter(url => /\/SearchBar\.jsx|\/api\/cms\/(promo_banner|pose_section|style_categories)$/.test(url))).toEqual([]);
    await expect(page.locator('a button')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Sign in or create an account' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Shopping bag', exact: true })).toBeVisible();
  } finally { release(); }
  expect(state.errors).toEqual([]);
});

test('mobile search loads when opened and desktop search appears after resizing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const state = await fixture(page);
  await page.goto(origin);
  await expect(page.getByRole('button', { name: 'Open search', exact: true })).toBeVisible();
  expect(state.requests.some(url => url.includes('/SearchBar.jsx'))).toBe(false);
  await page.getByRole('button', { name: 'Open search', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Search products' })).toBeVisible();
  await page.getByRole('button', { name: 'Close search', exact: true }).click();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.getByRole('textbox', { name: 'Search products' })).toBeVisible();
  expect(state.errors).toEqual([]);
});

test('the smaller brand image falls back to the existing PNG when unavailable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const state = await fixture(page);
  await page.route('**/brand-logo.webp', route => route.abort());
  await page.goto(origin);
  const logo = page.getByRole('img', { name: 'Febeul', exact: true });
  await expect(logo).toHaveAttribute('src', '/removebgLogo.png');
  await expect.poll(() => logo.evaluate(image => image.naturalWidth)).toBe(257);
  expect(state.errors).toEqual([]);
});

test('mobile menu bestsellers load on opening the menu and stay available when reopened', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const state = await fixture(page); await page.goto(origin);
  const requests = () => state.requests.filter(url => url.endsWith('/api/product/bestsellers')).length;
  await expect(page.getByRole('button', { name: 'Open menu', exact: true })).toBeVisible();
  expect(requests()).toBe(0);
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await expect(page.getByRole('img', { name: product.name, exact: true })).toBeVisible();
  const loadedRequests = requests();
  await page.getByRole('button', { name: 'Close menu', exact: true }).click();
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await expect(page.getByRole('img', { name: product.name, exact: true })).toBeVisible();
  expect(requests()).toBe(loadedRequests);
  expect(state.errors).toEqual([]);
});

test('the deferred footer loads on keyboard focus and keeps cookie settings available', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const state = await fixture(page); await page.goto(origin);
  await page.getByRole('region', { name: 'Footer', exact: true }).focus();
  await expect(page.getByRole('contentinfo')).toBeVisible();
  await page.getByRole('button', { name: 'Cookie settings', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Cookie settings', exact: true })).toBeVisible();
  expect(state.errors).toEqual([]);
});

test('product controls keep their actions and off-screen video is requested only when approached', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 }); const state = await fixture(page); await page.goto(origin);
  await page.getByRole('region', { name: 'Trending products', exact: true }).scrollIntoViewIfNeeded();
  const wishlist = page.getByRole('button', { name: 'Add Accessible satin set to wishlist', exact: true }).first();
  await wishlist.scrollIntoViewIfNeeded(); await expect(wishlist).toHaveAttribute('aria-pressed', 'false');
  await wishlist.click(); await expect(page).toHaveURL(origin + '/auth');
  await page.goBack();
  await expect(page.locator('main#main-content')).toBeVisible(); await page.mouse.wheel(0, -10);
  await page.getByRole('region', { name: 'Live shopping', exact: true }).scrollIntoViewIfNeeded();
  const video = page.locator('video'); await video.scrollIntoViewIfNeeded();
  await expect(video).toHaveAttribute('src', 'https://media.example.test/clip.mp4');
  await expect(video).toHaveAttribute('aria-label', 'Featured satin set');
  expect(state.errors).toEqual([]);
});

test('payment SDK loading is shared, deferred until needed, and recovers from a failed download', async ({ page }) => {
  await fixture(page); await page.goto(origin); let release;
  const ready = new Promise(resolve => { release = resolve; }); let requests = 0;
  await page.route('https://checkout.razorpay.com/v1/checkout.js', async route => { requests++; await ready; return route.fulfill({ contentType: 'application/javascript', body: 'window.Razorpay = function Razorpay() { this.open = function() {}; };' }); });
  const loading = page.evaluate(async () => { const { loadRazorpay } = await import('/src/utils/razorpay.js'); const first = loadRazorpay(), second = loadRazorpay(); return { shared: first === second, type: typeof await first }; });
  try { await expect.poll(() => requests).toBe(1); } finally { release(); }
  expect(await loading).toEqual({ shared: true, type: 'function' });
  await page.reload();
  await page.unroute('https://checkout.razorpay.com/v1/checkout.js');
  await page.route('https://checkout.razorpay.com/v1/checkout.js', route => route.abort());
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await page.evaluate(async () => { try { await (await import('/src/utils/razorpay.js')).loadRazorpay(); return 'unexpected success'; } catch (error) { return error.message; } });
    expect(result).toContain('Payment checkout could not load');
  }
});

test('deferred homepage sections retain their position after Cart, Back and refresh', async ({ page }) => {
  const state = await fixture(page); await page.setViewportSize({ width: 390, height: 900 }); await page.goto(origin);
  const section = page.getByRole('region', { name: 'Trending products', exact: true });
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByRole('button', { name: 'Add Accessible satin set to wishlist', exact: true }).first()).toBeVisible();
  const beforeWheel = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, 100);
  await expect.poll(() => page.evaluate(before => window.scrollY - before, beforeWheel)).toBeGreaterThanOrEqual(99);
  await page.evaluate(() => Promise.all([...document.images].filter(image => image.loading !== 'lazy').map(image => image.decode().catch(() => {}))));
  const position = await page.evaluate(() => window.scrollY);
  await page.getByRole('link', { name: 'Shopping bag', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Shopping Cart', exact: true })).toBeVisible();
  await page.goBack();
  await expect(section.getByRole('button', { name: 'Add Accessible satin set to wishlist', exact: true }).first()).toBeVisible();
  await expect.poll(() => page.evaluate(target => Math.abs(window.scrollY - target), position)).toBeLessThanOrEqual(2);
  await page.reload();
  await expect(section.getByRole('button', { name: 'Add Accessible satin set to wishlist', exact: true }).first()).toBeVisible();
  await expect.poll(() => page.evaluate(target => Math.abs(window.scrollY - target), position)).toBeLessThanOrEqual(2);
  expect(state.errors).toEqual([]);
});
