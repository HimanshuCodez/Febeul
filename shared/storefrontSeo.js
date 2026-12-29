import { SHOPPING_GUIDES, guideFor } from './shoppingGuides.js';
import { BRAND_PAGES, BUSINESS_CONTACT, policyForPath, POLICY_ROUTES } from './storefrontDiscovery.js';

export const STOREFRONT_ORIGIN = 'https://www.febeul.com';
export const absoluteStorefrontUrl = path => new URL(`/${String(path).replace(/^\/+/, '')}`, STOREFRONT_ORIGIN).href;
export const textContent = value => String(value || '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
export const categorySlug = name => String(name || '').trim().toLowerCase().replace(/\s+/g, '-');
export const categoryName = slug => String(slug || '').replace(/-/g, ' ').replace(/\b\w/g, character => character.toUpperCase());
export const productPath = product => `/product/${product._id}`;
export const isPublicProduct = product => /^[a-f\d]{24}$/i.test(String(product?._id)) && product.isActive !== false && !product.isLuxePrive && typeof product.name === 'string' && product.name.trim().length > 0;
export const productSizes = product => (product.variations || []).flatMap(variation => (variation.sizes || []).map(size => ({ ...size, sku: variation.sku, color: variation.color })));
export const stockedSizes = product => productSizes(product).filter(size => Number(size.stock) > 0 && Number.isFinite(Number(size.price)) && Number(size.price) > 0);
export const inStock = product => stockedSizes(product).length > 0;
export const isSatin = product => /\bsatin\b/i.test([product.fabric, product.materialComposition, product.materialType].filter(Boolean).join(' '));
export const publicCatalog = products => (Array.isArray(products) ? products : []).filter(isPublicProduct).map(product => ({
    _id: String(product._id), name: product.name, description: textContent(product.description), category: product.category,
    fabric: product.fabric, materialComposition: product.materialComposition, includedComponents: product.includedComponents,
    type: product.type, materialType: product.materialType, careInstructions: product.careInstructions,
    bestseller: product.bestseller === true, date: Number.isFinite(Number(product.date)) ? Number(product.date) : 0,
    merchantFeedStatus: product.merchantFeedStatus === 'approved' ? 'approved' : 'excluded',
    variations: (product.variations || []).map(variation => ({ color: variation.color, sku: variation.sku, images: (variation.images || []).filter(image => typeof image === 'string' && /^https?:\/\//i.test(image)), sizes: (variation.sizes || []).map(({ size, price, mrp, stock }) => ({ size, price, mrp, stock })) })),
}));

export function collectionProducts(pathname, products) {
    if (pathname === '/collections/satin-nightwear') return products.filter(isSatin);
    const parts = pathname.split('/').filter(Boolean);
    let result = products;
    if (parts[0] === 'products' && parts[1]) result = result.filter(product => categorySlug(product.category) === parts[1].toLowerCase());
    if (parts[2] && parts[3] && ['fabric', 'type'].includes(parts[2])) result = result.filter(product => categorySlug(product[parts[2]]).includes(parts[3].toLowerCase()));
    return result;
}

export function productStructuredData(product) {
    const url = absoluteStorefrontUrl(productPath(product));
    const offers = productSizes(product).filter(size => Number(size.price) > 0 && Number.isFinite(Number(size.price))).map(size => ({
        '@type': 'Offer', url: `${url}?${new URLSearchParams({ ...(size.sku ? { sku: size.sku } : {}), ...(size.color ? { color: size.color } : {}), size: String(size.size) })}`, priceCurrency: 'INR', price: Number(size.price),
        availability: Number(size.stock) > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        itemCondition: 'https://schema.org/NewCondition',
        ...(size.sku ? { sku: size.sku } : {}), name: [size.color, size.size].filter(Boolean).join(' / '),
    }));
    return { '@context': 'https://schema.org', '@type': 'Product', '@id': `${url}#product`, name: product.name.trim(), url,
        description: textContent(product.description).slice(0, 5000), brand: { '@type': 'Brand', name: 'FEBEUL' },
        image: [...new Set((product.variations || []).flatMap(variation => variation.images || []))].slice(0, 10),
        ...(product.variations?.length === 1 && product.variations[0].sku ? { sku: product.variations[0].sku } : {}),
        ...(product.materialComposition || product.fabric ? { material: product.materialComposition || product.fabric } : {}),
        ...(offers.length ? { offers } : {}),
    };
}

const privateRoute = /^(?:auth|forgot-password|profile|address|wishlist|cart|checkout|myorders|order-detail|notifications|support|log)(?:\/|$)/i;
const staticTitles = { '/GiftWrap': 'Gift Wrap', '/luxe': 'Luxe Membership', '/Faq': 'Frequently Asked Questions', '/ReturnRefund': 'Return & Refund Policy', '/DataPrivacy': 'Privacy Policy', '/PaymentPolicy': 'Payment Policy', '/TermsConditions': 'Terms & Conditions', '/GrievanceRedressals': 'Grievance Redressals', '/GiftWrapPolicy': 'Gift Wrap Policy', '/LuxePolicy': 'Luxe Membership Policy', '/ReviewRating': 'Reviews' };
export function needsSeoCatalog(pathname) {
    return pathname === '/' || /^\/(product|products|collections|guides)(?:\/|$)/.test(pathname) || ['/new-and-now', '/bestsellers'].includes(pathname);
}

export function resolveSeoPage(pathname, search = '', products = [], discovery = {}) {
    let path;
    try { path = decodeURI(pathname).replace(/\/+$/, '') || '/'; } catch { path = '/invalid-url'; }
    if (path === '/collections/babydoll-nightwear') return { redirect: '/products/babydoll', status: 308 };
    if (path === '/PrimeMember') return { redirect: '/luxe', status: 308 };
    if (path === '/index.html') return { redirect: '/', status: 308 };
    const page = { path, canonical: absoluteStorefrontUrl(path), status: 200, index: true, title: 'FEBEUL | Nightwear & Lingerie in India', heading: 'FEBEUL nightwear & lingerie', description: 'Explore FEBEUL nightwear, babydolls, satin styles and lingerie. Compare current INR prices, available sizes and product details.', products: [], type: 'static' };
    const catalog = products.filter(isPublicProduct);
    const policy = policyForPath(path, discovery);
    if (path.startsWith('/policy/') && POLICY_ROUTES[path.slice(8)]) return { redirect: POLICY_ROUTES[path.slice(8)], status: 308 };
    const productMatch = path.match(/^\/product\/([a-f\d]{24})$/i);
    const guideMatch = path.match(/^\/guides\/([^/]+)$/);
    if (path === '/') { page.type = 'home'; page.products = catalog.filter(inStock).slice(0, 8); }
    else if (productMatch) {
        const product = catalog.find(item => String(item._id).toLowerCase() === productMatch[1].toLowerCase());
        if (!product) return { ...page, type: 'missing', status: 404, index: false, title: 'Product unavailable | FEBEUL', heading: 'Product unavailable', description: 'This product is not currently published. Browse the current FEBEUL collection.' };
        if (path !== productPath(product)) return { redirect: productPath(product), status: 308 };
        const name = product.name.trim();
        Object.assign(page, { type: 'product', product, heading: name, title: `${name} | FEBEUL`, description: `${name}. ${textContent(product.description)}`.slice(0, 160), schema: productStructuredData(product) });
    } else if (/^\/products(?:\/|$)/.test(path) || path === '/collections/satin-nightwear') {
        page.type = 'collection'; page.products = collectionProducts(path, catalog);
        if (/^\/products\/[^/]+$/.test(path) && page.products.length && path !== `/products/${categorySlug(page.products[0].category)}`) return { redirect: `/products/${categorySlug(page.products[0].category)}`, status: 308 };
        page.heading = path === '/collections/satin-nightwear' ? 'Satin nightwear' : path === '/products' ? 'Nightwear & lingerie' : `${categoryName(path.split('/')[2])} nightwear`;
        page.title = `${page.heading} in India | FEBEUL`;
        page.description = `Shop ${page.heading.toLowerCase()} at FEBEUL. Compare listed fabric composition, current INR prices, size options and stock before choosing your style.`;
        if (path.split('/').filter(Boolean).length > 2 || !page.products.length) page.index = false;
        if (/^\/products\/[^/]+$/.test(path) && !page.products.length) Object.assign(page, { type: 'missing', status: 404, index: false, heading: 'Collection unavailable', title: 'Collection unavailable | FEBEUL' });
    } else if (guideMatch && guideFor(guideMatch[1])) {
        page.type = 'guide'; page.guide = guideFor(guideMatch[1]); page.heading = page.guide.title;
        page.title = `${page.heading} | FEBEUL`; page.description = page.guide.description;
        page.products = catalog.filter(product => inStock(product) && (guideMatch[1] !== 'nightwear-gifts' || isSatin(product))).slice(0, 6);
    } else if (path === '/guides') {
        Object.assign(page, { type: 'guides', heading: 'Nightwear shopping guides', title: 'Nightwear Size & Gift Guides | FEBEUL', description: 'Practical FEBEUL guides to measuring for nightwear and choosing a nightwear gift.' });
    } else if (['/new-and-now', '/bestsellers'].includes(path)) {
        const selected = path === '/bestsellers' ? catalog.filter(product => product.bestseller) : [...catalog].sort((a, b) => Number(b.date || 0) - Number(a.date || 0));
        Object.assign(page, { type: 'collection', products: selected, heading: path === '/bestsellers' ? 'Bestsellers' : 'New & now', title: `${path === '/bestsellers' ? 'Bestsellers' : 'New Nightwear'} | FEBEUL`, index: selected.length > 0 });
    } else if (BRAND_PAGES[path]) {
        Object.assign(page, { type: 'brand', heading: BRAND_PAGES[path].title, title: `${BRAND_PAGES[path].title} | FEBEUL`, description: BRAND_PAGES[path].description, sections: BRAND_PAGES[path].sections });
    } else if (policy) {
        Object.assign(page, { type: 'policy', policy, heading: policy.pageTitle, title: `${policy.pageTitle} | FEBEUL`, description: `Read ${policy.pageTitle} for FEBEUL. Check the current published terms before shopping.` });
    } else if (staticTitles[path]) {
        page.heading = staticTitles[path] || 'Store policy'; page.title = `${page.heading} | FEBEUL`; page.index = false;
    } else if (privateRoute.test(path.slice(1))) {
        Object.assign(page, { type: 'private', index: false, title: 'Your account | FEBEUL', heading: 'Your FEBEUL account', description: 'Sign in to manage your FEBEUL account and orders.' });
    } else {
        Object.assign(page, { type: 'missing', status: 404, index: false, heading: 'Page not found', title: 'Page not found | FEBEUL', description: 'Browse the current FEBEUL nightwear collection.' });
    }
    const query = new URLSearchParams(search);
    if ([...query.keys()].some(key => !/^utm_/i.test(key) && !['febeul_ref', 'sku', 'color', 'size', 'gclid', 'fbclid'].includes(key))) page.index = false;
    if (!page.schema && page.index && page.products.length) page.schema = { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: page.products.map((product, index) => ({ '@type': 'ListItem', position: index + 1, name: product.name, url: absoluteStorefrontUrl(productPath(product)) })) };
    const organization = { '@context': 'https://schema.org', '@type': 'Organization', '@id': `${STOREFRONT_ORIGIN}/#organization`, name: 'FEBEUL', url: STOREFRONT_ORIGIN, logo: absoluteStorefrontUrl('/removebgLogo.png'), contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', email: BUSINESS_CONTACT.email, url: absoluteStorefrontUrl('/contact') }, ...(discovery.sameAs?.length ? { sameAs: discovery.sameAs } : {}) };
    if (page.type === 'home' || page.type === 'brand') page.schema = organization;
    if (page.index) {
        page.siteSchema = { '@context': 'https://schema.org', '@type': 'WebSite', '@id': `${STOREFRONT_ORIGIN}/#website`, name: 'FEBEUL', url: `${STOREFRONT_ORIGIN}/`, publisher: { '@id': organization['@id'] } };
        if (path !== '/') {
            const crumbs = [{ name: 'FEBEUL', item: `${STOREFRONT_ORIGIN}/` }];
            if (page.type === 'product') crumbs.push({ name: categoryName(categorySlug(page.product.category)), item: absoluteStorefrontUrl(`/products/${categorySlug(page.product.category)}`) });
            else if (page.type === 'guide') crumbs.push({ name: 'Shopping guides', item: absoluteStorefrontUrl('/guides') });
            crumbs.push({ name: page.heading, item: page.canonical });
            page.breadcrumbSchema = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map((crumb, index) => ({ '@type': 'ListItem', position: index + 1, ...crumb })) };
        }
    }
    return page;
}

export function sitemapUrls(products, discovery = {}) {
    const catalog = products.filter(isPublicProduct);
    const paths = ['/', '/products', '/guides', ...SHOPPING_GUIDES.map(guide => `/guides/${guide.slug}`), ...new Set(catalog.filter(product => categorySlug(product.category)).map(product => `/products/${categorySlug(product.category)}`)), ...catalog.map(productPath)];
    if (catalog.some(isSatin)) paths.push('/collections/satin-nightwear');
    paths.push('/about', '/contact', ...(discovery.policies || []).map(policy => policy.path));
    if (!catalog.length) paths.splice(paths.indexOf('/products'), 1);
    if (catalog.length) paths.push('/new-and-now');
    if (catalog.some(product => product.bestseller)) paths.push('/bestsellers');
    return [...new Set(paths)].map(absoluteStorefrontUrl);
}
