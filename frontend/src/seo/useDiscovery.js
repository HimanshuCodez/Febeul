import { useEffect, useState } from 'react';
import { publicDiscovery } from '../../../shared/storefrontDiscovery.js';

let cached, pending;
function initial() {
  if (cached) return cached;
  try { cached = publicDiscovery(JSON.parse(document.getElementById('seo-discovery')?.textContent || '{}')); } catch { cached = { sameAs: [], policies: [] }; }
  return cached;
}
export function useDiscovery(path) {
  const [discovery, setDiscovery] = useState(initial);
  const known = discovery.policies.some(policy => policy.path === path);
  useEffect(() => {
    if (known || !path || (!/^\/policy\//.test(path) && !['/DataPrivacy', '/Faq', '/GiftWrapPolicy', '/GrievanceRedressals', '/LuxePolicy', '/PaymentPolicy', '/ReturnRefund', '/ReviewRating', '/TermsConditions'].includes(path))) return;
    let active = true;
    pending ||= fetch(`${import.meta.env.VITE_BACKEND_URL}/api/cms/storefront_discovery`).then(response => response.ok ? response.json() : Promise.reject(new Error('Discovery unavailable'))).then(data => { if (!data.success) throw new Error('Discovery unavailable'); cached = publicDiscovery(data.content); return cached; }).finally(() => { pending = null; });
    void pending.then(result => { if (active) setDiscovery(result); }).catch(() => {});
    return () => { active = false; };
  }, [path, known]);
  return discovery;
}
