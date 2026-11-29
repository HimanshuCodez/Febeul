import { test, expect } from '@playwright/test';
import { DEFAULT_LUXE_POPUP, validateLuxePopup } from '../../../shared/luxePopup.js';

const shop = 'http://127.0.0.1:5177', admin = 'http://127.0.0.1:5178';
const gifUrl = 'https://media.example.test/luxe-popup.gif';
const stillUrl = 'https://media.example.test/luxe-popup-still.png';
const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jF9sAAAAASUVORK5CYII=', 'base64');
async function fixture(page, { role = 'admin', permissions = [], consent = false } = {}) {
  const state = { content: structuredClone(DEFAULT_LUXE_POPUP), saves: [], uploads: [], errors: [], failUpload: false, failSave: false, member: false };
  state.content.autoOpen = false;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.addInitScript(({ role, permissions }) => {
    if (location.port === '5178') {
      localStorage.setItem('token', 'local-popup-admin'); localStorage.setItem('role', role); localStorage.setItem('permissions', JSON.stringify(permissions));
    }
  }, { role, permissions });
  page.on('pageerror', error => state.errors.push(error.message));
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/analytics/config') return route.fulfill({ json: { success: true, enabled: consent, consentVersion: 'local-popup-test' } });
      if (url.pathname === '/api/user/profile') return route.fulfill({ json: { success: true, user: { _id: 'local-shopper', name: 'Local shopper', isLuxeMember: state.member } } });
      if (url.pathname === '/api/cms/siteSettings') return route.fulfill({ json: { success: true, content: { membershipPrice: 499 } } });
      if (url.pathname === '/api/cms/luxePopup') return route.fulfill({ json: { success: true, content: state.content } });
      if (url.pathname === '/api/cms/upload') {
        state.uploads.push({ body: req.postDataBuffer().toString('latin1'), token: req.headers().token });
        if (state.failUpload) return route.fulfill({ status: 413, json: { success: false, message: 'Upload limit reached. Try a smaller GIF.' } });
        return route.fulfill({ json: { success: true, imageUrl: req.postDataBuffer().includes(Buffer.from('artwork.png')) ? stillUrl : gifUrl } });
      }
      if (url.pathname === '/api/cms' && req.method() === 'POST') {
        if (state.failSave) return route.fulfill({ status: 503, json: { success: false, message: 'Could not save. Please try again.' } });
        const body = req.postDataJSON();
        state.saves.push({ ...body, token: req.headers().token });
        state.content = validateLuxePopup(body.content);
        return route.fulfill({ json: { success: true, content: state.content } });
      }
      return route.fulfill({ json: { success: true, content: null, products: [], cartItems: [], wishlist: [], tickets: [], coupons: [], messages: [] } });
    }
    if ([gifUrl, stillUrl].includes(req.url())) return route.fulfill({ contentType: req.url() === gifUrl ? 'image/gif' : 'image/png', body: req.url() === gifUrl ? gif : png });
    return [shop, admin].includes(url.origin) ? route.continue() : route.abort();
  });
  return state;
}

test('Luxe popup editor publishes wording, GIFs, fonts, colours and benefits to the home page', async ({ page }) => {
  const state = await fixture(page, { role: 'staff', permissions: ['/cms'] });
  await page.goto(admin + '/luxe-popup');
  await expect(page.getByRole('link', { name: 'Luxe Popup', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.getByLabel('Popup heading', { exact: true }).fill('Your lovely club');
  await page.getByLabel('Heading italic line', { exact: true }).fill('begins today.');
  await page.getByLabel('Join button text', { exact: true }).fill('Join our club');
  await page.getByRole('combobox', { name: 'Popup heading font', exact: true }).selectOption('Georgia');
  await page.getByRole('combobox', { name: 'Popup body and button font', exact: true }).selectOption('Arial');
  await page.getByLabel('Heading size (px)', { exact: true }).fill('46');
  await page.getByLabel('Popup background', { exact: true }).fill('#f0e6df');
  await page.getByLabel('Join button background', { exact: true }).fill('#336699');
  const benefit = page.getByRole('region', { name: 'Popup benefit 1', exact: true });
  await benefit.getByLabel('Benefit title', { exact: true }).fill('Express dispatch');
  await benefit.getByLabel('Benefit description', { exact: true }).fill('Your order goes first');
  await page.getByLabel('Upload Artwork GIF/image', { exact: true }).setInputFiles({ name: 'artwork.gif', mimeType: 'image/gif', buffer: gif });
  await expect(page.getByLabel('Artwork GIF/image', { exact: true })).toHaveValue(gifUrl);
  await page.getByLabel('Upload Paused artwork image', { exact: true }).setInputFiles({ name: 'artwork.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByLabel('Paused artwork image', { exact: true })).toHaveValue(stillUrl);
  const preview = page.getByRole('region', { name: 'Luxe popup live preview' });
  await expect(preview.getByRole('heading', { name: /Your lovely club/ })).toHaveCSS('font-family', 'Georgia, serif');
  await expect(preview.getByRole('heading', { name: /Your lovely club/ })).toHaveCSS('font-size', '46px');
  await expect(preview.getByText('Express dispatch', { exact: true })).toBeVisible();
  await expect(preview.locator('.luxe-artwork img')).toHaveAttribute('src', stillUrl);
  await page.getByRole('button', { name: 'Save Luxe popup', exact: true }).click();
  await expect.poll(() => state.saves.length).toBe(1);
  expect(state.saves[0].name).toBe('luxePopup');
  expect(state.saves[0].token).toBe('local-popup-admin');
  expect(state.uploads).toHaveLength(2);
  expect(state.uploads[0].body).toContain('filename="artwork.gif"');
  expect(state.uploads[0].token).toBe('local-popup-admin');
  await page.reload();
  await expect(page.getByLabel('Popup heading', { exact: true })).toHaveValue('Your lovely club');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('luxe-popup-editor-mobile.png'), fullPage: true });
  await page.goto(shop + '/');
  await page.getByRole('button', { name: 'Open Luxe membership' }).click();
  const popup = page.getByRole('dialog', { name: /Your lovely club/ });
  await expect(popup).toBeVisible();
  await expect(popup.locator('.luxe-welcome')).toHaveCSS('background-color', 'rgb(240, 230, 223)');
  await expect(popup.getByRole('heading')).toHaveCSS('font-family', 'Georgia, serif');
  await expect(popup.getByRole('button', { name: /Join our club/ })).toContainText('499');
  await expect(popup.getByRole('button', { name: /Join our club/ })).toHaveCSS('background-color', 'rgb(51, 102, 153)');
  await expect(popup.locator('.luxe-artwork img')).toHaveAttribute('src', stillUrl);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const bounds = await popup.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(await popup.locator('.luxe-details').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
  await page.screenshot({ path: test.info().outputPath('luxe-popup-storefront.png') });
  await popup.getByRole('button', { name: /Join our club/ }).click();
  await expect(page).toHaveURL(shop + '/luxe');
  expect(state.errors).toEqual([]);
});

test('Luxe popup custom GIF switches to its still image when paused and uses the member copy', async ({ page }) => {
  const state = await fixture(page);
  Object.assign(state.content, { image: gifUrl, stillImage: stillUrl, memberTitle: 'Welcome to your club', memberTitleEmphasis: 'enjoy your perks.' });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(shop + '/');
  await page.getByRole('button', { name: 'Open Luxe membership' }).click();
  const popup = page.getByRole('dialog');
  await expect(popup.locator('.luxe-artwork img')).toHaveAttribute('src', gifUrl);
  await popup.getByRole('button', { name: 'Pause animations', exact: true }).click();
  await expect(popup.locator('.luxe-artwork img')).toHaveAttribute('src', stillUrl);
  await popup.getByRole('button', { name: 'Play animations', exact: true }).click();
  await expect(popup.locator('.luxe-artwork img')).toHaveAttribute('src', gifUrl);
  state.member = true;
  await page.evaluate(() => localStorage.setItem('token', 'local-shopper'));
  await page.reload();
  await page.getByRole('button', { name: 'Open Luxe membership' }).click();
  await expect(page.getByRole('heading', { name: /Welcome to your club/ })).toBeVisible();
  expect(state.errors).toEqual([]);
});

test('Luxe popup timing waits for consent, manual opening remains available and hiding removes it', async ({ page }) => {
  const state = await fixture(page, { consent: true });
  state.content.autoOpen = true; state.content.autoOpenDelaySeconds = 5;
  await page.goto(shop + '/');
  await expect(page.getByRole('region', { name: 'Cookie consent' })).toBeVisible();
  await page.clock.fastForward(10000);
  await expect(page.getByRole('button', { name: 'Close membership popup' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Reject optional', exact: true }).click();
  await page.clock.fastForward(4000);
  await expect(page.getByRole('button', { name: 'Close membership popup' })).toHaveCount(0);
  await page.clock.fastForward(1500);
  await expect(page.getByRole('button', { name: 'Close membership popup' })).toBeVisible();
  state.content.autoOpen = false;
  await page.reload();
  await expect(page.getByRole('button', { name: 'Open Luxe membership' })).toBeVisible();
  await page.clock.fastForward(15000);
  await expect(page.getByRole('button', { name: 'Close membership popup' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Open Luxe membership' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  state.content.enabled = false;
  await page.reload();
  await page.clock.fastForward(15000);
  await expect(page.getByRole('button', { name: 'Open Luxe membership' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Close membership popup' })).toHaveCount(0);
  expect(state.errors).toEqual([]);
});

test('Luxe popup upload and save failures keep unsaved edits available', async ({ page }) => {
  const state = await fixture(page);
  await page.goto(admin + '/luxe-popup');
  await page.getByLabel('Popup heading', { exact: true }).fill('Keep my edits');
  state.failUpload = true;
  await page.getByLabel('Upload Artwork GIF/image', { exact: true }).setInputFiles({ name: 'artwork.gif', mimeType: 'image/gif', buffer: gif });
  await expect(page.getByRole('alert')).toContainText('Upload limit reached');
  await expect(page.getByLabel('Artwork GIF/image', { exact: true })).toHaveValue(DEFAULT_LUXE_POPUP.image);
  state.failSave = true;
  await page.getByRole('button', { name: 'Save Luxe popup', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not save' })).toBeVisible();
  await expect(page.getByLabel('Popup heading', { exact: true })).toHaveValue('Keep my edits');
  await expect(page.getByRole('button', { name: 'Save Luxe popup', exact: true })).toBeEnabled();
  expect(state.saves).toHaveLength(0);
  expect(state.errors).toEqual([]);
});
