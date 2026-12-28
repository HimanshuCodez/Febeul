import { test, expect } from '@playwright/test';

const shop = 'http://127.0.0.1:5177', admin = 'http://127.0.0.1:5178';
const imageUrl = 'https://images.example.test/policy-example.png';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=', 'base64');
const routes = ['DataPrivacy', 'Faq', 'GiftWrapPolicy', 'GrievanceRedressals', 'LuxePolicy', 'PaymentPolicy', 'ReturnRefund', 'ReviewRating', 'TermsConditions', 'policy/custom-guide'];
async function fixture(page) {
  const state = { uploads: [], saves: [], errors: [], failUpload: false, policy: { policyName: 'ReturnRefund', pageTitle: 'Policy with images', content: [{ title: 'How it works', content: [{ type: 'paragraph', text: 'Existing policy paragraph.' }, { type: 'subheading', text: 'Existing subheading' }, { type: 'list', text: 'Existing list item.' }] }] } };
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => { if (location.port === '5178') { localStorage.setItem('token', 'local-policy-editor'); localStorage.setItem('role', 'admin'); } });
  page.on('pageerror', error => state.errors.push(error.message));
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (req.url() === imageUrl) return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="320"><rect width="1200" height="320" fill="#f9aeaf"/><text x="40" y="180" font-size="60">Policy image</text></svg>' });
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/policy/upload') {
        state.uploads.push({ token: req.headers().token, body: req.postDataBuffer().toString('latin1') });
        if (state.waitForUpload) await state.waitForUpload();
        return route.fulfill({ status: state.failUpload ? 502 : 200, json: state.failUpload ? { success: false, message: 'Image upload temporarily unavailable.' } : { success: true, imageUrl } });
      }
      if (url.pathname === '/api/policy' && req.method() === 'POST') { state.policy = req.postDataJSON(); state.saves.push(structuredClone(state.policy)); return route.fulfill({ status: 201, json: state.policy }); }
      if (url.pathname === '/api/policy') return route.fulfill({ json: [{ policyName: 'ReturnRefund', pageTitle: 'Return & Refund' }, { policyName: 'custom-guide', pageTitle: 'Custom guide' }] });
      if (url.pathname.startsWith('/api/policy/')) return route.fulfill({ json: state.policy });
      if (url.pathname === '/api/cms/luxePopup') return route.fulfill({ json: { success: true, content: { enabled: false } } });
      return route.fulfill({ json: { success: true, enabled: false, content: null, products: [], messages: [], coupons: [], wishlist: [], cartItems: [] } });
    }
    return [shop, admin].includes(url.origin) ? route.continue() : route.abort();
  });
  return state;
}

test('admin uploads, previews and saves an image, and all footer pages show it responsively', async ({ page }) => {
  const state = await fixture(page);
  await page.goto(admin + '/policy-update');
  await page.getByRole('combobox', { name: 'Select Page to Edit' }).selectOption('ReturnRefund');
  await expect(page.getByPlaceholder('Enter paragraph text...')).toHaveValue('Existing policy paragraph.');
  await page.getByRole('button', { name: 'Add Image', exact: true }).click();
  let release; const uploading = new Promise(resolve => { release = resolve; }); state.waitForUpload = () => uploading;
  try {
    await page.getByLabel('Upload policy image').setInputFiles({ name: 'policy-example.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByRole('button', { name: 'Uploading image...' })).toBeDisabled();
    await expect(page.getByRole('combobox', { name: 'Select Page to Edit' })).toBeDisabled();
    await page.getByLabel('Image description (alt text)').fill('Return packaging example');
    await page.getByLabel('Caption (optional)').fill('Keep the original label attached.');
  } finally { release(); }
  await expect(page.getByLabel('Image URL', { exact: true })).toHaveValue(imageUrl);
  await page.getByRole('button', { name: 'Live Preview' }).click();
  await expect(page.getByRole('img', { name: 'Return packaging example' })).toBeVisible();
  await expect(page.getByText('Keep the original label attached.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Edit Document' }).click();
  await page.getByRole('button', { name: 'Save All Changes' }).click();
  await expect.poll(() => state.saves.length).toBe(1);
  expect(state.uploads[0].token).toBe('local-policy-editor');
  expect(state.uploads[0].body).toContain('name="image"');
  expect(state.saves[0].content[0].content.map(item => item.type)).toEqual(['paragraph', 'subheading', 'list', 'image']);
  await page.reload(); await page.getByRole('combobox', { name: 'Select Page to Edit' }).selectOption('ReturnRefund');
  await expect(page.getByLabel('Image URL', { exact: true })).toHaveValue(imageUrl);
  await expect(page.getByLabel('Caption (optional)')).toHaveValue('Keep the original label attached.');
  for (const path of routes) {
    await page.goto(shop + '/' + path);
    const image = page.getByRole('img', { name: 'Return packaging example', exact: true });
    await expect(image).toBeVisible(); await expect(image).toHaveAttribute('src', imageUrl);
    await expect(page.getByText('Existing policy paragraph.', { exact: true })).toBeVisible();
    await expect(page.getByText('Existing list item.', { exact: true })).toBeVisible();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      const bounds = await image.boundingBox(); expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      if (path === 'ReturnRefund') await page.screenshot({ path: test.info().outputPath(`return-policy-${width}.png`), fullPage: true, animations: 'disabled' });
    }
  }
  expect(state.errors).toEqual([]);
});

test('unfinished images and failed uploads preserve text and existing images; images can be removed', async ({ page }) => {
  const state = await fixture(page);
  await page.goto(admin + '/policy-update'); await page.getByRole('combobox', { name: 'Select Page to Edit' }).selectOption('custom-guide');
  await expect(page.getByPlaceholder('Enter paragraph text...')).toHaveValue('Existing policy paragraph.');
  await page.getByRole('button', { name: 'Add Image', exact: true }).click();
  await page.getByRole('button', { name: 'Save All Changes' }).click();
  await expect(page.getByText('Upload an image or enter a valid image URL before saving.', { exact: true })).toBeVisible(); expect(state.saves).toHaveLength(0);
  await page.getByLabel('Image URL', { exact: true }).fill(imageUrl);
  state.failUpload = true;
  await page.getByLabel('Upload policy image').setInputFiles({ name: 'replacement.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByText('Image upload temporarily unavailable.', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Image URL', { exact: true })).toHaveValue(imageUrl);
  await page.getByLabel('Upload policy image').setInputFiles({ name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from('invalid') });
  await expect(page.getByText('Choose a JPG, PNG, WebP or GIF image.', { exact: true })).toBeVisible(); expect(state.uploads).toHaveLength(1);
  await page.getByRole('button', { name: 'Remove image', exact: true }).click();
  await page.getByRole('button', { name: 'Save All Changes' }).click();
  await expect.poll(() => state.saves.length).toBe(1);
  expect(state.saves[0].content[0].content.map(item => item.type)).toEqual(['paragraph', 'subheading', 'list']);
  expect(state.saves[0].policyName).toBe('custom-guide'); expect(state.errors).toEqual([]);
});
