import { SHOPPING_GUIDES } from '../../shared/shoppingGuides.js';
import { absoluteStorefrontUrl, categoryName, categorySlug, inStock, productPath, productSizes, stockedSizes, STOREFRONT_ORIGIN } from '../../shared/storefrontSeo.js';
import { responsiveImageProps } from '../../shared/responsiveImages.js';

export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
export const safeJson = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const link = (path, label) => `<a href="${escapeHtml(path)}">${escapeHtml(label)}</a>`;
const guideLinks = () => SHOPPING_GUIDES.map(guide => link(`/guides/${guide.slug}`, guide.title)).join(' · ');
const money = amount => `Rs ${Number(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export function productSummary(product) {
    const sizes = productSizes(product), available = stockedSizes(product);
    const prices = (available.length ? available : sizes).map(size => Number(size.price)).filter(price => price > 0 && Number.isFinite(price));
    return `<article><h2>${link(productPath(product), product.name)}</h2>
      <p>${prices.length ? `From ${money(Math.min(...prices))} · ` : ''}${inStock(product) ? 'In stock' : 'Out of stock'}</p>
      <p>Fabric: ${escapeHtml(product.fabric || 'See product details')}. Composition as listed: ${escapeHtml(product.materialComposition || 'Confirm with support')}.</p>
      <p>Sizes: ${escapeHtml([...new Set(sizes.map(size => size.size).filter(Boolean))].join(', ') || 'See product details')}. ${product.includedComponents ? `Included: ${escapeHtml(product.includedComponents)}.` : ''}</p>
    </article>`;
}

export function renderPageContent(page) {
    const nav = `<nav aria-label="Storefront">${link('/', 'FEBEUL')} · ${link('/products', 'Shop nightwear')} · ${link('/collections/satin-nightwear', 'Satin nightwear')} · ${link('/products/babydoll', 'Babydoll nightwear')} · ${link('/guides', 'Shopping guides')}</nav>`;
    let content = `<p>${escapeHtml(page.description)}</p>`;
    if (page.type === 'home') content += `<h2>Explore the collections</h2><p>${[...new Set(page.products.map(product => product.category).filter(Boolean))].map(category => link(`/products/${categorySlug(category)}`, categoryName(categorySlug(category)))).join(' · ')}</p><h2>Choose with confidence</h2><p>${guideLinks()}</p>`;
    if (page.type === 'guides') content += `<p>${guideLinks()}</p>`;
    if (page.type === 'guide') content += page.guide.sections.map(section => `<section><h2>${escapeHtml(section.title)}</h2>${section.paragraphs.map(paragraph => `<p>${escapeHtml(paragraph)}</p>`).join('')}</section>`).join('') + `<p>${guideLinks()} · ${link('/ReturnRefund', 'Return & Refund policy')} · ${link('/GiftWrap', 'Gift wrap options')} · ${link('/support', 'Ask support')}</p>`;
    if (page.type === 'collection') content += `<p>Compare each style's listed composition and included pieces. Confirm lining, stretch and strap adjustment with support when those details are not listed. ${link('/guides/nightwear-size-guide', 'How to choose your nightwear size')}</p>`;
    if (page.path === '/collections/satin-nightwear' && page.products.some(product => stockedSizes(product).some(size => Number(size.price) <= 1500))) content += '<p>Explore satin nightwear under Rs 1,500 where an in-stock size meets that budget. Use the price filter after the interactive collection loads, and check your selected size before purchasing.</p>';
    if (page.type === 'product') {
        const product = page.product;
        content += `<p>${link(`/products/${categorySlug(product.category)}`, categoryName(categorySlug(product.category)))} · ${link('/guides/nightwear-size-guide', 'Nightwear size guide')}</p>`;
        const image = product.variations?.flatMap(variation => variation.images || [])[0];
        if (image) content += `<img src="${escapeHtml(image)}" alt="${escapeHtml(product.name)}" width="320" loading="eager">`;
        content += `<dl>${[['Fabric', product.fabric], ['Composition as listed', product.materialComposition], ['Included pieces', product.includedComponents], ['Care', product.careInstructions]].filter(([, value]) => value).map(([name, value]) => `<dt>${name}</dt><dd>${escapeHtml(value)}</dd>`).join('')}</dl>`;
        content += `<h2>Sizes, prices and availability</h2><ul>${productSizes(product).map(size => `<li>${escapeHtml([size.color, size.size].filter(Boolean).join(' / '))}: ${money(size.price)} · ${Number(size.stock) > 0 ? 'In stock' : 'Out of stock'}</li>`).join('')}</ul>`;
        content += `<p>Use the product's delivery checker or checkout for your address-specific estimate. ${link('/ReturnRefund', 'Read return and exchange terms')}.</p>`;
    }
    if (page.products?.length) content += `<section aria-label="Products">${page.products.map(productSummary).join('')}</section>`;
    if (page.type === 'missing') content += `<p>${link('/products', 'Browse available products')}</p>`;
    return `<main class="seo-document">${nav}<h1>${escapeHtml(page.heading)}</h1>${content}</main>`;
}

export function renderHead(page) {
    const image = page.product?.variations?.flatMap(variation => variation.images || [])[0] || absoluteStorefrontUrl('/logo.jpg');
    return `<title data-seo>${escapeHtml(page.title)}</title>
      <meta data-seo name="description" content="${escapeHtml(page.description)}">
      <meta data-seo name="robots" content="${page.index ? 'index,follow,max-image-preview:large' : 'noindex,follow'}">
      <link data-seo rel="canonical" href="${escapeHtml(page.canonical)}">
      <meta data-seo property="og:site_name" content="FEBEUL">
      <meta data-seo property="og:type" content="${page.type === 'product' ? 'product' : 'website'}">
      <meta data-seo property="og:title" content="${escapeHtml(page.title)}">
      <meta data-seo property="og:description" content="${escapeHtml(page.description)}">
      <meta data-seo property="og:url" content="${escapeHtml(page.canonical)}">
      <meta data-seo property="og:image" content="${escapeHtml(image)}">
      <meta data-seo name="twitter:card" content="summary_large_image">
      ${page.schema ? `<script data-seo id="seo-schema" type="application/ld+json">${safeJson(page.schema)}</script>` : ''}`;
}

export function renderDocument(template, page, catalog = null, bootstrap = null) {
    const head = renderHead(page);
    const firstSlide = bootstrap?.hero_carousel?.slides?.[0];
    const preloads = page.type === 'home' && firstSlide ? [['(max-width: 767px)', firstSlide.mobile || firstSlide.desktop], ['(min-width: 768px)', firstSlide.desktop || firstSlide.mobile]].filter(([, source]) => source).map(([media, source]) => {
        const image = responsiveImageProps(source, { width: 1280, widths: media.includes('max-width') ? [360, 480, 640, 750, 960] : [640, 960, 1280, 1600, 1920] });
        return `<link rel="preload" as="image" fetchpriority="high" media="${media}" href="${escapeHtml(image.src)}"${image.srcSet ? ` imagesrcset="${escapeHtml(image.srcSet)}" imagesizes="100vw"` : ''}>`;
    }).join('') : '';
    return template.replace(/<!--seo-head-start-->[\s\S]*?<!--seo-head-end-->/, `<!--seo-head-start-->${head}<!--seo-head-end-->${preloads}`)
        .replace('<div id="root"></div>', `<div id="root">${page.type === 'private' ? '' : renderPageContent(page)}</div>${catalog ? `<script id="seo-catalog" type="application/json">${safeJson(catalog)}</script>` : ''}${bootstrap ? `<script id="storefront-bootstrap" type="application/json">${safeJson(bootstrap)}</script>` : ''}`);
}

export function renderSitemap(urls) {
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(url => `<url><loc>${escapeHtml(url)}</loc></url>`).join('\n')}\n</urlset>`;
}

export const robotsText = `# Search crawling is independent of any GPTBot training preference.\nUser-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${STOREFRONT_ORIGIN}/sitemap.xml\n`;
