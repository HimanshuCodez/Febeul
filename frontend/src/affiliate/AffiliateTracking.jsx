import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

export default function AffiliateTracking() {
  const location = useLocation();
  useEffect(() => {
    try { window.febeulCapture?.(window.location.href); } catch { /* Optional tracking. */ }
  }, [location.pathname, location.search]);
  return null;
}
