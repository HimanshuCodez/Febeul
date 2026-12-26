import { Link } from 'react-router-dom';

export default function ShoppingDiscovery() {
  return <section className="mx-auto max-w-7xl px-4 py-10 sm:px-8" aria-label="Explore FEBEUL nightwear">
    <h1 className="text-2xl font-semibold text-gray-900 sm:text-3xl">Nightwear &amp; lingerie by FEBEUL</h1>
    <p className="mt-3 max-w-3xl text-sm leading-7 text-gray-600">Explore satin styles, babydolls, nighties and lingerie. Compare each product's listed fabric composition, size options, current INR price and availability before choosing your next style.</p>
    <div className="mt-5 flex flex-wrap gap-x-6 gap-y-3 text-sm font-medium text-pink-700 underline underline-offset-4">
      <Link to="/collections/satin-nightwear">Shop satin nightwear</Link><Link to="/products/babydoll">Shop babydoll nightwear</Link>
      <Link to="/guides/nightwear-size-guide">Find your nightwear size</Link><Link to="/guides/nightwear-gifts">Nightwear gift ideas</Link>
    </div>
  </section>;
}
