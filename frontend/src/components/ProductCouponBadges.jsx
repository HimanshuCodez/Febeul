import { Tag } from 'lucide-react';
import useAuthStore from '../store/authStore';
import useActiveProductCoupons from '../hooks/useActiveProductCoupons';
import { productCouponOffers } from '../utils/productCouponOffers';

export default function ProductCouponBadges({ sku, compact = false }) {
  const coupons = useActiveProductCoupons();
  const { user, token, isAuthenticated } = useAuthStore();
  const offers = productCouponOffers(coupons, sku, { user, signedIn: Boolean(token && isAuthenticated) });
  if (!offers.length) return null;
  return (
    <ul aria-label="Available coupons" className="m-0 w-full min-w-0 list-none space-y-1 p-0">
      {offers.map(offer => (
        <li key={offer.code} className={`max-w-full rounded border border-emerald-200 bg-emerald-50 text-emerald-800 ${compact ? 'px-1 py-1 text-center text-[9px] leading-tight' : 'px-2 py-1 text-left text-[10px] leading-relaxed'}`}>
          <p className={`flex min-w-0 items-start gap-1 font-bold ${compact ? 'justify-center' : ''}`}>
            {!compact && <Tag size={11} className="mt-0.5 shrink-0" aria-hidden="true" />}
            <span className="min-w-0 break-all">{offer.code}</span>
          </p>
          <p>{offer.discount}</p>
          {offer.conditions.length > 0 && <p className="mt-0.5 font-normal">{offer.conditions.join(' · ')}</p>}
        </li>
      ))}
    </ul>
  );
}
