import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { publicCatalog, resolveSeoPage, sitemapUrls, productStructuredData, absoluteStorefrontUrl } from '../../shared/storefrontSeo.js';
import { createSeoHandler, createCatalogLoader } from '../seo/handler.js';
import { renderDocument, renderPageContent } from '../seo/render.js';

const id = '507f1f77bcf86cd799439011', other = '507f1f77bcf86cd799439012';
const product = { _id: id, name: 'Rose Satin Set', description: '<p>Soft satin nightwear.</p>', category: 'PAJAMAS', fabric: 'Satin', materialComposition: '95% polyester, 5% elastane', includedComponents: 'Camisole and shorts', variations: [{ color: 'Rose', sku: 'ROSE', images: ['https://images.example/rose.jpg'], sizes: [{ size: 'M', price: 1299, mrp: 1499, stock: 3 }, { size: 'L', price: 1399, stock: 0 }] }], creator: { email: 'private@example.test' } };
const catalog = publicCatalog([product, { ...product, _id: other, name: 'Net Babydoll', category: 'BABYDOLL', fabric: 'Net', materialComposition: 'Net and lace' }]);
const template = await readFile(new URL('../index.html', import.meta.url), 'utf8');
async function request(path, { handler, method = 'GET', userAgent = 'local-test' } = {}) {
  const server = handler || createSeoHandler({ loadCatalog: async () => catalog, loadTemplate: async () => template, preview: false });
  const result = { statusCode: 200, headers: {}, body: '', setHeader(key, value) { this.headers[key.toLowerCase()] = value; }, end(value = '') { this.body = String(value); } };
  await server({ method, url: path, headers: { 'user-agent': userAgent } }, result);
  return result;
}

test('home, collection and two products have unique canonical metadata and usable initial HTML', async () => {
  const titles = new Set();
  for (const path of ['/', '/products/babydoll', `/product/${id}`, `/product/${other}`]) {
    const result = await request(path);
    assert.equal(result.statusCode, 200); assert.equal(result.headers['content-type'], 'text/html; charset=utf-8');
    const title = result.body.match(/<title data-seo>(.*?)<\/title>/)[1]; titles.add(title);
    assert.ok(result.body.includes(`rel="canonical" href="https://www.febeul.com${path}"`));
    assert.ok(result.body.includes('<h1>')); assert.ok(result.body.includes('<a href="/products"'));
    assert.ok(!result.body.includes('noindex')); assert.ok(!result.body.includes('private@example.test'));
  }
  assert.equal(titles.size, 4);
});

test('search crawler user agents get the same public content as shoppers, without bot-specific cloaking', async () => {
  const ordinary = await request(`/product/${id}`);
  for (const userAgent of ['OAI-SearchBot', 'Googlebot', 'bingbot']) assert.equal((await request(`/product/${id}`, { userAgent })).body, ordinary.body);
});

test('product structured data uses actual variant prices and stock without invented reviews or shipping promises', () => {
  const schema = productStructuredData(catalog[0]);
  assert.equal(schema['@type'], 'Product'); assert.equal(schema.brand.name, 'FEBEUL');
  assert.deepEqual(schema.offers.map(offer => [offer.price, offer.availability, offer.priceCurrency]), [[1299, 'https://schema.org/InStock', 'INR'], [1399, 'https://schema.org/OutOfStock', 'INR']]);
  assert.equal(schema.aggregateRating, undefined); assert.equal(schema.review, undefined); assert.equal(schema.offers[0].shippingDetails, undefined);
});

test('private, filtered and search URLs have noindex; missing and unpublished products are real 404s', async () => {
  for (const path of ['/auth', '/profile', '/Checkout', '/myorders', '/order-detail/123', '/notifications', '/products?search=rose', '/products/pajamas/fabric/satin']) {
    const result = await request(path);
    assert.equal(result.headers['x-robots-tag'], 'noindex, follow'); assert.ok(result.body.includes('noindex,follow'));
    if (['/auth', '/profile', '/Checkout'].includes(path)) assert.ok(!result.body.includes('seo-catalog'));
  }
  for (const path of ['/not-a-page', '/product/507f1f77bcf86cd799439099', '/products/unknown']) assert.equal((await request(path)).statusCode, 404);
  const privateCatalog = publicCatalog([{ ...product, isActive: false }, { ...product, _id: other, isLuxePrive: true }]);
  assert.deepEqual(privateCatalog, []);
});

test('tracking and variation parameters keep the parent canonical; collection aliases permanently reuse existing URLs', async () => {
  const result = await request(`/product/${id}?sku=ROSE&color=Rose&febeul_ref=partner&utm_source=test`);
  assert.ok(result.body.includes(`rel="canonical" href="https://www.febeul.com/product/${id}"`));
  assert.ok(!result.body.includes('noindex'));
  const alias = await request('/collections/babydoll-nightwear');
  assert.equal(alias.statusCode, 308); assert.equal(alias.headers.location, '/products/babydoll');
  const uppercase = await request('/products/BABYDOLL'); assert.equal(uppercase.statusCode, 308); assert.equal(uppercase.headers.location, '/products/babydoll');
  assert.ok(absoluteStorefrontUrl('//other.example/path').startsWith('https://www.febeul.com/'));
});

test('sitemap is XML containing only published canonical URLs, without fabricated lastmod dates', async () => {
  const result = await request('/sitemap.xml');
  assert.equal(result.statusCode, 200); assert.equal(result.headers['content-type'], 'application/xml; charset=utf-8');
  assert.ok(result.body.startsWith('<?xml')); assert.ok(result.body.includes(`https://www.febeul.com/product/${id}`));
  assert.ok(!result.body.includes('lastmod')); assert.ok(!result.body.includes('/auth')); assert.ok(!/<loc>[^<]*\?/.test(result.body)); assert.ok(!result.body.includes('/collections/babydoll-nightwear'));
  const urls = sitemapUrls([...catalog, { ...product, _id: '507f1f77bcf86cd799439099', isActive: false }]);
  assert.equal(new Set(urls).size, urls.length); assert.ok(!urls.some(url => url.endsWith('399')));
});

test('robots is plain text and allows public search assets while keeping training policy separate', async () => {
  const result = await request('/robots.txt');
  assert.equal(result.headers['content-type'], 'text/plain; charset=utf-8'); assert.ok(result.body.includes('User-agent: *\nAllow: /'));
  assert.ok(result.body.includes('Sitemap: https://www.febeul.com/sitemap.xml')); assert.ok(!result.body.includes('User-agent: GPTBot'));
  const staticRobots = await readFile(new URL('../public/robots.txt', import.meta.url), 'utf8');
  assert.ok(staticRobots.includes('Allow: /')); assert.ok(staticRobots.includes('Disallow: /api/'));
});

test('HTML and embedded JSON escape untrusted product fields without exposing account data', async () => {
  const hostile = publicCatalog([{ ...product, name: '</script><img src=x onerror=alert(1)>', description: '<script>alert(1)</script><p>Real details</p>', variations: [{ ...product.variations[0], images: ['javascript:alert(1)', 'https://images.example/rose.jpg'] }] }]);
  const html = renderDocument(template, resolveSeoPage(`/product/${id}`, '', hostile), hostile);
  assert.ok(!html.includes('<img src=x onerror=')); assert.ok(!html.includes('javascript:alert'));
  assert.ok(!html.includes('private@example.test')); assert.ok(html.includes('\\u003c/script'));
});

test('temporary catalog failures do not erase products with a 404 or cache a broken empty sitemap', async () => {
  const handler = createSeoHandler({ loadCatalog: async () => { throw new Error('Offline'); }, loadTemplate: async () => template });
  for (const path of [`/product/${id}`, '/sitemap.xml']) {
    const result = await request(path, { handler }); assert.equal(result.statusCode, 503); assert.equal(result.headers['cache-control'], 'no-store'); assert.equal(result.headers['retry-after'], '60');
  }
  const home = await request('/', { handler }); assert.equal(home.statusCode, 200); assert.ok(home.body.includes('FEBEUL nightwear'));
  assert.ok(home.body.includes('/src/main.jsx')); assert.ok(!home.body.includes('id="seo-catalog"'));
});

test('catalog requests are coalesced and short-lived cached data is reused safely during provider outages', async () => {
  let now = 1000, calls = 0, failing = false;
  const load = createCatalogLoader({ now: () => now, backend: 'https://api.local.test', fetcher: async () => { calls++; if (failing) throw new Error('Offline'); return { ok: true, json: async () => ({ success: true, products: [product] }) }; } });
  await Promise.all([load(), load()]); assert.equal(calls, 1);
  now += 30000; await load(); assert.equal(calls, 1);
  now += 60000; failing = true; assert.equal((await load())[0]._id, id);
  now += 300000; await assert.rejects(load());
});

test('HEAD, non-GET methods, and preview environments retain correct indexing and cache behavior', async () => {
  assert.equal((await request(`/product/${id}`, { method: 'HEAD' })).body, '');
  assert.equal((await request('/', { method: 'POST' })).statusCode, 405);
  const handler = createSeoHandler({ loadCatalog: async () => catalog, loadTemplate: async () => template, preview: true });
  const preview = await request(`/product/${id}`, { handler });
  assert.equal(preview.headers['x-robots-tag'], 'noindex, follow'); assert.equal(preview.headers['cache-control'], 'private, no-store');
});

test('budget collection claims require real in-stock items and guides distinguish body and garment measurements', () => {
  const page = resolveSeoPage('/collections/satin-nightwear', '', catalog);
  assert.ok(renderPageContent(page).includes('under Rs 1,500'));
  const soldOut = catalog.map(item => ({ ...item, variations: item.variations.map(variation => ({ ...variation, sizes: variation.sizes.map(size => ({ ...size, stock: 0 })) })) }));
  assert.ok(!renderPageContent(resolveSeoPage('/collections/satin-nightwear', '', soldOut)).includes('under Rs 1,500'));
  const guide = renderPageContent(resolveSeoPage('/guides/nightwear-size-guide', '', catalog));
  assert.ok(guide.includes('2.54')); assert.ok(guide.includes('Body measurements and garment measurements are different')); assert.ok(guide.includes('tested body-fit range'));
});

test('existing bestseller and new-arrival collections use real catalog flags and dates', () => {
  const selected = publicCatalog([{ ...product, bestseller: true, date: 1000 }, { ...product, _id: other, name: 'Newer style', bestseller: false, date: 2000 }]);
  const bestsellers = resolveSeoPage('/bestsellers', '', selected);
  assert.equal(bestsellers.index, true); assert.deepEqual(bestsellers.products.map(item => item._id), [id]);
  assert.deepEqual(resolveSeoPage('/new-and-now', '', selected).products.map(item => item._id), [other, id]);
  assert.ok(sitemapUrls(selected).includes('https://www.febeul.com/bestsellers'));
  assert.ok(sitemapUrls(selected).includes('https://www.febeul.com/new-and-now'));
  assert.ok(!sitemapUrls(catalog).includes('https://www.febeul.com/bestsellers'));
});
