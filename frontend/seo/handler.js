/* global process */
import { needsSeoCatalog, publicCatalog, resolveSeoPage, sitemapUrls, STOREFRONT_ORIGIN } from '../../shared/storefrontSeo.js';
import { renderDocument, renderSitemap, robotsText } from './render.js';
import { publicStorefrontBootstrap } from '../../shared/storefrontBootstrap.js';
import { isPolicyPath, publicDiscovery } from '../../shared/storefrontDiscovery.js';
import { merchantItems, renderMerchantFeed } from './feeds.js';
import { llmsText, sitemapChunks, renderSitemapIndex } from './discoveryFiles.js';
import { DEFAULT_INDEXNOW_KEY } from '../../shared/indexnowKey.js';

export function createDiscoveryLoader({ fetcher = fetch, backend = process.env.VITE_BACKEND_URL || 'https://febeul-gmqe.onrender.com', now = Date.now } = {}) {
    let cached, loadedAt = 0, pending;
    return async () => {
        if (cached && now() - loadedAt < 60000) return cached;
        if (pending) return pending;
        pending = (async () => {
            try {
                const response = await fetcher(`${backend.replace(/\/$/, '')}/api/cms/storefront_discovery`, { signal: AbortSignal.timeout(3000) });
                const data = response.ok && await response.json();
                if (!data?.success || !data.content) throw new Error('Discovery content unavailable');
                cached = publicDiscovery(data.content); loadedAt = now(); return cached;
            } catch (error) { if (cached && now() - loadedAt < 300000) return cached; throw error; }
        })().finally(() => { pending = undefined; });
        return pending;
    };
}

export function createBootstrapLoader({ fetcher = fetch, backend = process.env.VITE_BACKEND_URL || 'https://febeul-gmqe.onrender.com', now = Date.now } = {}) {
    let cached, loadedAt = 0, pending;
    const stale = () => cached && now() - loadedAt < 300000 ? cached : null;
    return async () => {
        if (cached && now() - loadedAt < 60000) return cached;
        if (pending) return pending;
        pending = (async () => {
            try {
                const response = await fetcher(`${backend.replace(/\/$/, '')}/api/cms/storefront_bootstrap`, { signal: AbortSignal.timeout(4000) });
                if (!response.ok) return stale();
                const data = await response.json();
                if (!data.success || !data.content) return stale();
                cached = publicStorefrontBootstrap(data.content); loadedAt = now(); return cached;
            } catch { return stale(); }
        })().finally(() => { pending = undefined; });
        return pending;
    };
}

export function createCatalogLoader({ fetcher = fetch, backend = process.env.VITE_BACKEND_URL || 'https://febeul-gmqe.onrender.com', now = Date.now } = {}) {
    let cached, loadedAt = 0, pending;
    return async () => {
        if (cached && now() - loadedAt < 60000) return cached;
        if (pending) return pending;
        pending = (async () => {
            try {
                const response = await fetcher(`${backend.replace(/\/$/, '')}/api/product/list`, { signal: AbortSignal.timeout(12000), headers: { Accept: 'application/json' } });
                if (!response.ok) throw new Error('Catalog unavailable');
                const data = await response.json();
                if (!data.success || !Array.isArray(data.products)) throw new Error('Catalog unavailable');
                cached = publicCatalog(data.products); loadedAt = now(); return cached;
            } catch {
                if (cached && now() - loadedAt < 300000) return cached;
                throw new Error('Public catalog temporarily unavailable');
            }
        })().finally(() => { pending = undefined; });
        return pending;
    };
}

export function createSeoHandler({ loadCatalog = createCatalogLoader(), loadBootstrap = async () => null, loadDiscovery = async () => ({ sameAs: [], policies: [] }), loadTemplate, indexNowKey = process.env.INDEXNOW_KEY || DEFAULT_INDEXNOW_KEY, bingVerification = process.env.BING_SITE_VERIFICATION || '', preview = process.env.VERCEL_ENV === 'preview' } = {}) {
    if (typeof loadTemplate !== 'function') throw new TypeError('The storefront HTML template must be provided at build time.');
    return async (req, res) => {
        if (!['GET', 'HEAD'].includes(req.method)) { res.setHeader('Allow', 'GET, HEAD'); res.statusCode = 405; return res.end(); }
        const incoming = new URL(req.url, STOREFRONT_ORIGIN);
        const route = req.query?.seo_path || incoming.searchParams.get('seo_path') || incoming.pathname;
        if (typeof route !== 'string' || !route.startsWith('/') || route.length > 2048) { res.statusCode = 400; return res.end('Invalid path'); }
        incoming.searchParams.delete('seo_path'); incoming.pathname = route;
        if (preview) res.setHeader('X-Robots-Tag', 'noindex, follow');
        if (route === '/robots.txt') { res.setHeader('Content-Type', 'text/plain; charset=utf-8'); return res.end(req.method === 'HEAD' ? '' : preview ? 'User-agent: *\nDisallow: /\n' : robotsText); }
        if (/^[a-zA-Z0-9-]{8,128}$/.test(indexNowKey) && route === `/${indexNowKey}.txt` && !preview) { res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.setHeader('Cache-Control', 'public, max-age=300'); return res.end(req.method === 'HEAD' ? '' : indexNowKey); }
        try {
            const bootstrap = route === '/' ? Promise.resolve().then(loadBootstrap).catch(() => null) : Promise.resolve(null);
            const publicFile = route === '/sitemap.xml' || /^\/sitemaps\/\d+\.xml$/.test(route) || route === '/llms.txt' || /^\/feeds\/products\.(xml|json)$/.test(route);
            const discoveryPromise = publicFile || isPolicyPath(route) || ['/', '/about', '/contact'].includes(route) ? Promise.resolve().then(loadDiscovery).catch(error => ({ error, sameAs: [], policies: [] })) : Promise.resolve({ sameAs: [], policies: [] });
            let catalog = [], catalogUnavailable = false;
            if (needsSeoCatalog(route) || publicFile) {
                try { catalog = await loadCatalog(); }
                catch (error) {
                    // Static home/guide content remains useful during an API cold start.
                    if (route !== '/' && route !== '/guides' && !route.startsWith('/guides/')) throw error;
                    catalogUnavailable = true;
                }
            }
            const discovery = await discoveryPromise;
            if (discovery.error && (isPolicyPath(route) || route === '/sitemap.xml' || route.startsWith('/sitemaps/'))) throw discovery.error;
            if (route === '/llms.txt') { res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60'); return res.end(req.method === 'HEAD' ? '' : llmsText(catalog, discovery)); }
            if (/^\/feeds\/products\.(xml|json)$/.test(route)) {
                const items = merchantItems(catalog), json = route.endsWith('.json');
                res.setHeader('Content-Type', json ? 'application/json; charset=utf-8' : 'application/xml; charset=utf-8');
                res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
                res.setHeader('X-Robots-Tag', 'noindex');
                return res.end(req.method === 'HEAD' ? '' : json ? JSON.stringify({ currency: 'INR', market: 'IN', items }) : renderMerchantFeed(items));
            }
            if (route === '/sitemap.xml' || /^\/sitemaps\/\d+\.xml$/.test(route)) {
                const chunks = sitemapChunks(sitemapUrls(catalog, discovery));
                res.setHeader('Content-Type', 'application/xml; charset=utf-8');
                res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
                if (route === '/sitemap.xml') return res.end(req.method === 'HEAD' ? '' : chunks.length > 1 ? renderSitemapIndex(chunks) : renderSitemap(chunks[0] || []));
                const part = Number(route.match(/(\d+)\.xml$/)[1]);
                if (part < 1 || part > chunks.length || String(part) !== route.split('/')[2].slice(0, -4)) { res.statusCode = 404; res.setHeader('Cache-Control', 'no-store'); return res.end(); }
                return res.end(req.method === 'HEAD' ? '' : renderSitemap(chunks[part - 1]));
            }
            const page = resolveSeoPage(route, incoming.search, catalog, discovery);
            if (/^[a-zA-Z0-9_-]{8,200}$/.test(bingVerification)) page.bingVerification = bingVerification;
            if (page.redirect) { res.statusCode = 308; res.setHeader('Location', page.redirect + incoming.search); return res.end(); }
            if (preview) page.index = false;
            res.statusCode = page.status;
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            // The HTML contains public catalog data only, independent of cookies or user agent.
            res.setHeader('Cache-Control', page.type === 'private' || preview ? 'private, no-store' : 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
            if (!page.index) res.setHeader('X-Robots-Tag', 'noindex, follow');
            let html = renderDocument(await loadTemplate(), page, needsSeoCatalog(route) && !catalogUnavailable ? catalog : null, await bootstrap);
            if (page.type !== 'private' && (discovery.sameAs.length || page.policy)) html = html.replace('</body>', `<script id="seo-discovery" type="application/json">${JSON.stringify({ sameAs: discovery.sameAs, policies: page.policy ? [page.policy] : [] }).replace(/</g, '\\u003c')}</script></body>`);
            return res.end(req.method === 'HEAD' ? '' : html);
        } catch {
            res.statusCode = 503; res.setHeader('Retry-After', '60'); res.setHeader('Cache-Control', 'no-store');
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            if (req.method === 'HEAD') return res.end();
            try {
                const page = { type: 'error', index: false, title: 'FEBEUL temporarily unavailable', heading: 'Please try again shortly', description: 'The public catalog is temporarily unavailable. You can retry shortly.', canonical: STOREFRONT_ORIGIN + incoming.pathname };
                return res.end(renderDocument(await loadTemplate(), page));
            } catch { return res.end('<!doctype html><html lang="en"><head><title>FEBEUL temporarily unavailable</title></head><body><h1>Please try again shortly</h1></body></html>'); }
        }
    };
}
