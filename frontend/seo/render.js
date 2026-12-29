import { SHOPPING_GUIDES } from '../../shared/shoppingGuides.js';
import { absoluteStorefrontUrl, categoryName, categorySlug, inStock, productPath, productSizes, stockedSizes, STOREFRONT_ORIGIN } from '../../shared/storefrontSeo.js';
import { heroImageProps } from '../../shared/responsiveImages.js';
import { typographyFontUrl } from '../../shared/storefrontTypography.js';
import { resolveStorefrontTheme, storefrontThemeStyle } from '../../shared/storefrontTheme.js';
import { BUSINESS_CONTACT } from '../../shared/storefrontDiscovery.js';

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
    if (page.breadcrumbSchema) content = `<nav aria-label="Breadcrumb">${page.breadcrumbSchema.itemListElement.map(crumb => link(new URL(crumb.item).pathname, crumb.name)).join(' / ')}</nav>${content}`;
    if (page.type === 'policy') content += page.policy.content.map(section => `<section><h2>${escapeHtml(section.title)}</h2>${section.content.map(item => item.type === 'list' ? `<ul>${item.items.map(value => `<li>${escapeHtml(value)}</li>`).join('')}</ul>` : item.type === 'subheading' ? `<h3>${escapeHtml(item.text)}</h3>` : item.type === 'image' ? `<figure><img src="${escapeHtml(item.src)}" alt="${escapeHtml(item.alt)}" loading="lazy">${item.caption ? `<figcaption>${escapeHtml(item.caption)}</figcaption>` : ''}</figure>` : `<p>${escapeHtml(item.text)}</p>`).join('')}</section>`).join('');
    if (page.type === 'brand') content += page.sections.map(section => `<section><h2>${escapeHtml(section.title)}</h2>${section.paragraphs.map(paragraph => `<p>${escapeHtml(paragraph)}</p>`).join('')}</section>`).join('') + `<h2>Contact and shopping information</h2><p>${link('/products', 'Browse the collections')} · ${link('/guides', 'Read the shopping guides')} · ${link('/contact', 'Contact FEBEUL')}</p><p><a href="mailto:${BUSINESS_CONTACT.email}">${BUSINESS_CONTACT.email}</a> · <a href="${BUSINESS_CONTACT.whatsapp}">Chat on WhatsApp</a></p><p>${BUSINESS_CONTACT.city} · ${BUSINESS_CONTACT.hours}</p><p>${link('/support', 'Sign in for order support')}</p>`;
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
    const policies = `<nav aria-label="Store policies">${link('/DataPrivacy', 'Privacy policy')} · ${link('/TermsConditions', 'Terms and conditions')} · ${link('/ReturnRefund', 'Returns and refunds')} · ${link('/PaymentPolicy', 'Payment policy')} · ${link('/GiftWrapPolicy', 'Gift wrap policy')} · ${link('/LuxePolicy', 'Luxe policy')} · ${link('/GrievanceRedressals', 'Grievance redressal')} · ${link('/Faq', 'Frequently asked questions')}</nav>`;
    return `<main class="seo-document">${nav}<h1>${escapeHtml(page.heading)}</h1>${content}${policies}</main>`;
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
      ${page.schema ? `<script data-seo id="seo-schema" type="application/ld+json">${safeJson(page.schema)}</script>` : ''}
      ${page.siteSchema ? `<script data-seo id="seo-website-schema" type="application/ld+json">${safeJson(page.siteSchema)}</script>` : ''}
      ${page.breadcrumbSchema ? `<script data-seo id="seo-breadcrumb-schema" type="application/ld+json">${safeJson(page.breadcrumbSchema)}</script>` : ''}
      ${page.bingVerification ? `<meta name="msvalidate.01" content="${escapeHtml(page.bingVerification)}">` : ''}`;
}

// Show the actual first collection while the application downloads. These links
// work before React starts; the public SEO document remains the no-JS fallback.
function renderHomepageStartup(bootstrap) {
    const slide = bootstrap?.hero_carousel?.slides?.[0];
    if (bootstrap?.settings?.maintenanceMode || !(slide?.mobile || slide?.desktop)) return '';
    const theme = resolveStorefrontTheme(bootstrap.themeSettings).activeTheme;
    const seasonal = theme !== 'none';
    const styles = Object.entries(storefrontThemeStyle(theme) || {}).map(([key, value]) => `${key}:${value}`).join(';');
    const desktop = heroImageProps(slide.desktop || slide.mobile);
    const mobile = heroImageProps(slide.mobile || slide.desktop, { mobile: true });
    const desktopAvif = heroImageProps(slide.desktop || slide.mobile, { format: 'avif' });
    const mobileAvif = heroImageProps(slide.mobile || slide.desktop, { mobile: true, format: 'avif' });
    const responsive = image => image.srcSet ? ` srcset="${escapeHtml(image.srcSet)}" sizes="100vw"` : '';
    const avifSource = (image, media) => image.srcSet ? `<source type="image/avif" media="${media}" srcset="${escapeHtml(image.srcSet)}" sizes="100vw">` : '';
    const picture = `<picture data-storefront-hero>${avifSource(mobileAvif, '(max-width: 767px)')}${avifSource(desktopAvif, '(min-width: 768px)')}<source media="(max-width: 767px)" srcset="${escapeHtml(mobile.srcSet || mobile.src)}" sizes="100vw"><img class="storefront-initial-hero" src="${escapeHtml(desktop.src)}"${responsive(desktop)} width="1280" height="720" alt="${escapeHtml(slide.alt || 'Featured nightwear collection 1')}" fetchpriority="high" loading="eager" decoding="async"></picture>`;
    let href = '';
    try { const url = new URL(slide.link, STOREFRONT_ORIGIN); if (slide.link && ['http:', 'https:'].includes(url.protocol)) href = url.href; } catch { /* The collection image remains useful without a link. */ }
    const icon = path => `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
    const menu = icon('<path d="M4 6h16M4 12h16M4 18h16"/>');
    const search = icon('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>');
    const account = icon('<circle cx="12" cy="8" r="4"/><path d="M6 21v-2a6 6 0 0 1 12 0v2"/>');
    const bag = icon('<path d="m6 3-3 5v12a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V8l-3-5ZM3 8h18M9 12a3 3 0 0 0 6 0"/>');
    const help = icon('<path d="M3 14v-3a9 9 0 0 1 18 0v3M3 12h3v8H3zM18 12h3v8h-3z"/>');
    return `<div class="storefront-initial-home" style="${escapeHtml(styles)}">
      <div class="mobile-only${seasonal ? ' seasonal-mobile-message' : ''}" style="height:24px;background:#000;color:white;text-align:center;font-size:12px;line-height:24px">FEBEUL</div>
      <header class="w-full border-t border-white bg-white${seasonal ? ' seasonal-header' : ''}">
        <div class="christmas-topbar bg-black text-white"><div class="max-w-7xl mx-auto px-4 flex items-center justify-between" style="min-height:56px"><a href="/products">Shop the collection</a><a href="/support" class="flex items-center gap-1">${help}<span>Help</span></a></div></div>
        <div class="christmas-mainbar bg-[#f9aeaf] border-b"><div class="christmas-main-row max-w-7xl mx-auto px-4 py-2 flex items-center justify-between">
          <nav aria-label="Shop" class="flex-1 flex items-center"><a href="/products" aria-label="Browse collections" class="p-2 text-gray-700">${menu}</a><a href="/products?search=" aria-label="Search products" class="p-2 text-gray-700">${search}</a></nav>
          <div class="flex-shrink-0 flex-1 flex justify-center"><a href="/"${seasonal ? ' class="christmas-logo-link"' : ''}><picture><source type="image/webp" srcset="/brand-logo.webp"><img src="/removebgLogo.png" alt="Febeul" width="257" height="102" class="h-12 w-auto"></picture></a></div>
          <nav aria-label="Your shopping" class="christmas-tools flex-1 flex items-center justify-end gap-3 md:gap-5"><a href="/auth" aria-label="Sign in or create an account" class="text-gray-700">${account}</a><a href="/cart" aria-label="Shopping bag" class="text-gray-700">${bag}</a></nav>
        </div></div><nav class="christmas-navigation bg-black border-b" aria-label="Collections"><div class="hidden md:flex h-14 items-center justify-around text-white">${link('/products/babydoll', 'BABYDOLL')}${link('/products/lingerie', 'LINGERIE')}${link('/products/nighty', 'NIGHTY')}${link('/products/pajamas', 'PAJAMAS')}</div></nav>
      </header><section aria-label="Featured collections">${href ? `<a href="${escapeHtml(href)}">${picture}</a>` : picture}</section></div>`;
}

export function renderDocument(template, page, catalog = null, bootstrap = null) {
    const head = renderHead(page);
    const fontUrl = typographyFontUrl(bootstrap?.typographySettings);
    const fonts = fontUrl ? `<link id="google-fonts-typography" rel="preload" as="style" href="${escapeHtml(fontUrl)}">` : '';
    const startup = page.type === 'home' ? renderHomepageStartup(bootstrap) : '';
    const firstSlide = bootstrap?.hero_carousel?.slides?.[0];
    const preloads = page.type === 'home' && firstSlide ? [['(max-width: 767px)', firstSlide.mobile || firstSlide.desktop], ['(min-width: 768px)', firstSlide.desktop || firstSlide.mobile]].filter(([, source]) => source).map(([media, source]) => {
        const image = heroImageProps(source, { mobile: media.includes('max-width'), format: 'avif' });
        return `<link rel="preload" as="image" fetchpriority="high" media="${media}"${image.srcSet ? ' type="image/avif"' : ''} href="${escapeHtml(image.src)}"${image.srcSet ? ` imagesrcset="${escapeHtml(image.srcSet)}" imagesizes="100vw"` : ''}>`;
    }).join('') : '';
    return template.replace('class="storefront-booting"', startup ? 'class="storefront-booting storefront-home-booting"' : 'class="storefront-booting"')
        .replace(/<!--seo-head-start-->[\s\S]*?<!--seo-head-end-->/, `<!--seo-head-start-->${head}<!--seo-head-end-->${preloads}${fonts}`)
        .replace('<div id="root"></div>', `<div id="root">${startup}${page.type === 'private' ? '' : renderPageContent(page)}</div>${catalog ? `<script id="seo-catalog" type="application/json">${safeJson(catalog)}</script>` : ''}${bootstrap ? `<script id="storefront-bootstrap" type="application/json">${safeJson(bootstrap)}</script>` : ''}`);
}

export function renderSitemap(urls) {
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(url => `<url><loc>${escapeHtml(url)}</loc></url>`).join('\n')}\n</urlset>`;
}

export const robotsText = `# Search crawling is independent of any GPTBot training preference.\nUser-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${STOREFRONT_ORIGIN}/sitemap.xml\n`;
