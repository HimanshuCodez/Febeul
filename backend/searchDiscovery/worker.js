import { createHash, randomUUID } from 'node:crypto';
import productModel from '../models/productModel.js';
import policyModel from '../models/policyModel.js';
import cmsModel from '../models/cmsModel.js';
import { DEFAULT_SOCIAL_SETTINGS } from '../utils/socialSettings.js';
import { SearchDiscoveryUrl, SearchDiscoveryClock } from './models.js';
import { publicDiscovery } from '../../shared/storefrontDiscovery.js';
import { publicCatalog, sitemapUrls, productPath, STOREFRONT_ORIGIN, categorySlug, isSatin } from '../../shared/storefrontSeo.js';
import { SHOPPING_GUIDES } from '../../shared/shoppingGuides.js';
import { BRAND_PAGES } from '../../shared/storefrontDiscovery.js';
import { DEFAULT_INDEXNOW_KEY } from '../../shared/indexnowKey.js';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const indexNowKey = () => process.env.INDEXNOW_KEY || DEFAULT_INDEXNOW_KEY;
export const indexNowEnabled = () => process.env.INDEXNOW_ENABLED === 'true' && /^[a-zA-Z0-9-]{8,128}$/.test(indexNowKey());
const uniqueWrite = promise => promise.catch(error => { if (error.code !== 11000) throw error; });

export async function loadDiscoverySnapshot() {
  const [products, policies, social] = await Promise.all([
    productModel.find({ isActive: { $ne: false }, isLuxePrive: { $ne: true } }).select('name description category fabric materialComposition includedComponents type materialType careInstructions bestseller date variations merchantFeedStatus').lean(),
    policyModel.find({}).select('policyName pageTitle content updatedAt').lean(),
    cmsModel.findOne({ name: 'socialSettings' }).select('content').lean(),
  ]);
  return { catalog: publicCatalog(products), discovery: publicDiscovery({ policies, socialSettings: social?.content || DEFAULT_SOCIAL_SETTINGS }) };
}
export function discoveryFingerprints(catalog, discovery) {
  const facts = catalog.map(product => ({ ...product, merchantFeedStatus: undefined, variations: product.variations.map(variation => ({ ...variation, sizes: variation.sizes.map(size => ({ size: size.size, price: size.price, mrp: size.mrp, available: Number(size.stock) > 0 })) })) }));
  const signatures = new Map(facts.map(product => [productPath(product), hash(product)]));
  const categories = new Map();
  for (const product of facts) { const category = categorySlug(product.category); const list = categories.get(category) || []; list.push(signatures.get(productPath(product))); categories.set(category, list); }
  const policySignatures = new Map(discovery.policies.map(policy => [policy.path, hash({ title: policy.pageTitle, content: policy.content })]));
  const all = [...signatures].sort(([a], [b]) => a.localeCompare(b));
  return new Map(sitemapUrls(catalog, discovery).filter(url => { const parsed = new URL(url); return parsed.origin === STOREFRONT_ORIGIN && !parsed.search && !parsed.hash; }).map(url => {
    const path = new URL(url).pathname;
    const guide = SHOPPING_GUIDES.find(item => path === `/guides/${item.slug}`);
    const content = signatures.get(path) || policySignatures.get(path) || (path.startsWith('/products/') ? categories.get(path.slice(10))?.sort() : path === '/collections/satin-nightwear' ? facts.filter(isSatin).map(product => signatures.get(productPath(product))).sort() : guide ? [guide, all.slice(0, 8)] : path === '/guides' ? SHOPPING_GUIDES : BRAND_PAGES[path] ? [BRAND_PAGES[path], discovery.sameAs] : [all, discovery.sameAs]);
    return [url, hash(content || path)];
  }));
}
export async function reconcileDiscovery({ now = new Date(), snapshot } = {}) {
  const source = snapshot || await loadDiscoverySnapshot(), current = discoveryFingerprints(source.catalog, source.discovery);
  const previous = await SearchDiscoveryUrl.find({}).select('_id fingerprint visible').lean(), saved = new Map(previous.map(row => [row._id, row]));
  const operations = [];
  for (const [url, fingerprint] of current) {
    const before = saved.get(url);
    if (!before) operations.push({ updateOne: { filter: { _id: url }, update: { $setOnInsert: { fingerprint, visible: true, revision: 1, status: 'pending', dueAt: now, attempts: 0 } }, upsert: true } });
    else if (before.fingerprint !== fingerprint || !before.visible) operations.push({ updateOne: { filter: { _id: url, fingerprint: before.fingerprint, visible: before.visible }, update: { $set: { fingerprint, visible: true, status: 'pending', dueAt: now, attempts: 0, errorCode: '' }, $inc: { revision: 1 } } } });
  }
  for (const before of previous) if (before.visible && !current.has(before._id)) operations.push({ updateOne: { filter: { _id: before._id, fingerprint: before.fingerprint, visible: true }, update: { $set: { visible: false, fingerprint: 'removed', status: 'pending', dueAt: now, attempts: 0 }, $inc: { revision: 1 } } } });
  for (let offset = 0; offset < operations.length; offset += 500) {
    try { await SearchDiscoveryUrl.bulkWrite(operations.slice(offset, offset + 500), { ordered: false }); }
    catch (error) { if (!error.writeErrors?.length || error.writeErrors.some(issue => issue.code !== 11000)) throw error; }
  }
  return { publicUrls: current.size, changed: operations.length };
}
export async function submitDiscovery({ now = new Date(), fetcher = fetch, limit = 1000 } = {}) {
  if (!indexNowEnabled()) return { disabled: true };
  const lease = randomUUID(), available = { status: { $in: ['pending', 'retry', 'sending'] }, dueAt: { $lte: now }, $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }] };
  const candidates = await SearchDiscoveryUrl.find(available).sort({ dueAt: 1, _id: 1 }).limit(Math.min(10000, limit)).select('_id').lean();
  if (!candidates.length) return { submitted: 0 };
  await SearchDiscoveryUrl.updateMany({ ...available, _id: { $in: candidates.map(row => row._id) } }, { $set: { status: 'sending', lease, leaseUntil: new Date(+now + 120000) }, $inc: { attempts: 1 } });
  const jobs = await SearchDiscoveryUrl.find({ lease }).lean();
  if (!jobs.length) return { submitted: 0 };
  const safe = jobs.every(job => { const url = new URL(job._id); return url.origin === STOREFRONT_ORIGIN && !url.search && !url.hash; });
  if (!safe) throw new Error('INVALID_INDEXNOW_URL');
  let code = 0;
  try {
    const response = await fetcher('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify({ host: new URL(STOREFRONT_ORIGIN).host, key: indexNowKey(), keyLocation: `${STOREFRONT_ORIGIN}/${indexNowKey()}.txt`, urlList: jobs.map(job => job._id) }), signal: AbortSignal.timeout(15000) });
    code = response.status;
  } catch { /* Ambiguous indexing notifications may safely be retried. */ }
  const accepted = [200, 202].includes(code), permanent = [400, 422].includes(code);
  await SearchDiscoveryUrl.bulkWrite(jobs.map(job => ({ updateOne: { filter: { _id: job._id, lease, revision: job.revision }, update: { $set: { status: accepted ? 'accepted' : permanent || job.attempts >= 8 ? 'failed' : 'retry', responseCode: code, ...(accepted ? { acceptedAt: now, errorCode: '' } : { errorCode: code ? `HTTP_${code}` : 'NETWORK_ERROR', dueAt: new Date(+now + Math.min(code === 403 ? 3600000 : 60000 * 2 ** (job.attempts - 1), 86400000)) }) }, $unset: { lease: '', leaseUntil: '' } } } })));
  await SearchDiscoveryClock.updateOne({ _id: 'worker' }, { $set: { lastSubmittedAt: now, lastResponseCode: code } }, { upsert: true });
  console.info('IndexNow result', { submitted: jobs.length, responseCode: code, accepted });
  return { submitted: jobs.length, responseCode: code, accepted };
}
let running = false;
export async function searchDiscoveryTick() {
  if (running || !indexNowEnabled()) return;
  running = true;
  try {
    const now = new Date(), lease = randomUUID();
    await uniqueWrite(SearchDiscoveryClock.updateOne({ _id: 'reconcile' }, { $setOnInsert: { leaseUntil: new Date(0) } }, { upsert: true }));
    const clock = await SearchDiscoveryClock.findOneAndUpdate({ _id: 'reconcile', leaseUntil: { $lte: now } }, { $set: { lease, leaseUntil: new Date(+now + 300000) } }, { new: true });
    if (clock) {
      try { await reconcileDiscovery({ now }); await SearchDiscoveryClock.updateOne({ _id: 'reconcile', lease }, { $set: { lastReconciledAt: now } }); }
      finally { await SearchDiscoveryClock.updateOne({ _id: 'reconcile', lease }, { $set: { leaseUntil: new Date(+now + 60000) }, $unset: { lease: '' } }); }
    }
    await submitDiscovery({ now });
  } catch (error) { console.error('Search discovery tick failed', { code: error.code || error.name }); }
  finally { running = false; }
}
export function startSearchDiscoveryWorker() {
  if (!indexNowEnabled() || process.env.INDEXNOW_WORKER_ENABLED === 'false') return;
  void searchDiscoveryTick(); const timer = setInterval(() => void searchDiscoveryTick(), 60000); timer.unref(); return timer;
}
