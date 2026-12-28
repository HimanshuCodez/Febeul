import { test, expect } from '@playwright/test';
const shop = 'http://127.0.0.1:5177', admin = 'http://127.0.0.1:5178';
const adminPage = event => event.startsWith('admin.stock') ? '/list' : event === 'admin.message' ? '/tickets' : event.startsWith('admin.review') ? '/reviews' : /admin\.(refund|return|critical|lost)/.test(event) ? '/return-requests' : event === 'admin.test' ? '/notifications' : event === 'admin.digest' ? '/' : '/orders';
const item = (index, event = 'order.placed') => ({ _id: String(index).padStart(24, '0'), event, category: event.startsWith('admin.stock') ? 'stock' : 'orders', priority: 'high', title: event === 'admin.order' ? 'New order' : `Order update ${index}`, body: 'Your order has an update. Sign in for details.', link: event.startsWith('admin.') ? adminPage(event) : '/order-detail/650000000000000000000011', createdAt: new Date(Date.now() - index * 60000).toISOString() });
const prefs = { marketingEmail: true, marketingPush: true, engagementEmail: true, engagementPush: true, sound: false, categories: {}, timezone: 'Asia/Kolkata', quietStart: 21, quietEnd: 9 };
async function mockApp(context, { signedIn = true, role = 'admin', count = 24, permission = 'default', decision = 'denied', holdSubscribe = false, permissionEvents = true, supported = true, staffPermissions = ['/tickets'] } = {}) {
  const state = { calls: [], errors: [], fail: false, subscribeFailures: 0, customer: Array.from({ length: count }, (_, i) => item(i + 1)), admin: [item(51, 'admin.order'), item(52, 'admin.stock.low')], preferences: { customer: { ...structuredClone(prefs), marketingEmail: true, marketingPush: true, engagementEmail: true, engagementPush: true }, admin: { ...structuredClone(prefs), sound: true } }, subscriptions: [], ticketCounts: {} };
  state.promotionSettings = { enabled: false, minDaily: 3, maxDaily: 4, startHour: 9, endHour: 21, minIntervalMinutes: 90, maxIntervalMinutes: 240, timezone: 'Asia/Kolkata', audience: 'all', cooldownHours: 24, missedGraceMinutes: 15 };
  state.promotionCampaigns = []; state.promotionHistory = []; state.promotionId = 0;
  await context.addInitScript(({ signedIn, role, permission, decision, holdSubscribe, permissionEvents, supported, staffPermissions }) => {
    if (signedIn && !localStorage.getItem('notification-test-logout')) { localStorage.setItem('token', 'local-notification-test'); localStorage.setItem('role', role); localStorage.setItem('userEmail', 'owner@notification.test'); localStorage.setItem('permissions', JSON.stringify(role === 'staff' ? staffPermissions : [])); }
    window.__sounds = 0; window.__permissionRequests = 0; window.__audioResumes = 0;
    window.__NativeAudioContext = window.AudioContext;
    window.AudioContext = class {
      constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = {}; }
      async resume() { window.__audioResumes++; this.state = 'running'; }
      createOscillator() { return { connect() {}, disconnect() {}, frequency: {}, start() { window.__sounds++; }, stop() { queueMicrotask(() => this.onended?.()); } }; }
      createGain() { return { connect() {}, disconnect() {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }; }
      async close() { this.state = 'closed'; }
    };
    window.__notificationDecision = decision; window.__permissionGestures = []; window.__workerRegistrations = 0;
    Object.defineProperty(window, 'Notification', { configurable: true, value: class {
      static get permission() { return localStorage.getItem('notification-test-permission') || permission; }
      static async requestPermission() {
        window.__permissionRequests++; window.__permissionGestures.push(navigator.userActivation.isActive);
        localStorage.setItem('notification-test-permission', window.__notificationDecision);
        window.__notificationPermissionStatus?.dispatchEvent(new Event('change'));
        return window.__notificationDecision;
      }
    } });
    window.__permissionQueries = 0;
    const permissionStatus = new EventTarget();
    Object.defineProperty(permissionStatus, 'state', { get: () => Notification.permission === 'default' ? 'prompt' : Notification.permission });
    window.__notificationPermissionStatus = permissionStatus;
    window.__setNotificationPermission = value => { localStorage.setItem('notification-test-permission', value); permissionStatus.dispatchEvent(new Event('change')); };
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: { async query() {
      window.__permissionQueries++;
      if (!permissionEvents) throw new TypeError('Permission events unavailable');
      return permissionStatus;
    } } });
    let registered = false, subscription; window.__unsubscribes = 0;
    window.__expireSubscription = () => { if (subscription) subscription.expirationTime = Date.now() - 1000; };
    const registration = { active: { postMessage() {} }, pushManager: {
      async getSubscription() { return subscription; },
      async subscribe() {
        if (holdSubscribe) await new Promise(resolve => { window.__finishSubscription = resolve; });
        subscription = { unsubscribe: async () => { window.__unsubscribes++; subscription = null; return true; }, toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/test-device', keys: { p256dh: 'test-public-key', auth: 'test-auth' } }) };
        return subscription;
      },
    } };
    const serviceWorker = new EventTarget();
    serviceWorker.getRegistration = async () => registered ? registration : undefined;
    serviceWorker.register = async () => { registered = true; window.__workerRegistrations++; return registration; };
    serviceWorker.ready = Promise.resolve(registration);
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: serviceWorker });
    if (!supported) Object.defineProperty(window, 'PushManager', { value: undefined, configurable: true });
    if (!supported) delete window.PushManager;
  }, { signedIn, role, permission, decision, holdSubscribe, permissionEvents, supported, staffPermissions });
  context.on('page', page => page.on('pageerror', error => state.errors.push(error.message)));
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname.startsWith('/api/')) {
      let body; try { body = req.postDataJSON(); } catch { /* GET */ }
      state.calls.push({ path: url.pathname, body, token: req.headers().token });
      const match = url.pathname.match(/^\/api\/notifications\/(customer|admin)(.*)$/);
      if (match) {
        const [, audience, path] = match;
        if (path.startsWith('/promotions/')) {
          if (path === '/promotions/settings') { if (body) state.promotionSettings = { ...state.promotionSettings, ...body }; return route.fulfill({ json: { success: true, settings: state.promotionSettings, readiness: { notificationsEnabled: true, pushConfigured: true, lastWorkerTick: new Date().toISOString() } } }); }
          if (path === '/promotions/campaigns') {
            if (body) { const campaign = { ...body, _id: String(++state.promotionId).padStart(24, '0'), createdAt: new Date().toISOString() }; state.promotionCampaigns.push(campaign); return route.fulfill({ status: 201, json: { success: true, campaign } }); }
            return route.fulfill({ json: { success: true, campaigns: state.promotionCampaigns } });
          }
          const campaignMatch = path.match(/^\/promotions\/campaigns\/([^/]+)(\/status)?$/);
          if (campaignMatch) {
            const campaign = state.promotionCampaigns.find(row => row._id === campaignMatch[1]);
            Object.assign(campaign, body);
            if (campaign.status === 'deleted') state.promotionCampaigns = state.promotionCampaigns.filter(row => row !== campaign);
            return route.fulfill({ json: { success: true, campaign } });
          }
          if (path === '/promotions/analytics') return route.fulfill({ json: { success: true, analytics: { totalSubscribedUsers: 12, activeSubscribedUsers: 10, activeSubscriptions: 14, totalScheduledNotifications: state.promotionHistory.length, sentToday: state.promotionHistory.filter(row => row.status === 'accepted').length, counts: { accepted: state.promotionHistory.filter(row => row.status === 'accepted').length }, report: [], dispatches: [], timezone: 'Asia/Kolkata' } } });
          if (path === '/promotions/history') return route.fulfill({ json: { success: true, items: state.promotionHistory.filter(row => (!url.searchParams.get('status') || row.status === url.searchParams.get('status')) && (!url.searchParams.get('campaign') || row.campaignId === url.searchParams.get('campaign')) && (!url.searchParams.get('audience') || row.targetAudience === url.searchParams.get('audience'))), next: null } });
        }
        if (path === '/feed') {
          if (state.fail) return route.fulfill({ status: 503, json: { success: false, message: 'Notifications temporarily unavailable.' } });
          const visible = audience === 'admin' && role === 'staff' ? state.admin.filter(row => row.link.split('?')[0] === '/tickets') : state[audience];
          let rows = visible.filter(row => !url.searchParams.get('category') || row.category === url.searchParams.get('category'));
          const before = url.searchParams.get('before'); if (before) rows = rows.slice(rows.findIndex(row => row._id === before) + 1);
          const unread = visible.filter(row => !row.readAt);
          const unreadByPage = {};
          for (const row of unread) { const page = row.link.split('?')[0]; unreadByPage[page] = (unreadByPage[page] || 0) + 1; }
          return route.fulfill({ json: { success: true, items: rows.slice(0, 20), unread: unread.length, ...(audience === 'admin' ? { unreadByPage } : {}), next: rows.length > 20 ? rows[19]._id : null } });
        }
        if (path === '/read-page') {
          if (role === 'staff' && body.page !== '/tickets') return route.fulfill({ status: 403, json: { success: false, message: 'Access denied.' } });
          let updated = 0;
          state.admin.forEach(row => { if (!row.readAt && row.link.split('?')[0] === body.page && new Date(row.createdAt) <= new Date()) { row.readAt = new Date().toISOString(); updated++; } });
          return route.fulfill({ json: { success: true, updated } });
        }
        if (path === '/read') { state[audience].forEach(row => { if (body.all || row._id === body.id) row.readAt = new Date().toISOString(); }); return route.fulfill({ json: { success: true } }); }
        if (path === '/preferences') {
          if (body) state.preferences[audience] = { ...state.preferences[audience], ...body };
          return route.fulfill({ json: { success: true, preferences: state.preferences[audience], categories: audience === 'admin' ? ['orders', 'stock'] : ['account', 'orders', 'engagement', 'marketing'], pushAvailable: true, emailAvailable: true, publicKey: 'test-public-key', devices: 0 } });
        }
        if (path === '/campaigns') return route.fulfill({ json: { success: true, campaigns: [{ _id: 'campaign-test', kind: 'sale', segment: 'luxe', status: 'completed' }], report: [{ _id: { campaignId: 'campaign-test', status: 'accepted' }, count: 3, clicks: 1 }] } });
        if (path === '/subscribe') {
          if (state.subscribeFailures > 0) { state.subscribeFailures--; return route.fulfill({ status: 503, json: { success: false, message: 'Device connection temporarily unavailable.' } }); }
          state.subscriptions.push({ audience, token: req.headers().token, body }); return route.fulfill({ json: { success: true } });
        }
        return route.fulfill({ json: { success: true } });
      }
      if (url.pathname === '/api/user/profile') return route.fulfill({ json: { success: true, user: { _id: '650000000000000000000001', name: 'Test Buyer', email: 'buyer@notification.test', addresses: [] } } });
      if (url.pathname === '/api/ticket/admin-unread') return route.fulfill({ json: { success: true, counts: state.ticketCounts } });
      if (url.pathname === '/api/user/auth-config') return route.fulfill({ json: { success: true, turnstile: { enabled: false, siteKey: null } } });
      if (url.pathname === '/api/analytics/config') return route.fulfill({ json: { success: true, enabled: false } });
      return route.fulfill({ json: { success: true, content: null, products: [], cartItems: [], wishlist: [], orders: [], returns: [], coupons: [], tickets: [], messages: [] } });
    }
    if (![shop, admin].includes(url.origin)) return route.abort();
    return route.continue();
  });
  return state;
}

test('customer bell shows unread count, supports native dialog, pagination and read actions', async ({ page, context }) => {
  const state = await mockApp(context);
  await page.goto(shop + '/profile');
  const bell = page.getByRole('button', { name: 'Notifications, 24 unread', exact: true });
  await expect(bell).toBeVisible(); await bell.click();
  const dialog = page.getByRole('dialog', { name: 'Notifications', exact: true });
  await expect(dialog).toBeVisible(); await expect(dialog.getByRole('listitem')).toHaveCount(20);
  await dialog.getByRole('button', { name: 'Load more' }).click(); await expect(dialog.getByRole('listitem')).toHaveCount(24);
  await dialog.getByRole('button', { name: 'Mark as read', exact: true }).first().click();
  await expect(dialog.getByText('23 unread', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Mark all as read' }).click(); await expect(dialog.getByText('0 unread', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(page.locator('.nf-bell')).toBeFocused();
  expect(state.customer.every(row => row.readAt)).toBe(true); expect(state.errors).toEqual([]);
});

test('customer history destinations open notification history from the bell', async ({ page, context }) => {
  const state = await mockApp(context);
  state.customer = [{ ...item(801), link: '/notifications', title: 'Test push notification' }];
  await page.goto(shop + '/profile');
  await page.getByRole('button', { name: 'Notifications, 1 unread', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Notifications', exact: true });
  await dialog.getByRole('button', { name: 'View update', exact: true }).click();
  await expect(page).toHaveURL(shop + '/notifications');
  await expect(page.getByRole('region', { name: 'Your notifications' }).getByText('Test push notification', { exact: true })).toBeVisible();
  expect(state.customer[0].readAt).toBeTruthy();
  expect(state.errors).toEqual([]);
});

test('customer history offers a promotion toggle and the bell stays beside Help on desktop and mobile', async ({ page, context }) => {
  const state = await mockApp(context, { count: 0, permission: 'denied' });
  await page.goto(shop + '/notifications');
  const center = page.getByRole('region', { name: 'Your notifications', exact: true });
  await expect(center.getByText('You’re all caught up. New updates will appear here.')).toBeVisible();
  await expect(center.getByRole('navigation', { name: 'Notification views' })).toHaveCount(0);
  await expect(center.getByRole('checkbox', { name: 'Receive promotional browser notifications' })).toBeChecked();
  await expect(center.locator('select, fieldset')).toHaveCount(0);
  await expect(center.getByRole('button', { name: /Settings|Enable on this device|Disable on this device|Save preferences/ })).toHaveCount(0);
  const help = page.locator('header a[href="/support"]');
  const bell = page.locator('header .nf-bell');
  await expect(bell).toHaveCount(1);
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(help).toBeVisible(); await expect(bell).toBeVisible();
    const helpBox = await help.boundingBox(), bellBox = await bell.boundingBox();
    expect(bellBox.x).toBeGreaterThanOrEqual(helpBox.x + helpBox.width);
    expect(bellBox.x + bellBox.width).toBeLessThanOrEqual(width);
    expect(Math.abs(bellBox.y + bellBox.height / 2 - helpBox.y - helpBox.height / 2)).toBeLessThan(2);
    await bell.click();
    const dialog = page.getByRole('dialog', { name: 'Notifications', exact: true });
    await expect(dialog.getByRole('button', { name: 'Settings', exact: true })).toHaveCount(0);
    await expect(dialog.locator('input, select, fieldset')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close notifications' }).click();
  }
  expect(await page.evaluate(() => window.__permissionRequests)).toBe(0);
  expect(state.calls.filter(call => call.path.endsWith('/customer/preferences') && call.body)).toHaveLength(0);
  expect(await center.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('customer-notifications-mobile.png') });
  expect(state.errors).toEqual([]);
});

test('history reports errors with retry and signed-out visitors receive a sign-in link', async ({ page, context }) => {
  const state = await mockApp(context); state.fail = true;
  await page.goto(shop + '/notifications');
  const center = page.getByRole('region', { name: 'Your notifications', exact: true });
  await expect(center.getByRole('alert')).toContainText('temporarily unavailable');
  state.fail = false; await center.getByRole('button', { name: 'Retry' }).click();
  await expect(center.getByRole('listitem')).toHaveCount(20);
  await page.evaluate(() => { localStorage.removeItem('token'); localStorage.setItem('notification-test-logout', 'true'); }); await page.reload();
  await expect(page.getByRole('link', { name: 'Sign in to view your notifications' })).toHaveAttribute('href', '/auth');
  expect(state.errors).toEqual([]);
});

test('admin history filters categories, reports campaigns and never sounds for initial unread orders', async ({ page, context }) => {
  const state = await mockApp(context);
  await page.goto(admin + '/notifications');
  const center = page.getByRole('region', { name: 'Admin notifications', exact: true });
  await expect(center.getByRole('listitem')).toHaveCount(2); expect(await page.evaluate(() => window.__sounds)).toBe(0);
  await center.getByLabel('Category', { exact: false }).selectOption('stock'); await expect(center.getByRole('listitem')).toHaveCount(1);
  await center.getByLabel('Category', { exact: false }).selectOption(''); await expect(center.getByRole('listitem')).toHaveCount(2);
  await center.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(center.getByRole('checkbox', { name: /Play a sound/ })).toBeChecked();
  const categoryChannels = center.locator('.nf-category input[type="checkbox"]');
  await expect(categoryChannels).toHaveCount(4);
  for (const checkbox of await categoryChannels.all()) await expect(checkbox).toBeChecked();
  await center.getByRole('button', { name: 'History', exact: true }).click();
  state.admin.unshift(item(53, 'admin.order'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(center.getByRole('listitem')).toHaveCount(3);
  // The navbar alone plays sound; opening history must not duplicate it.
  expect(await page.evaluate(() => window.__sounds)).toBe(1);
  await center.getByRole('button', { name: 'Campaigns', exact: true }).click();
  await center.getByRole('button', { name: 'Refresh delivery report' }).click();
  await expect(center.getByText('completed · 3 provider-accepted · 1 clicked')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 }); await center.screenshot({ path: test.info().outputPath('admin-history-mobile.png') });
  expect(state.errors).toEqual([]);
});

test('admin logout detaches the current device and staff do not receive campaign controls', async ({ page, context }) => {
  const state = await mockApp(context, { role: 'staff' });
  await page.addInitScript(() => localStorage.setItem('febeul-notification-device', 'local-test-device-0001'));
  await page.goto(admin + '/notifications');
  await expect(page.getByRole('region', { name: 'Admin notifications' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Campaigns', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Logout', exact: true }).click();
  await expect.poll(() => state.calls.filter(call => call.path.endsWith('/admin/detach')).length).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem('token'))).toBe(''); expect(state.errors).toEqual([]);
});

test('every new admin notification type sounds once and push refreshes without waiting for the poll', async ({ page, context }) => {
  const state = await mockApp(context);
  await page.goto(admin + '/notifications');
  const center = page.getByRole('region', { name: 'Admin notifications', exact: true });
  await expect(center.getByRole('listitem')).toHaveCount(2);
  expect(await page.evaluate(() => window.__sounds)).toBe(0);
  await center.getByRole('button', { name: 'History', exact: true }).click();
  expect(await page.evaluate(() => window.__audioResumes)).toBeGreaterThan(0);
  const events = ['admin.stock.low', 'admin.message', 'admin.refund', 'admin.critical', 'admin.review.low', 'admin.digest', 'admin.test', 'admin.order'];
  for (const [index, event] of events.entries()) {
    state.admin.unshift(item(100 + index, event));
    await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'febeul-notification-received', audience: 'admin' } })));
    await expect(center.getByRole('listitem')).toHaveCount(3 + index);
    await expect.poll(() => page.evaluate(() => window.__sounds)).toBe(index + 1);
  }
  await page.evaluate(() => {
    navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'febeul-notification-received', audience: 'admin' } }));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => window.__sounds)).toBe(events.length);
  expect(state.errors).toEqual([]);
});

test('saving sound settings updates the navbar immediately and respects muting for every event', async ({ page, context }) => {
  const state = await mockApp(context); state.preferences.admin.sound = false;
  await page.goto(admin + '/notifications');
  const center = page.getByRole('region', { name: 'Admin notifications', exact: true });
  await expect(center.getByRole('listitem')).toHaveCount(2);
  await center.getByRole('button', { name: 'Settings', exact: true }).click();
  const sound = center.getByRole('checkbox', { name: 'Play a sound for every new admin notification', exact: true });
  await sound.check();
  await center.getByRole('button', { name: 'Save preferences', exact: true }).click();
  await expect(center.getByRole('status')).toContainText('saved');
  state.admin.unshift(item(101, 'admin.message'));
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'febeul-notification-received', audience: 'admin' } })));
  await expect.poll(() => page.evaluate(() => window.__sounds)).toBe(1);
  await sound.uncheck();
  await center.getByRole('button', { name: 'Save preferences', exact: true }).click();
  await expect(center.getByRole('status')).toContainText('saved');
  state.admin.unshift(item(102, 'admin.refund'));
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'febeul-notification-received', audience: 'admin' } })));
  await expect(page.locator('.nf-bell')).toHaveAttribute('aria-label', 'Notifications, 4 unread');
  expect(await page.evaluate(() => window.__sounds)).toBe(1);
  await center.getByRole('button', { name: 'Test sound', exact: true }).click();
  await expect(center.getByRole('status')).toContainText('Test sound played');
  expect(await page.evaluate(() => window.__sounds)).toBe(2);
  expect(state.preferences.admin.sound).toBe(false);
  expect(state.errors).toEqual([]);
});

test('Test sound unlocks and plays through the real browser AudioContext', async ({ page, context }) => {
  const state = await mockApp(context);
  await page.goto(admin + '/notifications');
  const center = page.getByRole('region', { name: 'Admin notifications', exact: true });
  await center.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.evaluate(() => {
    const Native = window.__NativeAudioContext;
    window.AudioContext = class extends Native {
      constructor(...args) { super(...args); window.__realAudioContext = this; }
    };
  });
  await center.getByRole('button', { name: 'Test sound', exact: true }).click();
  await expect(center.getByRole('status')).toContainText('Test sound played');
  expect(await page.evaluate(() => window.__realAudioContext.state)).toBe('running');
  expect(state.errors).toEqual([]);
});

test('blocked audio gives a useful error and releases the Test sound button', async ({ page, context }) => {
  const state = await mockApp(context);
  await page.goto(admin + '/notifications');
  const center = page.getByRole('region', { name: 'Admin notifications', exact: true });
  await center.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.evaluate(() => {
    const Audio = window.AudioContext;
    window.AudioContext = class extends Audio { resume() { return new Promise(() => {}); } };
  });
  await center.getByRole('button', { name: 'Test sound', exact: true }).click();
  await expect(center.getByRole('alert')).toContainText('Allow sound for this site');
  await expect(center.getByRole('button', { name: 'Test sound', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.__sounds)).toBe(0);
  expect(state.errors).toEqual([]);
});

test('a category filter does not silence new notifications from other categories', async ({ page, context }) => {
  const state = await mockApp(context);
  await page.goto(admin + '/notifications');
  await expect(page.getByRole('region', { name: 'Admin notifications', exact: true }).getByRole('listitem')).toHaveCount(2);
  await page.locator('.nf-bell').click();
  const dialog = page.getByRole('dialog', { name: 'Notifications', exact: true });
  await dialog.getByLabel('Category', { exact: false }).selectOption('stock');
  await expect(dialog.getByRole('listitem')).toHaveCount(1);
  state.admin.unshift(item(200, 'admin.message'));
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'febeul-notification-received', audience: 'admin' } })));
  await expect(page.locator('.nf-bell')).toHaveAttribute('aria-label', 'Notifications, 3 unread');
  await expect.poll(() => page.evaluate(() => window.__sounds)).toBe(1);
  await expect(dialog.getByRole('listitem')).toHaveCount(1);
  expect(state.errors).toEqual([]);
});

for (const [audience, site] of [['customer', shop], ['admin', admin]]) {
  test(`${audience} requests notification permission on the first click and automatically registers the signed-in device`, async ({ page, context }) => {
    const state = await mockApp(context, { decision: 'granted' });
    await page.goto(site + '/notifications');
    const center = page.getByRole('region', { name: audience === 'admin' ? 'Admin notifications' : 'Your notifications', exact: true });
    await expect(center.getByRole('listitem').first()).toBeVisible();
    expect(await page.evaluate(() => window.__permissionRequests)).toBe(0);
    await center.getByRole('heading', { name: 'Notifications', exact: true }).click();
    if (audience === 'customer') {
      expect(await page.evaluate(() => window.__permissionRequests)).toBe(0);
      await page.getByRole('dialog', { name: 'Stay in the know' }).getByRole('button', { name: 'Enable notifications', exact: true }).click();
    }
    await expect.poll(() => state.subscriptions.filter(row => row.audience === audience).length).toBe(1);
    expect(await page.evaluate(() => window.__permissionRequests)).toBe(1);
    expect(await page.evaluate(() => window.__permissionGestures)).toEqual([true]);
    if (audience === 'admin') await center.getByRole('button', { name: 'Settings', exact: true }).click();
    else await center.getByRole('heading', { name: 'Notifications', exact: true }).click();
    expect(await page.evaluate(() => window.__permissionRequests)).toBe(1);
    expect(state.subscriptions[0].token).toBe('local-notification-test');
    expect(state.errors).toEqual([]);
  });

  test(`${audience} guests can allow notifications before login and their device attaches after sign-in`, async ({ page, context }) => {
    const state = await mockApp(context, { signedIn: false, decision: 'granted' });
    await page.goto(site + (audience === 'customer' ? '/auth' : '/'));
    await expect(page.getByRole('textbox').first()).toBeVisible();
    await page.locator('body').click({ position: { x: 10, y: 10 } });
    if (audience === 'customer') await page.getByRole('dialog', { name: 'Stay in the know' }).getByRole('button', { name: 'Enable notifications', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.__permissionRequests)).toBe(1);
    expect(state.subscriptions).toHaveLength(0);
    await page.evaluate(() => { localStorage.setItem('token', 'local-notification-test'); localStorage.setItem('role', 'admin'); });
    await page.goto(site + '/notifications');
    await expect.poll(() => state.subscriptions.filter(row => row.audience === audience).length).toBe(1);
    expect(await page.evaluate(() => window.__permissionRequests)).toBe(0);
    expect(state.errors).toEqual([]);
  });
}

test('customer offer preferences save opt-outs and browser permissions are explained without prompting again', async ({ page, context }) => {
  const state = await mockApp(context, { permission: 'denied', count: 0 });
  await page.goto(shop + '/notifications');
  const section = page.getByRole('region', { name: 'Promotional notifications' });
  await expect(section.getByText(/Notifications are blocked/)).toBeVisible();
  await expect(section.getByRole('button', { name: 'Enable browser notifications', exact: true })).toBeDisabled();
  const toggle = section.getByRole('checkbox', { name: 'Receive promotional browser notifications' });
  await toggle.uncheck(); await expect(page.getByRole('status')).toContainText('Promotional alerts disabled');
  expect(state.preferences.customer.marketingPush).toBe(false);
  expect(state.preferences.customer.categories.marketing.push).toBe(false);
  await page.reload(); await expect(toggle).not.toBeChecked();
  await toggle.check(); await expect(page.getByRole('status')).toContainText('Promotional alerts enabled');
  expect(state.preferences.customer.marketingPush).toBe(true);
  expect(await page.evaluate(() => window.__permissionRequests)).toBe(0);
  expect(state.errors).toEqual([]);
});

test('customer soft permission card respects Not now across reloads and a seven-day cooldown', async ({ page, context }) => {
  const state = await mockApp(context, { permission: 'default' });
  await page.goto(shop + '/notifications');
  await page.getByRole('heading', { name: 'Notifications', exact: true }).click();
  const prompt = page.getByRole('dialog', { name: 'Stay in the know' });
  await expect(prompt).toBeVisible();
  expect(await page.evaluate(() => window.__permissionRequests)).toBe(0);
  await prompt.getByRole('button', { name: 'Not now' }).click();
  await expect(prompt).toHaveCount(0);
  await page.evaluate(() => sessionStorage.clear()); await page.reload();
  await page.getByRole('heading', { name: 'Notifications', exact: true }).click();
  await expect(prompt).toHaveCount(0); expect(await page.evaluate(() => window.__permissionRequests)).toBe(0);
  expect(state.errors).toEqual([]);
});

test('unsupported browsers show a helpful fallback and never request permission', async ({ page, context }) => {
  const state = await mockApp(context, { supported: false });
  await page.goto(shop + '/notifications');
  await expect(page.getByText('Browser notifications are unavailable here.', { exact: false })).toBeVisible();
  await page.getByRole('heading', { name: 'Notifications', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Stay in the know' })).toHaveCount(0);
  expect(await page.evaluate(() => window.__permissionRequests)).toBe(0); expect(state.subscriptions).toHaveLength(0); expect(state.errors).toEqual([]);
});

test('explicit customer enable starts one native prompt without also opening the permission card', async ({ page, context }) => {
  const state = await mockApp(context, { decision: 'granted' });
  await page.goto(shop + '/notifications');
  await page.getByRole('button', { name: 'Enable browser notifications', exact: true }).click();
  await expect.poll(() => state.subscriptions.length).toBe(1);
  await expect(page.getByRole('dialog', { name: 'Stay in the know' })).toHaveCount(0);
  expect(await page.evaluate(() => window.__permissionRequests)).toBe(1);
  expect(state.errors).toEqual([]);
});

test('automatic promotional permission UI stays out of cart, checkout, and form interactions', async ({ page, context }) => {
  const state = await mockApp(context, { signedIn: false });
  await page.goto(shop + '/auth');
  await page.getByRole('textbox').first().click();
  await expect(page.getByRole('dialog', { name: 'Stay in the know' })).toHaveCount(0);
  for (const path of ['/cart', '/Checkout']) {
    await page.goto(shop + path);
    await page.locator('body').click({ position: { x: 10, y: 10 } });
    await expect(page.getByRole('dialog', { name: 'Stay in the know' })).toHaveCount(0);
  }
  expect(await page.evaluate(() => window.__permissionRequests)).toBe(0);
  expect(state.subscriptions).toHaveLength(0); expect(state.errors).toEqual([]);
});

test('expired subscriptions are replaced and explicit device removal unsubscribes in the browser', async ({ page, context }) => {
  const state = await mockApp(context, { permission: 'granted' });
  await page.goto(shop + '/notifications');
  await expect.poll(() => state.subscriptions.length).toBe(1);
  await page.evaluate(() => { window.__expireSubscription(); window.dispatchEvent(new Event('focus')); });
  await expect.poll(() => state.subscriptions.length).toBe(2);
  expect(await page.evaluate(() => window.__unsubscribes)).toBe(1);
  await page.getByRole('button', { name: 'Disable browser notifications', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('disabled on this device');
  expect(await page.evaluate(() => window.__unsubscribes)).toBe(2);
  expect(state.calls.some(call => call.path.endsWith('/customer/detach'))).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  expect(state.subscriptions).toHaveLength(2); expect(state.errors).toEqual([]);
});

test('admin manages scheduling and complete campaign lifecycle with filterable history', async ({ page, context }) => {
  const state = await mockApp(context, { permission: 'denied' });
  state.promotionHistory.push({ _id: 'history-one', campaignName: 'Old campaign', targetAudience: 'all', globalAudience: 'customers', dueAt: new Date().toISOString(), status: 'accepted', errorCode: '' }, { _id: 'history-two', campaignName: 'Expired campaign', targetAudience: 'new', globalAudience: 'all', dueAt: new Date().toISOString(), status: 'failed', errorCode: 'HTTP_410' });
  await page.goto(admin + '/push-notifications');
  await expect(page.getByRole('heading', { name: 'Push Notification Management' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Enable automated promotional pushes' }).check();
  await page.getByRole('button', { name: 'Save automation settings', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Automation settings saved');
  expect(state.promotionSettings.enabled).toBe(true);
  await page.getByRole('button', { name: 'Create campaign', exact: true }).click();
  const editor = page.getByRole('form', { name: 'Campaign editor' });
  await editor.getByLabel('Campaign name', { exact: true }).fill('New arrivals');
  await editor.getByLabel('Notification title', { exact: true }).fill('Explore new arrivals');
  await editor.getByLabel('Notification message', { exact: true }).fill('Discover your next favourite style.');
  await editor.getByLabel('Click destination URL', { exact: true }).fill('/products/nightwear');
  await editor.getByLabel('Image URL (optional)', { exact: true }).fill('https://images.example.test/banner.webp');
  await editor.getByLabel('Campaign start', { exact: false }).fill('2026-12-28T09:00');
  await editor.getByLabel('Campaign end', { exact: true }).fill('2027-12-28T21:00');
  await editor.getByLabel('Priority', { exact: true }).fill('8');
  await editor.getByLabel('Campaign audience', { exact: true }).selectOption('new');
  await editor.getByRole('button', { name: 'Save campaign', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Campaign saved');
  expect(state.promotionCampaigns).toHaveLength(1); expect(state.promotionCampaigns[0].status).toBe('paused');
  const campaigns = page.getByRole('region', { name: 'Promotional campaigns', exact: true });
  await campaigns.getByRole('button', { name: 'Activate', exact: true }).click();
  await expect(campaigns.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await campaigns.getByRole('button', { name: 'Edit New arrivals', exact: true }).click();
  await editor.getByLabel('Campaign name', { exact: true }).fill('New arrivals updated');
  await editor.getByRole('button', { name: 'Save campaign', exact: true }).click();
  await expect(campaigns.getByText('New arrivals updated', { exact: false })).toBeVisible();
  await campaigns.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(campaigns.getByRole('button', { name: 'Activate', exact: true })).toBeVisible();
  const history = page.getByRole('region', { name: 'Dispatch history', exact: true });
  await expect(history.getByRole('cell', { name: 'Existing customers', exact: true })).toBeVisible();
  await history.getByLabel('Filter status', { exact: true }).selectOption('failed');
  await expect(history.getByText('HTTP_410', { exact: true })).toBeVisible(); await expect(history.getByText('Old campaign', { exact: true })).toHaveCount(0);
  await campaigns.getByRole('button', { name: 'Delete New arrivals updated', exact: true }).click();
  await campaigns.getByRole('button', { name: 'Confirm delete campaign', exact: true }).click();
  await expect(campaigns.getByText('No campaigns yet.', { exact: false })).toBeVisible(); expect(state.promotionCampaigns).toHaveLength(0);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('push-management-mobile.png'), fullPage: true });
  expect(state.errors).toEqual([]);
});

test('push management navigation follows staff permissions', async ({ page, context }) => {
  const state = await mockApp(context, { role: 'staff', staffPermissions: ['/push-notifications'], permission: 'denied' });
  await page.goto(admin + '/push-notifications');
  await expect(page.getByRole('heading', { name: 'Push Notification Management' })).toBeVisible();
  await expect(page.locator('.admin-sidebar-shell:visible').getByRole('link', { name: 'Push Notifications', exact: true })).toBeVisible();
  expect(state.errors).toEqual([]);
});

test('customer registers after allowing notifications in browser site controls without reloading', async ({ page, context }) => {
  const state = await mockApp(context, { permission: 'denied' });
  await page.goto(shop + '/notifications');
  await expect.poll(() => page.evaluate(() => window.__permissionQueries)).toBeGreaterThan(0);
  expect(state.subscriptions).toHaveLength(0);
  await page.evaluate(() => window.__setNotificationPermission('granted'));
  await expect.poll(() => state.subscriptions.filter(row => row.audience === 'customer').length).toBe(1);
  expect(await page.evaluate(() => window.__permissionRequests)).toBe(0);
  expect(await page.evaluate(() => window.__workerRegistrations)).toBe(1);
  await expect(page.getByRole('region', { name: 'Your notifications' }).getByRole('button', { name: 'Settings', exact: true })).toHaveCount(0);
  expect(state.errors).toEqual([]);
});

test('focus retries customer registration when permission change events are unavailable', async ({ page, context }) => {
  const state = await mockApp(context, { permission: 'denied', permissionEvents: false });
  await page.goto(shop + '/notifications');
  await expect.poll(() => page.evaluate(() => window.__permissionQueries)).toBeGreaterThan(0);
  await page.evaluate(() => { window.__setNotificationPermission('granted'); window.dispatchEvent(new Event('focus')); });
  await expect.poll(() => state.subscriptions.length).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  expect(state.subscriptions).toHaveLength(1);
  expect(await page.evaluate(() => window.__permissionRequests)).toBe(0);
  expect(state.errors).toEqual([]);
});

test('customer registration errors offer a retry without exposing notification settings', async ({ page, context }) => {
  const state = await mockApp(context, { permission: 'granted' }); state.subscribeFailures = 1;
  await page.goto(shop + '/notifications');
  const center = page.getByRole('region', { name: 'Your notifications' });
  await expect(center.getByRole('alert')).toContainText('We couldn’t connect browser notifications');
  expect(state.subscriptions).toHaveLength(0);
  await center.getByRole('button', { name: 'Retry browser notifications', exact: true }).click();
  await expect.poll(() => state.subscriptions.length).toBe(1);
  await expect(center.getByRole('alert')).toHaveCount(0);
  await expect(center.locator('select, fieldset')).toHaveCount(0);
  await expect(center.getByRole('checkbox', { name: 'Receive promotional browser notifications' })).toBeVisible();
  expect(state.calls.filter(call => call.path.endsWith('/customer/subscribe'))).toHaveLength(2);
  expect(await page.evaluate(() => window.__permissionRequests)).toBe(0);
  expect(state.errors).toEqual([]);
});

test('failed customer registration retries automatically and stops rebinding after success', async ({ page, context }) => {
  const state = await mockApp(context, { permission: 'granted' }); state.subscribeFailures = 1;
  await page.clock.install();
  await page.goto(shop + '/notifications');
  const center = page.getByRole('region', { name: 'Your notifications' });
  await expect(center.getByRole('alert')).toBeVisible();
  await page.clock.fastForward(30000);
  await expect.poll(() => state.subscriptions.length).toBe(1);
  await expect(center.getByRole('alert')).toHaveCount(0);
  await page.clock.fastForward(60000);
  expect(state.subscriptions).toHaveLength(1);
  expect(await page.evaluate(() => window.__workerRegistrations)).toBe(2);
  expect(state.errors).toEqual([]);
});

test('customer registration retries preserve an existing device opt-out', async ({ page, context }) => {
  const state = await mockApp(context, { permission: 'granted' });
  await context.addInitScript(() => localStorage.setItem('febeul-push:customer:unknown', 'disabled'));
  await page.goto(shop + '/notifications');
  await expect.poll(() => page.evaluate(() => window.__permissionQueries)).toBeGreaterThan(0);
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('online')); window.__setNotificationPermission('granted'); });
  expect(state.subscriptions).toHaveLength(0);
  expect(await page.evaluate(() => localStorage.getItem('febeul-push:customer:unknown'))).toBe('disabled');
  expect(state.errors).toEqual([]);
});

test('already blocked browsers are not repeatedly asked for permission', async ({ page, context }) => {
  const state = await mockApp(context, { permission: 'denied' });
  await page.goto(admin + '/notifications');
  const center = page.getByRole('region', { name: 'Admin notifications', exact: true });
  await center.getByRole('button', { name: 'Settings', exact: true }).click();
  await center.getByRole('button', { name: 'Enable on this device', exact: true }).click();
  await expect(center.getByRole('alert')).toContainText('blocked');
  expect(await page.evaluate(() => window.__permissionRequests)).toBe(0);
  expect(state.subscriptions).toHaveLength(0);
  expect(state.errors).toEqual([]);
});

test('a dismissed admin automatic request waits before asking again and manual enabling remains available', async ({ page, context }) => {
  const state = await mockApp(context, { decision: 'default' });
  await page.goto(admin + '/notifications');
  const center = page.getByRole('region', { name: 'Admin notifications', exact: true });
  await center.getByRole('button', { name: 'History', exact: true }).click();
  expect(await page.evaluate(() => window.__permissionRequests)).toBe(1);
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await center.getByRole('button', { name: 'Settings', exact: true }).click();
  expect(await page.evaluate(() => window.__permissionRequests)).toBe(0);
  await page.evaluate(() => { window.__notificationDecision = 'granted'; });
  await center.getByRole('button', { name: 'Enable on this device', exact: true }).click();
  await expect.poll(() => state.subscriptions.length).toBe(1);
  expect(await page.evaluate(() => window.__permissionRequests)).toBe(1);
  expect(state.errors).toEqual([]);
});

test('automatic registration preserves an account device opt-out until explicitly enabled again', async ({ page, context }) => {
  const state = await mockApp(context, { permission: 'granted' });
  await context.addInitScript(() => localStorage.setItem('febeul-push:admin:unknown', 'disabled'));
  await page.goto(admin + '/notifications');
  const center = page.getByRole('region', { name: 'Admin notifications', exact: true });
  await center.getByRole('button', { name: 'Settings', exact: true }).click();
  expect(state.subscriptions).toHaveLength(0);
  await center.getByRole('button', { name: 'Enable on this device', exact: true }).click();
  await expect.poll(() => state.subscriptions.length).toBe(1);
  expect(await page.evaluate(() => window.__permissionRequests)).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem('febeul-push:admin:unknown'))).toBe('enabled');
  expect(state.errors).toEqual([]);
});

test('the automatic prompt and Enable button share one permission request and one device registration', async ({ page, context }) => {
  const state = await mockApp(context, { decision: 'granted' });
  await page.goto(admin + '/notifications');
  const center = page.getByRole('region', { name: 'Admin notifications', exact: true });
  await center.getByRole('button', { name: 'Settings', exact: true }).evaluate(button => button.click());
  expect(await page.evaluate(() => window.__permissionRequests)).toBe(0);
  await center.getByRole('button', { name: 'Enable on this device', exact: true }).click();
  await expect(center.getByRole('status')).toContainText('enabled on this device');
  await expect.poll(() => state.subscriptions.length).toBe(1);
  expect(await page.evaluate(() => window.__permissionRequests)).toBe(1);
  expect(state.errors).toEqual([]);
});

test('disabling a device while automatic registration is pending cancels the subscription', async ({ page, context }) => {
  const state = await mockApp(context, { permission: 'granted', holdSubscribe: true });
  await page.goto(admin + '/notifications');
  await page.waitForFunction(() => typeof window.__finishSubscription === 'function');
  const center = page.getByRole('region', { name: 'Admin notifications', exact: true });
  await center.getByRole('button', { name: 'Settings', exact: true }).click();
  await center.getByRole('button', { name: 'Disable on this device', exact: true }).click();
  await expect(center.getByRole('status')).toContainText('disabled on this device');
  await page.evaluate(() => window.__finishSubscription());
  await page.waitForTimeout(100);
  expect(state.subscriptions).toHaveLength(0);
  expect(await page.evaluate(() => localStorage.getItem('febeul-push:admin:unknown'))).toBe('disabled');
  expect(state.errors).toEqual([]);
});

test('sidebar badges show activity by destination, inventory totals, ticket replies, search and collapsed counts', async ({ page, context }) => {
  const state = await mockApp(context);
  state.admin = [item(301, 'admin.order'), item(302, 'admin.order'), item(303, 'admin.stock.low'), item(304, 'admin.return'), { ...item(305, 'admin.refund'), link: '/refund-requests' }, item(306, 'admin.review.low'), item(307, 'admin.message'), item(308, 'admin.test')];
  state.ticketCounts = { ticket: 3 };
  await page.goto(admin + '/notifications');
  const sidebar = page.locator('.admin-sidebar-shell:visible');
  await expect(sidebar.getByRole('link', { name: 'Orders, 2 unread updates', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Returns, 1 unread updates', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Refunds, 1 unread updates', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Reviews, 1 unread updates', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Tickets, 3 unread customer messages', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Notifications, 8 unread updates', exact: true })).toBeVisible();
  await sidebar.getByRole('button', { name: 'Inventory, 1 unread updates', exact: true }).click();
  await expect(sidebar.getByRole('link', { name: 'List Items, 1 unread updates', exact: true })).toBeVisible();
  await sidebar.getByPlaceholder('Search menu...').fill('Orders');
  await expect(sidebar.getByRole('link', { name: 'Orders, 2 unread updates', exact: true })).toBeVisible();
  await sidebar.getByRole('button', { name: 'Clear search' }).click();
  await sidebar.getByTitle('Collapse sidebar', { exact: true }).click();
  await expect(sidebar.getByRole('link', { name: 'Orders, 2 unread updates', exact: true })).toHaveAttribute('title', 'Orders, 2 unread updates');
  expect(state.errors).toEqual([]);
});

test('sidebar counts update on new orders and clear when opening or revisiting the orders page', async ({ page, context }) => {
  const state = await mockApp(context);
  await page.goto(admin + '/notifications');
  const sidebar = page.locator('.admin-sidebar-shell:visible');
  await expect(sidebar.getByRole('link', { name: 'Orders, 1 unread updates', exact: true })).toBeVisible();
  state.admin.unshift(item(401, 'admin.order'));
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'febeul-notification-received', audience: 'admin' } })));
  await sidebar.getByRole('link', { name: 'Orders, 2 unread updates', exact: true }).click();
  await expect(sidebar.getByRole('link', { name: 'Orders', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Notifications, 1 unread updates', exact: true })).toBeVisible();
  await expect(page.locator('.nf-bell')).toHaveAttribute('aria-label', 'Notifications, 1 unread');
  state.admin.unshift(item(402, 'admin.order'));
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'febeul-notification-received', audience: 'admin' } })));
  await sidebar.getByRole('link', { name: 'Orders, 1 unread updates', exact: true }).click();
  await expect(sidebar.getByRole('link', { name: 'Orders', exact: true })).toBeVisible();
  expect(state.calls.filter(call => call.path.endsWith('/admin/read-page') && call.body.page === '/orders').length).toBeGreaterThanOrEqual(2);
  expect(state.errors).toEqual([]);
});

test('marking notification history read updates sidebar badges without clearing unread ticket messages', async ({ page, context }) => {
  const state = await mockApp(context); state.ticketCounts = { ticket: 2 };
  await page.goto(admin + '/notifications');
  const sidebar = page.locator('.admin-sidebar-shell:visible');
  await expect(sidebar.getByRole('link', { name: 'Notifications, 2 unread updates', exact: true })).toBeVisible();
  await page.getByRole('region', { name: 'Admin notifications', exact: true }).getByRole('button', { name: 'Mark all as read', exact: true }).click();
  await expect(sidebar.getByRole('link', { name: 'Notifications', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Orders', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Tickets, 2 unread customer messages', exact: true })).toBeVisible();
  expect(state.errors).toEqual([]);
});

test('mobile staff sidebar shows only permitted activity and refreshes ticket badges on push', async ({ page, context }) => {
  const state = await mockApp(context, { role: 'staff' });
  state.admin = [item(501, 'admin.order'), item(502, 'admin.message')]; state.ticketCounts = { ticket: 2 };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(admin + '/notifications');
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  const sidebar = page.locator('.admin-sidebar-shell[aria-hidden="false"]');
  await expect(sidebar.getByRole('link', { name: 'Notifications, 1 unread updates', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Tickets, 2 unread customer messages', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: /^Orders/ })).toHaveCount(0);
  await expect(sidebar.getByRole('button', { name: /^Inventory/ })).toHaveCount(0);
  state.admin.unshift(item(503, 'admin.message')); state.ticketCounts.ticket = 3;
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'febeul-notification-received', audience: 'admin' } })));
  await expect(sidebar.getByRole('link', { name: 'Notifications, 2 unread updates', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Tickets, 3 unread customer messages', exact: true })).toBeVisible();
  expect(state.errors).toEqual([]);
});
