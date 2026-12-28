import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { heroImageProps, optimizedImage, responsiveImageProps } from '../../shared/responsiveImages.js';
import { readableColor, contrastRatio } from '../../shared/readableColors.js';
import { publicStorefrontBootstrap } from '../../shared/storefrontBootstrap.js';
import { createBootstrapLoader, createSeoHandler } from '../seo/handler.js';
import { typographyFontUrl } from '../../shared/storefrontTypography.js';
import { criticalStorefrontCss, inlineStorefrontCriticalCss } from '../scripts/critical-css.mjs';

const source = 'https://ik.imagekit.io/example/photo.jpg';
test('critical CSS keeps first-screen styles and responsive rules while the full cached stylesheet has a no-JS fallback', () => {
  const css = '*{box-sizing:border-box}.w-full{width:100%}.unrelated-page{color:red}@media(min-width:768px){.md\\:flex{display:flex}.unrelated-page{color:blue}}.seasonal-header .christmas-mainbar{padding-top:27px}';
  const critical = criticalStorefrontCss(css);
  assert.match(critical, /box-sizing:border-box/);
  assert.match(critical, /\.w-full/);
  assert.match(critical, /@media\(min-width:768px\).*md\\:flex/);
  assert.match(critical, /seasonal-header/);
  assert.ok(!critical.includes('unrelated-page'));
  const bundle = { 'index.html': { type: 'asset', fileName: 'index.html', source: '<head><link rel="stylesheet" crossorigin href="/assets/main.css"></head>' }, 'assets/main.css': { type: 'asset', fileName: 'assets/main.css', source: css } };
  inlineStorefrontCriticalCss().generateBundle({}, bundle);
  assert.match(bundle['index.html'].source, /rel="preload" as="style" data-storefront-style/);
  assert.match(bundle['index.html'].source, /<noscript><link rel="stylesheet" crossorigin href="\/assets\/main.css"><\/noscript>/);
  assert.match(bundle['index.html'].source, /<style data-storefront-critical>/);
  assert.equal(bundle['assets/main.css'].source, css);
});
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

test('the hero offers a smaller AVIF source while retaining the original responsive fallback and protected media', () => {
  const avif = heroImageProps(source, { mobile: true, format: 'avif' });
  assert.equal(new URL(avif.src).searchParams.get('tr'), 'w-640,c-at_max,q-60,f-avif');
  assert.match(avif.srcSet, /w-640%2Cc-at_max%2Cq-60%2Cf-avif 640w/);
  assert.match(heroImageProps(source, { mobile: true }).srcSet, /q-80%2Cf-auto/);
  for (const media of [source + '?ik-s=signature', source.replace('.jpg', '.gif'), '/local.png']) assert.deepEqual(heroImageProps(media, { format: 'avif' }), { src: media });
});

test('font discovery uses the same encoded URL on the server and client and skips system fonts', () => {
  assert.equal(typographyFontUrl({ primaryFont: 'Arial', accentFont: 'Georgia' }), '');
  assert.equal(typographyFontUrl({ primaryFont: 'Lora', accentFont: 'Lora' }), 'https://fonts.googleapis.com/css2?family=Lora:wght@300;400;500;600;700;800&display=swap');
  assert.match(typographyFontUrl({ primaryFont: 'Crimson Text', accentFont: 'Lora' }), /family=Crimson\+Text:.*&family=Lora:/);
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

test('the initial homepage discovers configured fonts before the application starts', async () => {
  const typographySettings = { primaryFont: 'Roboto', accentFont: 'Lora' };
  const handler = createSeoHandler({ loadCatalog: async () => [], loadTemplate: () => readFile(new URL('../index.html', import.meta.url), 'utf8'), loadBootstrap: async () => ({ typographySettings }) });
  const response = { setHeader() {}, end(body) { this.body = body; } };
  await handler({ method: 'GET', url: '/' }, response);
  const head = response.body.split('</head>')[0];
  assert.ok(head.includes(`id="google-fonts-typography" rel="preload" as="style" href="${typographyFontUrl(typographySettings).replace(/&/g, '&amp;')}"`));
  assert.match(head, /rel="preconnect" href="https:\/\/fonts\.gstatic\.com" crossorigin/);
});

test('the initial homepage includes the current collection and preserves maintenance and non-home loading', async () => {
  const bootstrap = publicStorefrontBootstrap({ settings: { maintenanceMode: false }, themeSettings: { activeTheme: 'none' }, hero_carousel: { slides: [{ desktop: source, mobile: source, link: '/products', alt: 'Current collection' }] } });
  const handler = createSeoHandler({ loadCatalog: async () => [], loadTemplate: () => readFile(new URL('../index.html', import.meta.url), 'utf8'), loadBootstrap: async () => bootstrap });
  const response = { setHeader() {}, end(body) { this.body = body; } };
  await handler({ method: 'GET', url: '/' }, response);
  assert.match(response.body, /class="storefront-booting storefront-home-booting"/);
  assert.match(response.body, /<div class="storefront-initial-home"/);
  assert.match(response.body, /class="storefront-initial-hero"[^>]*alt="Current collection"/);
  assert.match(response.body, /<main class="seo-document">/);
  assert.match(response.body, /<nav aria-label="Store policies">/);
  assert.match(response.body, /href="\/DataPrivacy">Privacy policy/);
  bootstrap.settings.maintenanceMode = true;
  await handler({ method: 'GET', url: '/' }, response);
  assert.ok(!response.body.includes('<div class="storefront-initial-home"'));
  await handler({ method: 'GET', url: '/auth' }, response);
  assert.ok(!response.body.includes('<div class="storefront-initial-home"'));
});

test('startup data coalesces requests, refreshes after a minute and has a bounded outage fallback', async () => {
  let now = 0, calls = 0, offline = false;
  const load = createBootstrapLoader({ now: () => now, fetcher: async () => { calls++; if (offline) throw Error('offline'); return { ok: true, json: async () => ({ success: true, content: { settings: { maintenanceMode: false } } }) }; } });
  await Promise.all([load(), load()]); assert.equal(calls, 1);
  await load(); assert.equal(calls, 1);
  offline = true; now = 61000; assert.ok(await load());
  now = 301000; assert.equal(await load(), null);
});
