export const MAX_GIFT_MESSAGE_LENGTH = 200;

export function normalizeGiftMessage(value = '') {
  if (typeof value !== 'string' || value.length > MAX_GIFT_MESSAGE_LENGTH) throw new Error(`Gift message must be text, up to ${MAX_GIFT_MESSAGE_LENGTH} characters.`);
  return value.replace(/\r\n?/g, '\n').trim();
}

// Use the order's recorded charge and membership benefit, never today's account status.
// Mongoose can return an empty giftWrap object with price: 0 on orders without a wrap.
export function getOrderGiftWrap(order) {
  const wrap = order?.giftWrap;
  if (!wrap || !(wrap.name || wrap.image || wrap._id)) return null;
  const price = Number(wrap.price) || 0;
  const isComplimentary = price === 0 && Boolean(wrap.isComplimentary || order.isLuxeMemberAtTimeOfOrder);
  return {
    name: wrap.name || 'Gift wrap', image: wrap.image || '', message: wrap.message || '', price, isComplimentary,
    priceLabel: price > 0 ? `₹${price.toFixed(2)}` : isComplimentary ? 'Free for Luxe member' : 'Free',
  };
}
