import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import axios from 'axios';
import { installAffiliateTracking } from '../src/affiliate/bridge.js';

const script = fs.readFileSync(new URL('../public/febeul-tracking.js', import.meta.url), 'utf8');
const id = '507f1f77bcf86cd799439011';
const other = '507f1f77bcf86cd799439012';
const orderId = '507f1f77bcf86cd799439033';
function browser({ href = `https://shop.example/product/${id}?febeul_ref=partner-a&sku=ROSE`, blocked = false, fetcher } = {}) {
  let now = Date.now(); const values = new Map(); const cookies = new Map(); const calls = [];
  class Clock extends Date { static now() { return now; } }
  const localStorage = {
    getItem: key => { if (blocked) throw new Error('Storage blocked'); return values.get(key) ?? null; },
    setItem: (key, value) => { if (blocked) throw new Error('Storage blocked'); values.set(key, value); },
    removeItem: key => { if (blocked) throw new Error('Storage blocked'); values.delete(key); },
  };
  const document = {};
  Object.defineProperty(document, 'cookie', {
    get() { if (blocked) throw new Error('Cookies blocked'); return [...cookies].filter(([, value]) => value.until > now).map(([key, value]) => key + '=' + value.value).join('; '); },
    set(value) {
      if (blocked) throw new Error('Cookies blocked');
      const [pair, ...attributes] = value.split(';'); const offset = pair.indexOf('=');
      const age = attributes.find(item => /max-age=/i.test(item));
      cookies.set(pair.slice(0, offset), { value: pair.slice(offset + 1), until: now + Number(age?.split('=')[1] || 0) * 1000 });
    },
  });
  const window = { location: new URL(href), localStorage, addEventListener() {}, AbortController, setTimeout, clearTimeout,
    fetch: (...args) => { calls.push(args); return fetcher ? fetcher(...args) : Promise.resolve({ ok: true, json: async () => ({ ok: true }) }); } };
  const context = vm.createContext({ window, document, Date: Clock, URL, Promise });
  vm.runInContext(script, context);
  return { window, document, values, cookies, calls, reload: () => vm.runInContext(script, context), advance: delta => { now += delta; } };
}

test('captures a product referral for 60 days and never changes it during ordinary navigation', () => {
  const page = browser();
  assert.equal(page.window.febeulToken(), 'partner-a');
  assert.deepEqual(JSON.parse(JSON.stringify(page.window.febeulAttribution())), { token: 'partner-a', productId: id, sku: 'ROSE' });
  page.window.location = new URL('https://shop.example/checkout'); page.reload();
  assert.equal(page.window.febeulAttribution().productId, id);
  page.window.febeulCapture(`https://shop.example/product/${other}`);
  assert.equal(page.window.febeulAttribution().productId, id);
  page.advance(60 * 864e5);
  assert.equal(page.window.febeulToken(), null);
  assert.equal(page.window.febeulAttribution(), null);
});

test('new referral links replace the token, including homepage and category links', () => {
  const page = browser();
  page.window.febeulCapture(`https://shop.example/product/${other}?febeul_ref=partner-b&color=Black`);
  assert.equal(page.window.febeulToken(), 'partner-b'); assert.equal(page.window.febeulAttribution().productId, other);
  assert.equal(page.window.febeulAttribution().color, 'Black');
  page.window.febeulCapture('https://shop.example/?febeul_ref=partner-c');
  assert.equal(page.window.febeulToken(), 'partner-c'); assert.equal(page.window.febeulAttribution().token, 'partner-c');
  assert.equal(page.window.febeulAttribution().productId, undefined);
});

test('storage/cookie failures and malformed values cannot break capture or order reporting', async () => {
  const page = browser({ blocked: true });
  assert.equal(page.window.febeulToken(), 'partner-a');
  assert.equal(await page.window.febeulTrack(orderId, 123), true);
  assert.equal(await page.window.febeulTrack(orderId, 123), true);
  assert.equal(page.calls.length, 1);
  const corrupted = browser({ href: 'https://shop.example/checkout' });
  corrupted.values.set('febeul_ref', 'not-json'); corrupted.values.set('febeul_sent', '{}');
  corrupted.cookies.set('febeul_ref_context', { value: '%ZZ', until: Infinity });
  assert.equal(corrupted.window.febeulToken(), null);
  corrupted.window.febeulCapture(`https://shop.example/product/${id}?febeul_ref=partner-a`);
  assert.equal(await corrupted.window.febeulTrack(orderId, 1), true);
});

test('missing, expired and invalid referrals or amounts never contact the partner app', async () => {
  const page = browser({ href: 'https://shop.example/checkout' });
  assert.equal(await page.window.febeulTrack(orderId, 100), false);
  page.window.febeulCapture(`https://shop.example/product/${id}?febeul_ref=partner-a`);
  for (const amount of [0, -1, NaN, Infinity]) assert.equal(await page.window.febeulTrack(orderId, amount), false);
  assert.equal(await page.window.febeulTrack('', 10), false);
  page.advance(60 * 864e5 + 1); assert.equal(await page.window.febeulTrack(orderId, 1), false);
  assert.equal(page.calls.length, 0);
});

test('concurrent confirmations send one exact RPC payload using the order’s saved referral', async () => {
  let finish;
  const page = browser({ fetcher: () => new Promise(resolve => { finish = resolve; }) });
  const purchased = { token: 'original-partner', name: 'Actually purchased product', url: `https://shop.example/product/${other}`, email: 'never-send@example.test' };
  const first = page.window.febeulTrack(orderId, 600, purchased);
  const second = page.window.febeulTrack(orderId, 600, purchased);
  await Promise.resolve();
  assert.equal(page.calls.length, 1);
  const [url, options] = page.calls[0];
  assert.equal(url, 'https://xqbbnilrmticusvkzkkq.supabase.co/rest/v1/rpc/track_order');
  assert.deepEqual(JSON.parse(options.body), { p_tok: 'original-partner', p_oref: orderId, p_amt: 600, p_pname: purchased.name, p_purl: purchased.url });
  assert.equal(options.credentials, 'omit'); assert.equal(options.referrerPolicy, 'no-referrer'); assert.equal(options.keepalive, true);
  finish({ ok: true, json: async () => ({ ok: true }) });
  assert.equal(await first, true); assert.equal(await second, true);
  assert.equal(await page.window.febeulTrack(orderId, 600), true); assert.equal(page.calls.length, 1);
});

test('the updated package API reports generic referrals and optional purchased product metadata with bounded lengths', async () => {
  const page = browser({ href: 'https://shop.example/products?febeul_ref=category-partner' });
  assert.equal(await page.window.febeulTrack(orderId, 100, { name: 'n'.repeat(250), url: 'u'.repeat(600), phone: 'never-send' }), true);
  assert.deepEqual(JSON.parse(page.calls[0][1].body), { p_tok: 'category-partner', p_oref: orderId, p_amt: 100, p_pname: 'n'.repeat(200), p_purl: 'u'.repeat(500) });
  assert.equal(await page.window.febeulTrack('another-order', 200), true);
  assert.deepEqual(JSON.parse(page.calls[1][1].body), { p_tok: 'category-partner', p_oref: 'another-order', p_amt: 200, p_pname: null, p_purl: null });
});

test('failed RPC calls stay retryable and never throw, including synchronous fetch errors', async () => {
  let tries = 0;
  const page = browser({ fetcher: () => { if (++tries === 1) throw new Error('Offline'); return Promise.resolve({ ok: true, json: async () => ({ ok: true }) }); } });
  assert.equal(await page.window.febeulTrack(orderId, 10), false);
  assert.equal(await page.window.febeulTrack(orderId, 10), true);
  for (const response of [{ ok: false, json: async () => ({ ok: true }) }, { ok: true, json: async () => { throw new Error('Not JSON'); } }, { ok: true, json: async () => ({ ok: false }) }]) {
    const failed = browser({ fetcher: async () => response });
    assert.equal(await failed.window.febeulTrack(orderId, 10), false);
  }
});

test('Axios integration preserves checkout data, ignores unrelated servers and sends only successful confirmed orders', async () => {
  const client = axios.create(); const originalBody = { items: [{ productId: id, quantity: 1 }], couponCode: 'KEEP20', amount: 999, address: { city: 'Delhi' } };
  const seen = [], reports = [];
  const web = { location: new URL('https://shop.example/checkout'), febeulToken: () => 'partner-a', febeulTrack: (...args) => { reports.push(args); return new Promise(() => {}); } };
  client.defaults.adapter = async config => { seen.push(JSON.parse(config.data || '{}')); return { config, status: 200, data: config.testResponse || { success: true }, headers: {} }; };
  const remove = installAffiliateTracking(client, web, 'https://api.example');
  const report = { orderId, token: 'saved-partner', amount: 500, item: { name: 'Purchased product', url: `https://shop.example/product/${other}` } };
  const response = await client.post('https://api.example/api/order/place', originalBody, { testResponse: { success: true, affiliateTracking: report } });
  assert.equal(seen[0].febeul_ref, 'partner-a'); assert.equal(Object.hasOwn(seen[0], 'febeul_product_id'), false);
  for (const [key, value] of Object.entries(originalBody)) assert.deepEqual(seen[0][key], value);
  assert.equal(Object.hasOwn(originalBody, 'febeul_ref'), false);
  assert.deepEqual(reports, [[orderId, 500, { token: 'saved-partner', ...report.item }]]); assert.equal(response.data.success, true);
  for (const [path, success] of [['/api/cart/add', true], ['/api/order/razorpay', true], ['/api/order/stripe', true], ['/api/order/verifyRazorpay', false]]) {
    await client.post('https://api.example' + path, originalBody, { testResponse: { success, affiliateTracking: report } });
  }
  await client.post('https://other.example/api/order/place', originalBody, { testResponse: { success: true, affiliateTracking: report } });
  assert.equal(reports.length, 1); assert.equal(Object.hasOwn(seen.at(-1), 'febeul_ref'), false);
  await client.post('https://api.example/api/order/verifyStripe', {}, { testResponse: { success: true, affiliateTracking: report } });
  assert.equal(reports.length, 2); remove();
});

test('missing or broken SDK functions cannot prevent Axios requests or responses', async () => {
  const client = axios.create(); const web = { location: new URL('https://shop.example'), febeulToken() { throw new Error('blocked'); }, febeulTrack() { throw new Error('blocked'); } };
  const data = { success: true, affiliateTracking: { orderId, token: 'partner-a', amount: 1 } };
  client.defaults.adapter = async config => ({ config, status: 200, data, headers: {} });
  const remove = installAffiliateTracking(client, web, 'https://api.example');
  assert.equal((await client.post('https://api.example/api/order/place', {})).data, data); remove();
});
