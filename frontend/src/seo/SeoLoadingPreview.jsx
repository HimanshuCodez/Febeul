import { useLocation } from 'react-router-dom';
import { resolveSeoPage } from '../../../shared/storefrontSeo.js';
import { renderPageContent } from '../../seo/render.js';
import { useSeoCatalog } from './useSeoCatalog';

export default function SeoLoadingPreview({ fallback }) {
  const { products, ready } = useSeoCatalog();
  const location = useLocation();
  if (!ready) return fallback;
  const page = resolveSeoPage(location.pathname, location.search, products);
  if (!['home', 'product', 'collection', 'guide', 'guides'].includes(page.type)) return fallback;
  return <div dangerouslySetInnerHTML={{ __html: renderPageContent(page) }} />;
}
