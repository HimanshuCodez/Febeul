import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import axios from 'axios';
import { needsSeoCatalog, publicCatalog } from '../../../shared/storefrontSeo.js';
import { SeoCatalogContext } from './useSeoCatalog';

function initialCatalog() {
  try {
    const value = JSON.parse(document.getElementById('seo-catalog')?.textContent || 'null');
    return Array.isArray(value) ? { products: publicCatalog(value), ready: true, error: false } : { products: [], ready: false, error: false };
  } catch { return { products: [], ready: false, error: false }; }
}

// This independent, public-only catalog never reads account or checkout data.
export function SeoCatalogProvider({ children }) {
  const [catalog, setCatalog] = useState(initialCatalog);
  const location = useLocation();
  const refresh = useCallback(signal => axios.get(`${import.meta.env.VITE_BACKEND_URL}/api/product/list`, { signal, timeout: 15000 })
    .then(({ data }) => {
      if (!data.success || !Array.isArray(data.products)) throw new Error('Catalog unavailable');
      setCatalog({ products: publicCatalog(data.products), ready: true, error: false });
    }).catch(error => { if (!axios.isCancel(error)) setCatalog(previous => ({ ...previous, error: true })); }), []);
  useEffect(() => {
    if (catalog.ready || !needsSeoCatalog(location.pathname)) return;
    const controller = new AbortController(); void refresh(controller.signal);
    return () => controller.abort();
  }, [catalog.ready, location.pathname, refresh]);
  useEffect(() => {
    const controller = new AbortController();
    const onFocus = () => { if (needsSeoCatalog(location.pathname)) void refresh(controller.signal); };
    window.addEventListener('focus', onFocus);
    return () => { controller.abort(); window.removeEventListener('focus', onFocus); };
  }, [location.pathname, refresh]);
  return <SeoCatalogContext.Provider value={catalog}>{children}</SeoCatalogContext.Provider>;
}
