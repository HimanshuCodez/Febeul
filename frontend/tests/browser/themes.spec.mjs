import { test, expect } from '@playwright/test';

const shop = 'http://127.0.0.1:5177', admin = 'http://127.0.0.1:5178';
async function fixture(context, { enabled = true, role = 'admin', permissions = [], cached = null } = {}) {
  const state = { enabled, saves: [], errors: [], failSave: false, failLoad: false, delayed: false, release: null };
  await context.addInitScript(({ role, permissions, cached }) => {
    if (location.port === '5178') {
      localStorage.setItem('token', 'local-theme-editor'); localStorage.setItem('role', role); localStorage.setItem('permissions', JSON.stringify(permissions));
    }
    if (location.port === '5177' && cached !== null) localStorage.setItem('febeul.storefront-theme', JSON.stringify({ christmasEnabled: cached }));
  }, { role, permissions, cached });
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/cms/themeSettings') {
        if (state.failLoad) return route.fulfill({ status: 503, json: { success: false } });
        return route.fulfill({ json: { success: true, content: { christmasEnabled: state.enabled } } });
      }
      if (url.pathname === '/api/cms' && request.method() === 'POST') {
        const body = request.postDataJSON();
        if (body.name === 'themeSettings') {
          if (state.delayed) await new Promise(resolve => { state.release = resolve; });
          if (state.failSave) return route.fulfill({ status: 503, json: { success: false } });
          state.saves.push({ ...body, token: request.headers().token }); state.enabled = body.content.christmasEnabled;
          return route.fulfill({ json: { success: true, content: { christmasEnabled: state.enabled } } });
        }
      }
      if (url.pathname === '/api/analytics/config') return route.fulfill({ json: { enabled: false } });
      if (url.pathname === '/api/cms/luxePopup') return route.fulfill({ json: { success: true, content: { enabled: false } } });
      return route.fulfill({ json: { success: true, enabled: false, content: null, products: [], cartItems: [], wishlist: [], tickets: [], coupons: [], messages: [] } });
    }
    return [shop, admin].includes(url.origin) ? route.continue() : route.abort();
  });
  context.on('page', page => page.on('pageerror', error => state.errors.push(error.message)));
  return state;
}

test('admin sidebar theme switch persists and updates the open storefront both ways', async ({ context }) => {
  const state = await fixture(context);
  const editor = await context.newPage(); const store = await context.newPage();
  await editor.goto(admin + '/themes');
  await expect(editor.getByRole('link', { name: 'Themes', exact: true })).toHaveAttribute('aria-current', 'page');
  const toggle = editor.getByRole('switch', { name: 'Christmas theme', exact: true });
  await expect(toggle).toBeChecked();
  await store.goto(shop); await expect(store.locator('.christmas-snowfall')).toHaveCount(1);
  await expect(store.locator('header.christmas-header')).toBeVisible();
  await toggle.click(); await expect(toggle).not.toBeChecked();
  expect(state.saves[0]).toEqual({ name: 'themeSettings', content: { christmasEnabled: false }, token: 'local-theme-editor' });
  await store.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(store.locator('.christmas-snowfall, .christmas-lights, .christmas-hat, .christmas-home')).toHaveCount(0);
  expect(await store.locator('header .christmas-mainbar').evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgb(249, 174, 175)');
  await editor.reload(); await expect(toggle).not.toBeChecked();
  await toggle.click(); await expect(toggle).toBeChecked();
  await store.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(store.locator('header.christmas-header')).toBeVisible();
  await expect(store.locator('.christmas-snowfall')).toHaveCount(1);
  await store.goto(shop + '/products');
  await expect(store.locator('.christmas-lights')).toHaveCount(1); await expect(store.locator('.christmas-snowfall')).toHaveCount(0);
  await editor.screenshot({ path: test.info().outputPath('themes-admin.png'), fullPage: true });
  expect(state.errors).toEqual([]);
});

test('failed updates preserve the confirmed setting and pending writes disable the switch', async ({ context }) => {
  const state = await fixture(context); const editor = await context.newPage(); await editor.goto(admin + '/themes');
  const toggle = editor.getByRole('switch', { name: 'Christmas theme' }); await expect(toggle).toBeChecked();
  state.failSave = true; await toggle.click();
  await expect(editor.getByRole('alert').first()).toBeVisible(); await expect(toggle).toBeChecked(); expect(state.saves).toEqual([]);
  state.failSave = false; state.delayed = true;
  try {
    await toggle.click(); await expect(toggle).toBeDisabled();
    await expect.poll(() => typeof state.release).toBe('function'); state.release();
    await expect(toggle).not.toBeChecked(); await expect(toggle).toBeEnabled();
  } finally { state.release?.(); }
  expect(state.saves).toHaveLength(1); expect(state.errors).toEqual([]);
});

test('saved off settings survive refresh and polling applies changes without navigation', async ({ context }) => {
  const state = await fixture(context, { enabled: false, cached: true });
  const store = await context.newPage(); await store.clock.install(); await store.goto(shop);
  await expect(store.locator('header')).toBeVisible(); await expect(store.locator('.christmas-header, .christmas-snowfall')).toHaveCount(0);
  await store.reload(); await expect(store.locator('.christmas-header, .christmas-snowfall')).toHaveCount(0);
  state.enabled = true; await store.clock.fastForward(16000);
  await expect(store.locator('.christmas-snowfall')).toHaveCount(1);
  state.failLoad = true; await store.clock.fastForward(16000);
  await expect(store.locator('.christmas-snowfall')).toHaveCount(1); expect(state.errors).toEqual([]);
});

test('staff need CMS permission to access Themes', async ({ context }) => {
  await fixture(context, { role: 'staff', permissions: ['/orders'] });
  const editor = await context.newPage(); await editor.goto(admin + '/themes');
  await expect(editor.getByRole('link', { name: 'Themes', exact: true })).toHaveCount(0);
  await expect(editor.getByRole('switch', { name: 'Christmas theme' })).toHaveCount(0);
});

test('theme load failure provides retry and never enables an unconfirmed switch', async ({ context }) => {
  const state = await fixture(context); state.failLoad = true;
  const editor = await context.newPage(); await editor.goto(admin + '/themes');
  await expect(editor.getByRole('alert')).toBeVisible();
  await expect(editor.getByRole('switch', { name: 'Christmas theme' })).toBeDisabled();
  state.failLoad = false; await editor.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(editor.getByRole('switch', { name: 'Christmas theme' })).toBeChecked();
});
