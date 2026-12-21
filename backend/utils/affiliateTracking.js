const validToken = token => typeof token === 'string' && /^[A-Za-z0-9._~-]{1,512}$/.test(token);
const productId = value => typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
const normalized = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
function matches(item, attribution) {
    const id = item.productId?._id || item.productId;
    if (String(id).toLowerCase() !== attribution.productId.toLowerCase()) return false;
    if (attribution.sku) return normalized(item.sku) === normalized(attribution.sku);
    return !attribution.color || normalized(item.color) === normalized(attribution.color);
}

export function captureAffiliateAttribution(body, items) {
    try {
        if (!validToken(body.febeul_ref) || !productId(body.febeul_product_id)) return undefined;
        if (body.febeul_sku != null && (typeof body.febeul_sku !== 'string' || body.febeul_sku.length > 128)) return undefined;
        if (body.febeul_color != null && (typeof body.febeul_color !== 'string' || body.febeul_color.length > 128)) return undefined;
        const attribution = { token: body.febeul_ref, productId: body.febeul_product_id.toLowerCase(),
            ...(body.febeul_sku ? { sku: body.febeul_sku } : {}), ...(body.febeul_color ? { color: body.febeul_color } : {}) };
        return items.some(item => matches(item, attribution)) ? attribution : undefined;
    } catch { return undefined; }
}

// Calculated from saved server-priced items, never the browser's amount or order reference.
export function affiliateTrackingFor(order) {
    try {
        const attribution = order?.affiliateAttribution;
        if (!validToken(attribution?.token) || !productId(attribution.productId) || order.isCancelled || ['Cancelled', 'Failed', 'Returned', 'Refunded'].includes(order.orderStatus)) return {};
        if (order.paymentMethod !== 'COD' && order.payment !== true) return {};
        const id = String(order._id);
        if (!productId(id)) return {};
        const amount = Math.round(order.items.filter(item => matches(item, attribution)).reduce((sum, item) => sum + Number(item.price) * Number(item.quantity), 0) * 100) / 100;
        if (!Number.isFinite(amount) || amount <= 0) return {};
        return { affiliateTracking: { orderId: id, token: attribution.token, amount } };
    } catch { return {}; }
}
