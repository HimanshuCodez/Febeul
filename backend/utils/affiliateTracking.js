const validToken = token => typeof token === 'string' && /^[A-Za-z0-9._~-]{1,512}$/.test(token);
const productId = value => typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
export function captureAffiliateAttribution(body) {
    try {
        // The updated partner package attributes any purchase to the saved referral.
        // Product eligibility and commission are resolved by the partner app.
        return validToken(body?.febeul_ref) ? { token: body.febeul_ref } : undefined;
    } catch { return undefined; }
}

function purchasedItemDetails(item) {
    const id = String(item.productId?._id || item.productId);
    if (!productId(id)) return undefined;
    let origin = 'https://www.febeul.com';
    try {
        const configured = new URL(process.env.STOREFRONT_URL);
        if (['https:', 'http:'].includes(configured.protocol)) origin = configured.origin;
    } catch { /* Use the canonical storefront when no valid URL is configured. */ }
    const path = item.sku === 'LUXE-MEMBERSHIP' ? '/luxe' : `/product/${id}`;
    return { name: typeof item.name === 'string' ? item.name.trim().slice(0, 200) : null, url: new URL(path, origin).href };
}

// Calculated from saved server-priced items, never the browser's amount or order reference.
export function affiliateTrackingFor(order) {
    try {
        const attribution = order?.affiliateAttribution;
        if (!validToken(attribution?.token) || order.isCancelled || ['Cancelled', 'Failed', 'Returned', 'Refunded'].includes(order.orderStatus)) return {};
        if (order.paymentMethod !== 'COD' && order.payment !== true) return {};
        const id = String(order._id);
        if (!productId(id) || !Array.isArray(order.items) || !order.items.length) return {};
        const amount = Math.round(order.items.reduce((sum, item) => sum + Number(item.price) * Number(item.quantity), 0) * 100) / 100;
        if (!Number.isFinite(amount) || amount <= 0) return {};
        // For mixed carts the package requests the full products subtotal and the
        // first purchased product, rather than the product from the referral URL.
        const item = purchasedItemDetails(order.items[0]);
        return { affiliateTracking: { orderId: id, token: attribution.token, amount, ...(item ? { item } : {}) } };
    } catch { return {}; }
}
