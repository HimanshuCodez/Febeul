import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { needsSeoCatalog, resolveSeoPage } from '../../../shared/storefrontSeo.js';
import { renderHead } from '../../seo/render.js';
import { useSeoCatalog } from './useSeoCatalog';
import { useDiscovery } from './useDiscovery';

export default function SeoManager() {
  const location = useLocation();
  const { products, ready } = useSeoCatalog();
  const discovery = useDiscovery(location.pathname);
  useEffect(() => {
    if (needsSeoCatalog(location.pathname) && !ready) return;
    const page = resolveSeoPage(location.pathname, location.search, products, discovery);
    if (page.redirect) return;
    // Also keep metadata correct after client-side navigation and browser Back.
    document.head.querySelectorAll('[data-seo]').forEach(element => element.remove());
    const template = document.createElement('template');
    template.innerHTML = renderHead(page);
    document.head.append(template.content);
  }, [location.pathname, location.search, products, ready, discovery]);
  return null;
}
