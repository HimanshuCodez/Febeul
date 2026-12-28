import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { optimizedImage, responsiveImageProps } from '../../shared/responsiveImages.js';
import { readableColor, contrastRatio } from '../../shared/readableColors.js';
import { publicStorefrontBootstrap } from '../../shared/storefrontBootstrap.js';
import { createBootstrapLoader, createSeoHandler } from '../seo/handler.js';

const source = 'https://ik.imagekit.io/example/photo.jpg';
test('responsive photos use bounded sizes while signed media, GIFs, videos and other providers remain intact', () => {
  const transformed = new URL(optimizedImage(source, 640));
  assert.equal(transformed.searchParams.get('tr'), 'w-640,c-at_max,q-80,f-auto');
  assert.equal(new URL(source).search, '');
  assert.match(responsiveImageProps(source).srcSet, /960w/);
  for (const value of [source + '?ik-s=signature', source + '?tr=w-200', source.replace('.jpg', '.gif'), source.replace('.jpg', '.mp4'), 'https://example.test/photo.jpg', '/local.png']) assert.equal(optimizedImage(value, 640), value);
});

test('configured colours stay unchanged when readable; failing rail colours meet text contrast on their actual background', () => {
  assert.equal(readableColor('#ffffff', '#000000'), '#ffffff');
  assert.equal(readableColor('#cc2e2e', '#ffffff'), '#cc2e2e');
  for (const foreground of ['#cc2e2e', '#df6868', '#6b7280']) assert.ok(contrastRatio(readableColor(foreground, '#2a2727'), '#2a2727') >= 4.5);
});

test('the public startup snapshot excludes unrelated settings and unsafe embedded markup is escaped', async () => {
  const bootstrap = publicStorefrontBootstrap({ settings: { maintenanceMode: false, secret: 'never-publish' }, typographySettings: { primaryFont: 'Arial', secret: 'never-publish' }, privateKey: 'never-publish', hero_carousel: { slides: [{ desktop: source, mobile: source, link: '/products', extra: 'never-publish', alt: '</script><script>alert(1)</script>' }], intervalSeconds: 8 } });
  assert.ok(!JSON.stringify(bootstrap).includes('never-publish'));
  const handler = createSeoHandler({ loadCatalog: async () => [], loadTemplate: () => readFile(new URL('../index.html', import.meta.url), 'utf8'), loadBootstrap: async () => bootstrap });
  const response = { headers: {}, setHeader(name, value) { this.headers[name] = value; }, end(body) { this.body = body; } };
  await handler({ method: 'GET', url: '/' }, response);
  assert.match(response.body, /rel="preload" as="image" fetchpriority="high"/);
  assert.match(response.body, /imagesrcset=/);
  assert.match(response.body, /id="storefront-bootstrap"/);
  assert.ok(!response.body.includes('</script><script>alert(1)'));
});

test('startup data coalesces requests, refreshes after a minute and has a bounded outage fallback', async () => {
  let now = 0, calls = 0, offline = false;
  const load = createBootstrapLoader({ now: () => now, fetcher: async () => { calls++; if (offline) throw Error('offline'); return { ok: true, json: async () => ({ success: true, content: { settings: { maintenanceMode: false } } }) }; } });
  await Promise.all([load(), load()]); assert.equal(calls, 1);
  await load(); assert.equal(calls, 1);
  offline = true; now = 61000; assert.ok(await load());
  now = 301000; assert.equal(await load(), null);
});
