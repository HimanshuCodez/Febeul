import { SHOPPING_GUIDES } from '../../shared/shoppingGuides.js';
import { absoluteStorefrontUrl, categoryName, categorySlug, isSatin, sitemapUrls, STOREFRONT_ORIGIN } from '../../shared/storefrontSeo.js';
import { escapeHtml } from './render.js';

export function llmsText(catalog, discovery) {
  const categories = [...new Set(catalog.map(product => categorySlug(product.category)).filter(Boolean))];
  const line = (path, title) => `- [${String(title).replace(/[\r\n\[\]]/g, ' ')}](${absoluteStorefrontUrl(path)})`;
  return `# FEBEUL\n\n> Public nightwear and lingerie store serving India. Product pages list current INR prices, available sizes, materials and stock. Check the selected variant and published policies before purchasing.\n\nThis optional directory is not an access-control file or a guarantee of AI recommendations.\n\n## Collections\n${line('/products', 'Nightwear and lingerie')}\n${categories.map(category => line(`/products/${category}`, categoryName(category))).join('\n')}\n${catalog.some(isSatin) ? line('/collections/satin-nightwear', 'Satin nightwear') + '\n' : ''}\n## Guides\n${SHOPPING_GUIDES.map(guide => line(`/guides/${guide.slug}`, guide.title)).join('\n')}\n\n## Store information\n${line('/about', 'About FEBEUL')}\n${line('/contact', 'Contact FEBEUL')}\n${discovery.policies.map(policy => line(policy.path, policy.pageTitle)).join('\n')}\n\n## Discovery\n- [XML sitemap](${STOREFRONT_ORIGIN}/sitemap.xml)\n`;
}
export function sitemapChunks(urls, { maxUrls = 50000, maxBytes = 45 * 1024 * 1024 } = {}) {
  const chunks = []; let chunk = [], bytes = 200;
  for (const url of urls) {
    const size = new TextEncoder().encode(`<url><loc>${escapeHtml(url)}</loc></url>\n`).length;
    if (chunk.length && (chunk.length >= maxUrls || bytes + size > maxBytes)) { chunks.push(chunk); chunk = []; bytes = 200; }
    chunk.push(url); bytes += size;
  }
  if (chunk.length) chunks.push(chunk);
  return chunks;
}
export function renderSitemapIndex(chunks) { return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${chunks.map((_, index) => `<sitemap><loc>${STOREFRONT_ORIGIN}/sitemaps/${index + 1}.xml</loc></sitemap>`).join('')}</sitemapindex>`; }
export { sitemapUrls };
