import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, ShoppingBag } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useReducedMotion } from 'framer-motion';
import axios from 'axios';
import useAuthStore from '../store/authStore';
import ResponsiveImage from './ResponsiveImage';
import { getProductLink } from '../utils/productLinks';
import './CartSuggestions.css';

const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
function productOptions(product) {
  return (product.variations || []).flatMap((variation, variationIndex) => (variation.sizes || [])
    .map((size, sizeIndex) => ({ key: `${variationIndex}:${sizeIndex}`, variation, size }))
    .filter(({ size }) => size.size && Number.isFinite(Number(size.price)) && Number(size.price) > 0));
}
const canAdd = option => Boolean(option.variation.color) && Number(option.size.stock) > 0;
function productDetails(product, options, choice) {
  const available = options.filter(canAdd);
  const selected = choice || [...(available.length ? available : options)].sort((a, b) => Number(a.size.price) - Number(b.size.price))[0];
  const variation = selected?.variation || product.variations?.[0] || {};
  const price = selected ? Number(selected.size.price) : null;
  const mrp = Number(selected?.size.mrp);
  const base = getProductLink(product._id, variation);
  return {
    image: variation.images?.[0] || product.variations?.flatMap(item => item.images || [])[0],
    href: selected ? `${base}${base.includes('?') ? '&' : '?'}size=${encodeURIComponent(selected.size.size)}` : base,
    price, mrp: Number.isFinite(mrp) && mrp > price ? mrp : null,
    discount: price && mrp > price ? Math.floor((1 - price / mrp) * 100) : 0,
    inStock: available.length > 0,
    from: !choice && new Set((available.length ? available : options).map(option => Number(option.size.price))).size > 1,
  };
}

function SuggestionCard({ product, onAddToCart, disabled }) {
  const options = useMemo(() => productOptions(product), [product]);
  const available = options.filter(canAdd);
  const [selection, setSelection] = useState('');
  const [adding, setAdding] = useState(false);
  const addingRef = useRef(false);
  const optionId = useId();
  const choice = options.find(option => option.key === selection && canAdd(option)) || (available.length === 1 ? available[0] : undefined);
  const details = productDetails(product, options, choice);
  const submit = async event => {
    event.preventDefault();
    if (!choice || disabled || addingRef.current || !onAddToCart) return;
    addingRef.current = true;
    setAdding(true);
    try { await onAddToCart(product, choice); }
    finally { addingRef.current = false; setAdding(false); }
  };

  return <li className="cart-suggestions-item">
    <article className="cart-suggestion-card">
      <Link className="cart-suggestion-link" to={details.href} aria-label={`View ${product.name}`}>
        <div className="cart-suggestion-image">
          {details.image
            ? <ResponsiveImage src={details.image} alt={product.name} width={400} height={500} imageWidth={400} sizes="(max-width: 639px) 46vw, (max-width: 1023px) 30vw, (max-width: 1279px) 23vw, 210px" />
            : <div className="cart-suggestion-no-image"><ShoppingBag size={32} strokeWidth={1.25} aria-hidden="true" /><span>FEBEUL</span></div>}
          {details.discount > 0 && <span className="cart-suggestion-discount">{details.discount}% off</span>}
        </div>
        <div className="cart-suggestion-details">
          <p className="cart-suggestion-category">{product.category || 'FEBEUL collection'}</p>
          <h3>{product.name}</h3>
          <div className="cart-suggestion-price">
            {details.price !== null
              ? <><span>{details.from && <small>From </small>}{money.format(details.price)}</span>{details.mrp && <del>{money.format(details.mrp)}</del>}</>
              : <span>See product details</span>}
          </div>
          <p className={`cart-suggestion-availability${details.inStock ? '' : ' is-unavailable'}`}>{details.inStock ? 'Available now' : 'Currently unavailable'}</p>
        </div>
      </Link>
      <form className="cart-suggestion-actions" onSubmit={submit}>
        <label htmlFor={optionId}>Colour &amp; size</label>
        <select id={optionId} aria-label={`${product.name} colour and size`} required value={choice?.key || ''} disabled={disabled || adding || !available.length} onChange={event => setSelection(event.target.value)}>
          <option value="" disabled>{available.length ? 'Choose an option' : 'No sizes available'}</option>
          {options.map(option => <option key={option.key} value={option.key} disabled={!canAdd(option)}>{option.variation.color || 'Unspecified'} / {option.size.size}{canAdd(option) ? '' : ' (Sold out)'}</option>)}
        </select>
        <button type="submit" className="cart-suggestion-add" aria-label={`Add ${product.name} to cart`} aria-busy={adding} disabled={disabled || adding || !available.length}>
          {adding ? <Loader2 size={15} className="motion-safe:animate-spin" aria-hidden="true" /> : <ShoppingBag size={15} aria-hidden="true" />}
          {adding ? 'Adding…' : available.length ? 'Add to cart' : 'Out of stock'}
        </button>
      </form>
    </article>
  </li>;
}

export default function CartSuggestions({ onAddToCart, disabled = false }) {
  const [products, setProducts] = useState([]), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [previous, setPrevious] = useState(false), [next, setNext] = useState(false);
  const rail = useRef(null), request = useRef(null);
  const id = useId(), reduceMotion = useReducedMotion();
  const luxe = useAuthStore(state => Boolean(state.user?.isLuxeMember));
  const items = useMemo(() => products.filter(product => product?._id && product.name && product.isActive !== false && (!product.isLuxePrive || luxe)), [products, luxe]);
  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    setLoading(true); setError('');
    try {
      const { data } = await axios.get(`${import.meta.env.VITE_BACKEND_URL}/api/product/list`, { signal: controller.signal });
      if (!data.success || !Array.isArray(data.products)) throw new Error('Catalog unavailable');
      if (!controller.signal.aborted) setProducts(data.products);
    } catch (issue) { if (!controller.signal.aborted && !axios.isCancel(issue)) setError('We couldn’t load suggestions right now.'); }
    finally { if (!controller.signal.aborted) setLoading(false); }
  }, []);
  useEffect(() => { void load(); return () => request.current?.abort(); }, [load]);
  useEffect(() => {
    const node = rail.current;
    if (!node) return;
    const update = () => { setPrevious(node.scrollLeft > 2); setNext(node.scrollLeft + node.clientWidth < node.scrollWidth - 2); };
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    observer?.observe(node);
    node.addEventListener('scroll', update, { passive: true }); window.addEventListener('resize', update); update();
    return () => { observer?.disconnect(); node.removeEventListener('scroll', update); window.removeEventListener('resize', update); };
  }, [items.length, loading, error]);
  const scroll = direction => {
    const node = rail.current; if (!node) return;
    const width = node.firstElementChild?.getBoundingClientRect().width || node.clientWidth;
    const gap = Number.parseFloat(getComputedStyle(node).columnGap) || 16;
    const count = Math.max(1, Math.floor((node.clientWidth + gap) / (width + gap) + 0.01));
    node.scrollBy({ left: direction * count * (width + gap), behavior: reduceMotion ? 'auto' : 'smooth' });
  };
  const keyboard = event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest('select, input, textarea')) return;
    if (['ArrowLeft', 'ArrowRight'].includes(event.key)) { event.preventDefault(); scroll(event.key === 'ArrowRight' ? 1 : -1); }
    else if (event.target === rail.current && ['Home', 'End'].includes(event.key)) { event.preventDefault(); rail.current.scrollTo({ left: event.key === 'Home' ? 0 : rail.current.scrollWidth, behavior: reduceMotion ? 'auto' : 'smooth' }); }
  };
  return <section className="cart-suggestions" aria-labelledby={`${id}-title`} aria-roledescription="carousel">
    <div className="cart-suggestions-heading"><div><p className="cart-suggestions-eyebrow">A little more to love</p><h2 id={`${id}-title`}>You might also like</h2><p className="cart-suggestions-description">Discover more from the FEBEUL collection.</p></div><div className="cart-suggestions-controls">{!loading && !error && items.length > 0 && <span className="cart-suggestions-count">{items.length} {items.length === 1 ? 'style' : 'styles'}</span>}<button type="button" aria-label="Previous suggested products" aria-controls={`${id}-products`} disabled={!previous || loading || Boolean(error)} onClick={() => scroll(-1)}><ChevronLeft size={20} aria-hidden="true" /></button><button type="button" aria-label="Next suggested products" aria-controls={`${id}-products`} disabled={!next || loading || Boolean(error)} onClick={() => scroll(1)}><ChevronRight size={20} aria-hidden="true" /></button></div></div>
    <p className="sr-only" id={`${id}-help`}>Swipe to browse products, or use the previous and next buttons. With the carousel focused, use the arrow keys, Home or End.</p>
    {loading ? <div className="cart-suggestions-skeleton" role="status"><span className="sr-only">Loading product suggestions…</span>{Array.from({ length: 5 }, (_, index) => <div key={index} aria-hidden="true"><div /><span /><span /></div>)}</div>
      : error ? <div className="cart-suggestions-message" role="status"><p>{error}</p><button type="button" onClick={() => void load()}>Retry suggestions</button></div>
        : !items.length ? <div className="cart-suggestions-message"><p>New styles will appear here soon.</p><Link to="/products">Browse the collection</Link></div>
          : <ul ref={rail} id={`${id}-products`} className="cart-suggestions-rail" tabIndex={0} aria-label="Suggested products" aria-describedby={`${id}-help`} onKeyDown={keyboard}>{items.map(product => <SuggestionCard key={product._id} product={product} onAddToCart={onAddToCart} disabled={disabled} />)}</ul>}
  </section>;
}
