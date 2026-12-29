import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { publicDiscovery } from '../../shared/storefrontDiscovery.js';
import { publicCatalog, resolveSeoPage, sitemapUrls } from '../../shared/storefrontSeo.js';
import { createSeoHandler, createDiscoveryLoader } from '../seo/handler.js';
import { merchantItems } from '../seo/feeds.js';
import { sitemapChunks } from '../seo/discoveryFiles.js';
import { DEFAULT_INDEXNOW_KEY } from '../../shared/indexnowKey.js';
import { safeReferral, safePath } from '../../shared/analyticsPrivacy.js';

const id = '507f1f77bcf86cd799439011';
const product = { _id: id, name: 'Rose satin set', description: '<p>Actual test product description.</p>', category: 'PAJAMAS', fabric: 'Satin', merchantFeedStatus: 'approved', variations: [{ sku: 'ROSE', color: 'Rose', images: ['https://images.example/rose.webp'], sizes: [{ size: 'M', price: 1299, stock: 3 }, { size: 'L', price: 1399, stock: 0 }] }], creator: { email: 'private@discovery.test' } };
const catalog = publicCatalog([product]);
const discovery = publicDiscovery({ socialSettings: { links: [{ url: 'https://www.instagram.com/febeul.official' }, { url: 'javascript:alert(1)' }, { url: 'https://private@facebook.com/hidden' }, { url: 'https://example.test/not-an-identity' }] }, policies: [{ policyName: 'ReturnRefund', pageTitle: 'Returns for this test store', updatedAt: '2026-12-29T00:00:00Z', content: [{ title: 'Actual saved terms', content: [{ type: 'paragraph', text: 'Read the saved item exclusions before requesting a return.' }, { type: 'list', items: ['A saved term.', 'Another saved term.'] }] }], creator: { email: 'private@discovery.test' } }] });
const template = await readFile(new URL('../index.html', import.meta.url), 'utf8');
async function request(path, options = {}) {
  const result = { statusCode: 200, headers: {}, body: '', setHeader(key, value) { this.headers[key.toLowerCase()] = value; }, end(value = '') { this.body = String(value); } };
  const handler = createSeoHandler({ loadTemplate: async () => template, loadCatalog: async () => catalog, loadDiscovery: async () => discovery, preview: false, ...options });
  await handler({ method: options.method || 'GET', url: path, headers: { 'user-agent': options.userAgent || 'shopper' } }, result);
  return result;
}

test('saved policies are useful indexable response HTML and strip creator metadata', async () => {
  const result = await request('/ReturnRefund');
  assert.equal(result.statusCode, 200); assert.match(result.body, /Read the saved item exclusions/); assert.match(result.body, /A saved term/);
  assert.doesNotMatch(result.body, /noindex|private@discovery.test/); assert.match(result.body, /"@type":"BreadcrumbList"/);
  assert.equal((await request('/policy/ReturnRefund')).statusCode, 308);
  assert.equal((await request('/policy/does-not-exist')).statusCode, 404);
});
test('brand and contact facts, website and breadcrumb markup agree with public pages', async () => {
  for (const path of ['/about', '/contact']) {
    const result = await request(path);
    assert.equal(result.statusCode, 200); assert.match(result.body, /Support@Febeul.com/); assert.match(result.body, /"@type":"WebSite"/); assert.match(result.body, /"@type":"Organization"/); assert.match(result.body, /febeul.official/);
    assert.doesNotMatch(result.body, /Lunia|javascript:|private@/);
  }
  const page = resolveSeoPage(`/product/${id}`, '', catalog, discovery);
  assert.deepEqual(page.breadcrumbSchema.itemListElement.map(row => row.position), [1, 2, 3]);
  assert.equal(page.schema.offers[1].url, `https://www.febeul.com/product/${id}?sku=ROSE&color=Rose&size=L`);
});
test('all documented search/retrieval agents receive the same useful public HTML', async () => {
  const normal = await request(`/product/${id}`);
  for (const userAgent of ['Googlebot', 'bingbot', 'OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User']) assert.equal((await request(`/product/${id}`, { userAgent })).body, normal.body);
});
test('optional llms directory uses real categories, guides and policies and stays plain text', async () => {
  const result = await request('/llms.txt');
  assert.equal(result.statusCode, 200); assert.equal(result.headers['content-type'], 'text/plain; charset=utf-8');
  for (const path of ['/products/pajamas', '/guides/nightwear-care', '/ReturnRefund', '/contact']) assert.ok(result.body.includes(`https://www.febeul.com${path}`));
  assert.doesNotMatch(result.body, /\/(auth|Checkout|myorders)|private@|guaranteed listing/);
  assert.equal((await request('/llms.txt', { method: 'HEAD' })).body, '');
});
test('merchant feed requires explicit review, uses real size prices/stock and has stable IDs', async () => {
  const items = merchantItems(catalog); assert.equal(items.length, 2);
  assert.equal(items[0].price, '1299.00 INR'); assert.equal(items[1].availability, 'out_of_stock'); assert.ok(items[1].link.endsWith('size=L'));
  assert.ok(items.every(item => item.id.length <= 50 && !item.gtin && !item.mpn && !item.identifier_exists));
  const reordered = publicCatalog([{ ...product, variations: [{ ...product.variations[0], sizes: [...product.variations[0].sizes].reverse() }] }]);
  assert.deepEqual(merchantItems(reordered).map(item => item.id).sort(), items.map(item => item.id).sort());
  assert.equal(merchantItems(publicCatalog([{ ...product, merchantFeedStatus: 'pending' }, { ...product, merchantFeedStatus: 'excluded' }, { ...product, isLuxePrive: true }, { ...product, isActive: false }])).length, 0);
  assert.equal(merchantItems(publicCatalog([{ ...product, variations: [{ ...product.variations[0], images: [] }] }])).length, 0);
});
test('XML and JSON catalogs escape data, exclude private facts and handle HEAD/outages', async () => {
  const xml = await request('/feeds/products.xml'); assert.equal(xml.headers['content-type'], 'application/xml; charset=utf-8'); assert.match(xml.body, /<g:price>1299.00 INR/); assert.match(xml.body, /&amp;size=L/); assert.equal(xml.headers['x-robots-tag'], 'noindex');
  const json = await request('/feeds/products.json'); assert.equal(JSON.parse(json.body).items.length, 2); assert.doesNotMatch(json.body, /creator|private@/);
  assert.equal((await request('/feeds/products.xml', { method: 'HEAD' })).body, '');
  assert.equal((await request('/feeds/products.xml', { loadCatalog: async () => { throw new Error('Offline'); } })).statusCode, 503);
});
test('sitemap includes public policies and brand pages and partitions by count and encoded byte size', async () => {
  const urls = sitemapUrls(catalog, discovery);
  for (const path of ['/ReturnRefund', '/about', '/contact']) assert.ok(urls.includes(`https://www.febeul.com${path}`));
  assert.ok(!sitemapUrls([]).includes('https://www.febeul.com/products'));
  assert.equal(sitemapChunks(Array.from({ length: 50001 }, (_, index) => `https://www.febeul.com/product/${index}`)).length, 2);
  assert.equal(sitemapChunks(urls, { maxUrls: 2 }).every(chunk => chunk.length <= 2), true);
  assert.ok(sitemapChunks(urls, { maxBytes: 350 }).length > 1);
  assert.equal((await request('/sitemaps/1.xml')).statusCode, 200); assert.equal((await request('/sitemaps/2.xml')).statusCode, 404);
});
test('IndexNow key proof is real text, production-only, and unknown files remain missing', async () => {
  const proof = await request(`/${DEFAULT_INDEXNOW_KEY}.txt`); assert.equal(proof.body, DEFAULT_INDEXNOW_KEY); assert.equal(proof.headers['content-type'], 'text/plain; charset=utf-8');
  assert.equal((await request(`/${DEFAULT_INDEXNOW_KEY}.txt`, { preview: true })).statusCode, 404);
  assert.equal((await request('/unknown-proof-key.txt')).statusCode, 404);
  assert.equal((await request(`/${DEFAULT_INDEXNOW_KEY}.txt`, { method: 'POST' })).statusCode, 405);
});
test('Bing verification accepts only configured proof and preview robots never advertise crawling', async () => {
  const result = await request('/about', { bingVerification: 'ABCD1234ABCD1234ABCD1234ABCD1234' }); assert.match(result.body, /name="msvalidate.01" content="ABCD1234/);
  assert.doesNotMatch((await request('/about', { bingVerification: '"><script>alert(1)</script>' })).body, /msvalidate.01/);
  assert.match((await request('/robots.txt', { preview: true })).body, /Disallow: \//);
});
test('discovery fetches are coalesced and failures never emit an empty successful policy or sitemap', async () => {
  let calls = 0;
  const load = createDiscoveryLoader({ fetcher: async () => { calls++; return { ok: true, json: async () => ({ success: true, content: discovery }) }; } });
  await Promise.all([load(), load(), load()]); assert.equal(calls, 1);
  const offline = async () => { throw new Error('CMS unavailable'); };
  for (const path of ['/ReturnRefund', '/sitemap.xml']) assert.equal((await request(path, { loadDiscovery: offline })).statusCode, 503);
  assert.equal((await request('/', { loadDiscovery: offline })).statusCode, 200);
  let privateCalls = 0; await request('/profile', { loadDiscovery: async () => { privateCalls++; return discovery; } }); assert.equal(privateCalls, 0);
});
test('AI source attribution keeps known public hosts but no conversation path, query, or unknown identity', () => {
  assert.equal(safeReferral('https://gemini.google.com/app/private-conversation?token=secret'), 'gemini.google.com');
  assert.equal(safeReferral('https://chat.openai.com/c/private-chat'), 'chat.openai.com');
  assert.equal(safeReferral('https://customer-123.example.com/private'), 'example.com');
  assert.equal(safePath('/guides/nightwear-care?email=private@example.test'), '/guides/nightwear-care');
  assert.equal(safePath('/about'), '/about');
});
