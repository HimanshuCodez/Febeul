import { createHash } from 'node:crypto';
import { absoluteStorefrontUrl, isPublicProduct, productPath, textContent } from '../../shared/storefrontSeo.js';
import { escapeHtml } from './render.js';

export function merchantItems(catalog) {
  return catalog.filter(product => isPublicProduct(product) && product.merchantFeedStatus === 'approved').flatMap(product => (product.variations || []).flatMap(variation => {
    const images = (variation.images || []).filter(image => /^https:\/\//i.test(image));
    if (!variation.sku || !variation.color || !images.length || !textContent(product.description)) return [];
    return (variation.sizes || []).filter(size => size.size && Number.isFinite(Number(size.price)) && Number(size.price) > 0 && Number.isFinite(Number(size.stock))).map(size => {
      const query = new URLSearchParams({ sku: variation.sku, color: variation.color, size: size.size });
      return {
        id: `${product._id}-${createHash('sha256').update(JSON.stringify([variation.sku, variation.color, size.size])).digest('hex').slice(0, 20)}`,
        item_group_id: String(product._id), title: `${product.name} — ${variation.color} / ${size.size}`.slice(0, 150),
        description: textContent(product.description).slice(0, 5000), link: `${absoluteStorefrontUrl(productPath(product))}?${query}`,
        image_link: images[0], additional_image_link: images.slice(1, 10), price: `${Number(size.price).toFixed(2)} INR`, availability: Number(size.stock) > 0 ? 'in_stock' : 'out_of_stock',
        brand: 'FEBEUL', condition: 'new', gender: 'female', age_group: 'adult', color: variation.color, size: String(size.size),
        ...(product.materialComposition || product.fabric ? { material: product.materialComposition || product.fabric } : {}),
      };
    });
  }));
}
export function renderMerchantFeed(items) {
  const element = (name, value) => `<g:${name}>${escapeHtml(value)}</g:${name}>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>FEBEUL reviewed apparel catalog</title><link>https://www.febeul.com/</link><description>Current published products approved for merchant feed inclusion by the store owner.</description>${items.map(item => `<item>${Object.entries(item).flatMap(([name, value]) => Array.isArray(value) ? value.map(image => element(name, image)) : [element(name, value)]).join('')}</item>`).join('')}</channel></rss>`;
}
