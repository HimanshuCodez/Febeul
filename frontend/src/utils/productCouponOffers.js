import { couponMatchesProductItems } from '../../../shared/couponScope.js';
import { isCouponExpired } from '../../../shared/couponValidity.js';
import { getCouponDiscountLabel } from '../../../shared/homeGiftOffer.js';

export function productCouponOffers(coupons, sku, { signedIn = false, user = null, now = Date.now() } = {}) {
  if (!sku) return [];
  const luxe = signedIn && user?.isLuxeMember && new Date(user.luxeMembershipExpires).getTime() > Number(now);
  return coupons.flatMap(coupon => {
    const discount = getCouponDiscountLabel(coupon);
    if (!coupon.isActive || !coupon.code || !discount || isCouponExpired(coupon, now) ||
        !couponMatchesProductItems(coupon, [{ sku }]) ||
        (coupon.userType === 'luxe' && !luxe) ||
        (coupon.usageLimit && coupon.usageCount >= coupon.usageLimit)) return [];
    if (coupon.specificUsers?.length && (!signedIn || !coupon.specificUsers.some(value => value === user?.email || value === String(user?._id)))) return [];
    const uses = (coupon.usersWhoUsed || []).filter(value => String(value.userId) === String(user?._id)).length;
    if (signedIn && coupon.usageLimitPerUser && uses >= coupon.usageLimitPerUser) return [];
    const conditions = [];
    if (coupon.minOrderAmount > 0) conditions.push(`Min. ₹${Number(coupon.minOrderAmount).toLocaleString('en-IN')}`);
    if (coupon.minQuantity > 1) conditions.push(`Min. ${coupon.minQuantity} items`);
    if (coupon.offerType === 'cod') conditions.push('COD only');
    if (coupon.offerType === 'prepaid') conditions.push('Prepaid only');
    return [{ code: coupon.code, discount, conditions }];
  });
}
