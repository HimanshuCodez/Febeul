import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { SHOPPING_GUIDES, guideFor } from '../../../shared/shoppingGuides.js';
import { inStock, isSatin, stockedSizes } from '../../../shared/storefrontSeo.js';
import { useSeoCatalog } from '../seo/useSeoCatalog';
import ProductCard from '../components/ProductCard';
import CatalogFacts from '../components/CatalogFacts';

function MeasurementConverter() {
  const [cm, setCm] = useState('');
  const value = Number(cm);
  return <div className="my-6 rounded-xl border border-pink-100 bg-pink-50/50 p-5">
    <label className="block text-sm font-medium text-gray-700">Measurement in centimetres<input type="number" min="0" inputMode="decimal" value={cm} onChange={event => setCm(event.target.value)} className="mt-2 block w-40 rounded-lg border border-gray-300 bg-white px-3 py-2" /></label>
    <p aria-live="polite" className="mt-3 text-sm text-gray-600">{cm !== '' && Number.isFinite(value) && value >= 0 ? `${value} cm = ${(value / 2.54).toFixed(1)} inches` : 'Enter a body measurement to convert it to inches.'}</p>
    <p className="mt-2 text-xs text-gray-500">This converts units. Use the verified fit information for the particular product to select a size.</p>
  </div>;
}

export default function ShoppingGuide() {
  const { slug } = useParams();
  const guide = guideFor(slug);
  const { products } = useSeoCatalog();
  const related = products.filter(product => inStock(product) && (slug !== 'nightwear-gifts' || isSatin(product))).slice(0, 6);
  if (!slug) return <main className="mx-auto max-w-5xl px-4 py-10 sm:px-8"><h1 className="text-3xl font-semibold">Nightwear shopping guides</h1><div className="mt-6 grid gap-5 sm:grid-cols-2">{SHOPPING_GUIDES.map(item => <article key={item.slug} className="rounded-xl border border-gray-200 p-6"><h2 className="text-xl font-semibold"><Link to={`/guides/${item.slug}`} className="text-pink-700 underline">{item.title}</Link></h2><p className="mt-3 text-sm leading-7 text-gray-600">{item.description}</p></article>)}</div></main>;
  if (!guide) return <main className="mx-auto max-w-5xl px-4 py-10"><h1>Guide not found</h1><Link to="/guides">Browse shopping guides</Link></main>;
  return <main className="mx-auto max-w-6xl px-4 py-10 sm:px-8">
    <nav aria-label="Breadcrumb" className="mb-5 text-sm text-gray-500"><Link to="/">Home</Link> / <Link to="/guides">Shopping guides</Link></nav>
    <h1 className="max-w-3xl text-3xl font-semibold text-gray-900 sm:text-4xl">{guide.title}</h1>
    <p className="mt-4 max-w-3xl text-base leading-8 text-gray-600">{guide.description}</p>
    <article className="max-w-3xl">{guide.sections.map(section => <section key={section.title} className="mt-8"><h2 className="text-xl font-semibold text-gray-900">{section.title}</h2>{section.paragraphs.map(paragraph => <p key={paragraph} className="mt-3 text-sm leading-8 text-gray-600">{paragraph}</p>)}</section>)}
      {slug === 'nightwear-size-guide' && <MeasurementConverter />}
      <p className="mt-7 text-sm leading-8"><Link to="/collections/satin-nightwear" className="text-pink-700 underline">Shop satin nightwear</Link> · <Link to="/products/babydoll" className="text-pink-700 underline">Shop babydoll nightwear</Link> · <Link to="/ReturnRefund" className="text-pink-700 underline">Return &amp; Refund policy</Link> · <Link to="/GiftWrap" className="text-pink-700 underline">Gift wrap options</Link> · <Link to="/support" className="text-pink-700 underline">Ask support</Link></p>
    </article>
    {related.length > 0 && <section className="mt-12" aria-label="Available styles"><h2 className="mb-6 text-2xl font-semibold">Explore available styles</h2><div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">{related.map(product => <article key={product._id} className="min-w-0"><ProductCard product={product} revealOnScroll={false} initialSku={stockedSizes(product)[0]?.sku} /><CatalogFacts product={product} /></article>)}</div></section>}
  </main>;
}
