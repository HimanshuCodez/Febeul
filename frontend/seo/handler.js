/* global process */
import { needsSeoCatalog, publicCatalog, resolveSeoPage, sitemapUrls, STOREFRONT_ORIGIN } from '../../shared/storefrontSeo.js';
import { renderDocument, renderSitemap, robotsText } from './render.js';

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

export function createSeoHandler({ loadCatalog = createCatalogLoader(), loadTemplate, preview = process.env.VERCEL_ENV === 'preview' } = {}) {
    if (typeof loadTemplate !== 'function') throw new TypeError('The storefront HTML template must be provided at build time.');
    return async (req, res) => {
        if (!['GET', 'HEAD'].includes(req.method)) { res.setHeader('Allow', 'GET, HEAD'); res.statusCode = 405; return res.end(); }
        const incoming = new URL(req.url, STOREFRONT_ORIGIN);
        const route = req.query?.seo_path || incoming.searchParams.get('seo_path') || incoming.pathname;
        if (typeof route !== 'string' || !route.startsWith('/') || route.length > 2048) { res.statusCode = 400; return res.end('Invalid path'); }
        incoming.searchParams.delete('seo_path'); incoming.pathname = route;
        if (route === '/robots.txt') { res.setHeader('Content-Type', 'text/plain; charset=utf-8'); return res.end(req.method === 'HEAD' ? '' : robotsText); }
        try {
            let catalog = [], catalogUnavailable = false;
            if (needsSeoCatalog(route) || route === '/sitemap.xml') {
                try { catalog = await loadCatalog(); }
                catch (error) {
                    // Static home/guide content remains useful during an API cold start.
                    if (route !== '/' && route !== '/guides' && !route.startsWith('/guides/')) throw error;
                    catalogUnavailable = true;
                }
            }
            if (route === '/sitemap.xml') {
                res.setHeader('Content-Type', 'application/xml; charset=utf-8');
                res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
                return res.end(req.method === 'HEAD' ? '' : renderSitemap(sitemapUrls(catalog)));
            }
            const page = resolveSeoPage(route, incoming.search, catalog);
            if (page.redirect) { res.statusCode = 308; res.setHeader('Location', page.redirect + incoming.search); return res.end(); }
            if (preview) page.index = false;
            res.statusCode = page.status;
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            // The HTML contains public catalog data only, independent of cookies or user agent.
            res.setHeader('Cache-Control', page.type === 'private' || preview ? 'private, no-store' : 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
            if (!page.index) res.setHeader('X-Robots-Tag', 'noindex, follow');
            const html = renderDocument(await loadTemplate(), page, needsSeoCatalog(route) && !catalogUnavailable ? catalog : null);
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
