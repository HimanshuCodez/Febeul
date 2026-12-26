import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import ProductCard from '../components/ProductCard';
import CatalogFacts from '../components/CatalogFacts';
import { useSeoCatalog } from '../seo/useSeoCatalog';
import { isSatin, stockedSizes } from '../../../shared/storefrontSeo.js';

export default function SatinCollection() {
  const { products, ready, error } = useSeoCatalog();
  const [maximumPrice, setMaximumPrice] = useState('');
  const satin = useMemo(() => products.filter(isSatin), [products]);
  const budgetCount = satin.filter(product => stockedSizes(product).some(size => Number(size.price) <= 1500)).length;
  const filtered = maximumPrice === '' ? satin : satin.filter(product => stockedSizes(product).some(size => Number(size.price) <= Number(maximumPrice)));
  return <main className="mx-auto max-w-7xl px-4 py-8 sm:px-8">
    <nav aria-label="Breadcrumb" className="mb-5 text-sm text-gray-500"><Link to="/">Home</Link> / Satin nightwear</nav>
    <h1 className="text-3xl font-semibold text-gray-900">Satin nightwear</h1>
    <p className="mt-3 max-w-3xl text-sm leading-7 text-gray-600">Compare satin robes, slips and sets by their actual listing details. Satin is a weave or finish; check the fibre composition on each product. Prices and size availability vary by style.</p>
    <p className="mt-3 text-sm"><Link to="/guides/nightwear-size-guide" className="text-pink-700 underline">How to choose your nightwear size</Link> · <Link to="/guides/nightwear-gifts" className="text-pink-700 underline">Nightwear gift ideas</Link></p>
    <div className="my-7 flex flex-wrap items-end gap-4 rounded-xl border border-gray-200 bg-white p-4">
      <label className="text-sm font-medium text-gray-700">Maximum price (INR)<input type="number" min="0" inputMode="numeric" value={maximumPrice} onChange={event => setMaximumPrice(event.target.value)} placeholder="Any price" className="mt-2 block w-44 rounded-lg border border-gray-300 px-3 py-2" /></label>
      <button type="button" onClick={() => setMaximumPrice('')} className="rounded-lg border border-gray-300 px-4 py-2 text-sm">All prices</button>
      {budgetCount > 0 && <button type="button" onClick={() => setMaximumPrice('1500')} className="rounded-lg bg-pink-700 px-4 py-2 text-sm text-white">Satin nightwear under Rs 1,500</button>}
    </div>
    {budgetCount > 0 && <p className="mb-6 text-sm text-gray-600">{budgetCount} {budgetCount === 1 ? 'style has' : 'styles have'} an in-stock size priced at Rs 1,500 or less. Check the selected size before purchasing.</p>}
    {!ready && <p role="status">{error ? 'The collection could not be loaded. Please try again shortly.' : 'Loading the current collection...'}</p>}
    {ready && !filtered.length && <p className="py-10 text-gray-600">No satin styles are currently available within this selection. Try another price or <Link to="/products" className="text-pink-700 underline">browse all nightwear</Link>.</p>}
    <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{filtered.map(product => <article key={product._id} className="min-w-0"><ProductCard product={product} revealOnScroll={false} initialSku={stockedSizes(product).find(size => maximumPrice === '' || Number(size.price) <= Number(maximumPrice))?.sku} /><CatalogFacts product={product} /></article>)}</div>
  </main>;
}
