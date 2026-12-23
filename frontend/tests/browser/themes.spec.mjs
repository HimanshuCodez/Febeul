import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const shop = 'http://127.0.0.1:5177', admin = 'http://127.0.0.1:5178';
async function fixture(context, { activeTheme = 'christmas', legacy = null, role = 'admin', permissions = [], cached = null } = {}) {
  const state = { activeTheme, legacy, saves: [], errors: [], failSave: false, failLoad: false, delayed: false, release: null };
  await context.addInitScript(({ role, permissions, cached }) => {
    if (location.port === '5178') {
      localStorage.setItem('token', 'local-theme-editor'); localStorage.setItem('role', role); localStorage.setItem('permissions', JSON.stringify(permissions));
    }
    if (location.port === '5177') {
      localStorage.setItem('token', 'local-theme-shopper');
      if (cached !== null) localStorage.setItem('febeul.storefront-theme', JSON.stringify({ christmasEnabled: cached }));
    }
  }, { role, permissions, cached });
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname.startsWith('/theme-test/')) {
      const type = url.pathname.includes('desktop') ? 'desktop' : 'mobile';
      if (process.env.FEBEUL_CHRISTMAS_PREVIEW_ASSETS) return route.fulfill({ contentType: 'image/jpeg', body: await readFile(join(process.env.FEBEUL_CHRISTMAS_PREVIEW_ASSETS, type + '.jpg')) });
      return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${type === 'desktop' ? '1440 650' : '600 800'}"><rect width="100%" height="100%" fill="#e5d1c9"/><circle cx="70%" cy="45%" r="240" fill="#c8949a"/><text x="7%" y="48%" fill="#5c3040" font-size="45" font-family="Georgia">The Febeul collection</text></svg>` });
    }
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/cms/themeSettings') {
        if (state.failLoad) return route.fulfill({ status: 503, json: { success: false } });
        return route.fulfill({ json: { success: true, content: state.legacy === null ? { activeTheme: state.activeTheme, christmasEnabled: state.activeTheme === 'christmas' } : { christmasEnabled: state.legacy } } });
      }
      if (url.pathname === '/api/cms' && request.method() === 'POST') {
        const body = request.postDataJSON();
        if (body.name === 'themeSettings') {
          if (state.delayed) await new Promise(resolve => { state.release = resolve; });
          if (state.failSave) return route.fulfill({ status: 503, json: { success: false } });
          state.saves.push({ ...body, token: request.headers().token }); state.activeTheme = body.content.activeTheme; state.legacy = null;
          return route.fulfill({ json: { success: true, content: { activeTheme: state.activeTheme, christmasEnabled: state.activeTheme === 'christmas' } } });
        }
      }
      if (url.pathname === '/api/analytics/config') return route.fulfill({ json: { enabled: false } });
      if (url.pathname === '/api/user/profile') return route.fulfill({ json: { success: true, user: { _id: '650000000000000000000002', name: 'Local shopper', email: 'shopper@test.example', addresses: [] } } });
      if (url.pathname === '/api/cms/hero_carousel') return route.fulfill({ json: { success: true, content: { slides: [{ desktop: '/theme-test/desktop.jpg', mobile: '/theme-test/mobile.jpg', link: '/products' }], intervalSeconds: 8 } } });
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
  expect(state.saves[0]).toEqual({ name: 'themeSettings', content: { activeTheme: 'none' }, token: 'local-theme-editor' });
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
    await toggle.click();
    for (const control of await editor.getByRole('switch').all()) await expect(control).toBeDisabled();
    await expect.poll(() => typeof state.release).toBe('function'); state.release();
    await expect(toggle).not.toBeChecked(); await expect(toggle).toBeEnabled();
  } finally { state.release?.(); }
  expect(state.saves).toHaveLength(1); expect(state.errors).toEqual([]);
});

test('saved off settings survive refresh and polling applies changes without navigation', async ({ context }) => {
  const state = await fixture(context, { legacy: false, cached: true });
  const store = await context.newPage(); await store.clock.install(); await store.goto(shop);
  await expect(store.locator('header')).toBeVisible(); await expect(store.locator('.christmas-header, .christmas-snowfall')).toHaveCount(0);
  await store.reload(); await expect(store.locator('.christmas-header, .christmas-snowfall')).toHaveCount(0);
  state.legacy = null; state.activeTheme = 'new-year'; await store.clock.fastForward(16000);
  await expect(store.locator('.seasonal-atmosphere--new-year')).toHaveCount(1);
  state.failLoad = true; await store.clock.fastForward(16000);
  await expect(store.locator('.seasonal-atmosphere--new-year')).toHaveCount(1); expect(state.errors).toEqual([]);
});

test('the five theme switches replace each other, persist on reload and restore normal', async ({ context }) => {
  const state = await fixture(context, { legacy: false });
  const editor = await context.newPage(), store = await context.newPage();
  await editor.goto(admin + '/themes'); await store.goto(shop);
  await expect(editor.getByRole('switch')).toHaveCount(5);
  await expect(store.locator('header')).toHaveAttribute('data-active-theme', 'none');
  for (const [id, label] of [['new-year', 'New Year'], ['halloween', 'Halloween'], ['holi', 'Holi'], ['diwali', 'Diwali']]) {
    const toggle = editor.getByRole('switch', { name: `${label} theme`, exact: true });
    await toggle.click(); await expect(toggle).toBeChecked();
    await expect(editor.locator('[role="switch"][aria-checked="true"]')).toHaveCount(1);
    await store.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(store.locator('header')).toHaveAttribute('data-active-theme', id);
    await expect(store.locator(`.seasonal-atmosphere--${id}`)).toHaveCount(1);
    await expect(store.locator('.seasonal-atmosphere')).toHaveCount(1);
    await expect(store.locator('.christmas-lights, .christmas-hat, .christmas-snowfall')).toHaveCount(0);
    await editor.reload(); await expect(toggle).toBeChecked();
    expect(state.saves.at(-1).content).toEqual({ activeTheme: id });
  }
  await editor.screenshot({ path: test.info().outputPath('all-themes-admin.png'), fullPage: true });
  await editor.getByRole('button', { name: 'Restore normal theme', exact: true }).click();
  await expect(editor.locator('[role="switch"][aria-checked="true"]')).toHaveCount(0);
  await store.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(store.locator('header')).toHaveAttribute('data-active-theme', 'none');
  await expect(store.locator('.seasonal-atmosphere, .seasonal-garland, .seasonal-logo-mark')).toHaveCount(0);
  expect(await store.locator('[data-storefront-theme]').evaluate(element => element.style.length)).toBe(0);
  expect(state.errors).toEqual([]);
});

for (const theme of ['new-year', 'halloween', 'holi', 'diwali']) {
  for (const width of [320, 1440]) {
    test(`${theme} has a responsive navbar and homepage-only effects at ${width}px`, async ({ context }) => {
      const state = await fixture(context, { activeTheme: theme }); const store = await context.newPage();
      await store.setViewportSize({ width, height: 1000 }); await store.goto(shop);
      await expect(store.locator('header.seasonal-header')).toBeVisible();
      await expect(store.locator('.seasonal-garland')).toHaveCount(1);
      await expect(store.locator('.seasonal-atmosphere')).toHaveAttribute('data-theme', theme);
      expect(await store.locator('.seasonal-atmosphere').evaluate(element => getComputedStyle(element).pointerEvents)).toBe('none');
      expect(await store.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const background = await store.locator('.christmas-mainbar').evaluate(element => getComputedStyle(element).backgroundImage);
      expect(background).not.toBe('none');
      if (theme === 'holi') expect(await store.locator('.christmas-logo-link > img').evaluate(element => getComputedStyle(element).filter)).toBe('brightness(0)');
      await store.screenshot({ path: test.info().outputPath(`${theme}-${width}.png`) });
      if (width < 768) {
        await store.getByRole('button', { name: 'Open menu', exact: true }).click();
        await expect(store.getByRole('heading', { name: 'Menu', exact: true })).toBeVisible();
        await store.locator('header h2').filter({ hasText: /^Menu$/ }).locator('..').getByRole('button').click();
        await store.getByRole('button', { name: 'Open search', exact: true }).click();
        await expect(store.locator('header input:visible').first()).toBeVisible();
      } else {
        await store.locator('header input:visible').first().fill('satin');
        await expect(store.locator('header input:visible').first()).toHaveValue('satin');
      }
      await store.goto(shop + '/products');
      await expect(store.locator('header')).toHaveAttribute('data-active-theme', theme);
      await expect(store.locator('.seasonal-garland')).toHaveCount(1);
      await expect(store.locator('.seasonal-atmosphere, .christmas-snowfall')).toHaveCount(0);
      expect(await store.locator('.christmas-mainbar').evaluate(element => getComputedStyle(element).backgroundImage)).toBe(background);
      expect(state.errors).toEqual([]);
    });
  }
}

test('all new homepage effects respect reduced motion', async ({ context }) => {
  const state = await fixture(context, { activeTheme: 'new-year' }); const store = await context.newPage();
  await store.emulateMedia({ reducedMotion: 'reduce' }); await store.goto(shop);
  for (const theme of ['new-year', 'halloween', 'holi', 'diwali']) {
    state.activeTheme = theme; await store.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(store.locator('.seasonal-atmosphere')).toHaveAttribute('data-theme', theme);
    expect(await store.locator('.seasonal-particle').first().evaluate(element => getComputedStyle(element).animationName)).toBe('none');
  }
  expect(state.errors).toEqual([]);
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
