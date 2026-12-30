import { writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { DEFAULT_INDEXNOW_KEY } from '../../shared/indexnowKey.js';

const argument = name => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : '';
const origin = new URL(argument('--origin') || 'https://www.febeul.com').origin;
if (!origin.startsWith('https://') && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) throw new Error('Use an HTTPS storefront or local preview origin.');
async function check(path, agent = '') {
  const url = new URL(path, origin);
  if (url.origin !== origin) throw new Error('Audit requests must remain on the storefront origin.');
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(20000), headers: agent ? { 'User-Agent': agent } : {} });
    const body = await response.text();
    const result = { path: url.pathname, status: response.status, finalUrl: response.url, contentType: response.headers.get('content-type'), robotsHeader: response.headers.get('x-robots-tag') };
    if (result.contentType?.includes('text/html')) {
      result.title = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '';
      result.canonical = body.match(/rel="canonical"\s+href="([^"]+)"/)?.[1] || '';
      result.hasGoogleVerification = /name="google-site-verification"/.test(body);
      result.hasBingVerification = /name="msvalidate\.01"/.test(body);
      result.schemaTypes = [...body.matchAll(/"@type":"([^"}]+)/g)].map(match => match[1]);
    }
    if (agent) { result.claimedAgent = agent; result.verifiedCrawlerIp = false; }
    return { result, body };
  } catch (error) { return { result: { path: url.pathname, error: error.name }, body: '' }; }
}
const checks = [];
const sitemap = await check('/sitemap.xml'); checks.push(sitemap.result);
let sitemapBody = sitemap.body;
if (/<sitemapindex/.test(sitemapBody)) { const part = sitemapBody.match(/<loc>([^<]+)<\/loc>/)?.[1]; if (part && new URL(part).origin === origin) { const response = await check(part); checks.push(response.result); sitemapBody = response.body; } }
const locations = [...sitemapBody.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
const products = locations.filter(url => /\/product\/[a-f\d]{24}$/.test(url)).slice(0, 5);
const categories = locations.filter(url => /\/products\/[^/]+$/.test(url)).slice(0, 3);
const paths = ['/', '/robots.txt', '/llms.txt', '/about', '/contact', '/ReturnRefund', '/feeds/products.xml', '/feeds/products.json', '/auth', `/${process.env.INDEXNOW_KEY || DEFAULT_INDEXNOW_KEY}.txt`, ...categories.map(url => new URL(url).pathname), ...products.map(url => new URL(url).pathname)];
for (let offset = 0; offset < paths.length; offset += 4) for (const response of await Promise.all(paths.slice(offset, offset + 4).map(path => check(path)))) checks.push(response.result);
const sample = products[0] ? new URL(products[0]).pathname : '/';
for (const agent of ['Googlebot', 'bingbot', 'OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot']) checks.push((await check(sample, agent)).result);
const report = { checkedAt: new Date().toISOString(), origin, publicSitemapLocations: locations.length, scope: 'Public HTTP discovery checks only. No authenticated search-console, DNS, verified crawler-IP, merchant approval, ranking, or AI-citation claim.', checks };
const output = argument('--out');
if (output) { const path = resolve(output); await mkdir(dirname(path), { recursive: true }); await writeFile(path, JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify(report, null, 2));
if (process.argv.includes('--strict') && checks.some(check => check.error || check.status !== 200)) process.exitCode = 1;
