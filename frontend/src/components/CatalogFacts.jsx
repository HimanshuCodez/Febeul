import { productSizes, stockedSizes } from '../../../shared/storefrontSeo.js';

export default function CatalogFacts({ product }) {
  const available = stockedSizes(product);
  return <div className="mt-3 space-y-1.5 text-xs leading-6 text-gray-600">
    <p>{available.length ? `Available from Rs ${Math.min(...available.map(size => Number(size.price))).toLocaleString('en-IN')}` : 'Currently out of stock'}</p>
    <p><strong>Fabric:</strong> {product.fabric || 'See product details'}</p>
    {product.materialComposition && <p><strong>Composition as listed:</strong> {product.materialComposition}</p>}
    <p><strong>Sizes:</strong> {[...new Set(productSizes(product).map(size => size.size))].join(', ') || 'See product details'}</p>
    {product.includedComponents && <p><strong>Includes:</strong> {product.includedComponents}</p>}
  </div>;
}
