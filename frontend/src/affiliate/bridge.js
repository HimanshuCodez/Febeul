const creations = new Set(['/api/order/place', '/api/order/stripe', '/api/order/razorpay']);
const confirmations = new Set(['/api/order/place', '/api/order/verifyStripe', '/api/order/verifyRazorpay']);

export function installAffiliateTracking(axios, browser, backendUrl) {
  function pathFor(config) {
    const base = new URL(backendUrl, browser.location.origin);
    const url = new URL(config.url, config.baseURL || browser.location.origin);
    return url.origin === base.origin ? url.pathname : null;
  }
  const requestId = axios.interceptors.request.use(config => {
    try {
      if (String(config.method).toLowerCase() !== 'post' || !creations.has(pathFor(config))) return config;
      const attribution = browser.febeulAttribution?.();
      if (!attribution) return config;
      const stringBody = typeof config.data === 'string';
      const body = stringBody ? JSON.parse(config.data) : config.data;
      if (!body || Object.getPrototypeOf(body) !== Object.prototype) return config;
      const data = { ...body, febeul_ref: attribution.token, febeul_product_id: attribution.productId,
        ...(attribution.sku ? { febeul_sku: attribution.sku } : {}),
        ...(attribution.color ? { febeul_color: attribution.color } : {}) };
      config.data = stringBody ? JSON.stringify(data) : data;
    } catch { /* Tracking cannot reject or change the outcome of a shopping request. */ }
    return config;
  }, undefined, { synchronous: true });
  const responseId = axios.interceptors.response.use(response => {
    try {
      if (!confirmations.has(pathFor(response.config)) || response.data?.success !== true) return response;
      const report = response.data.affiliateTracking;
      if (!report || typeof report.orderId !== 'string' || !/^[a-f0-9]{24}$/i.test(report.orderId) || typeof report.token !== 'string' || !Number.isFinite(report.amount) || report.amount <= 0) return response;
      // Do not await: slow/offline partner tracking cannot delay success or navigation.
      Promise.resolve(browser.febeulTrack?.(report.orderId, report.amount, { token: report.token })).catch(() => {});
    } catch { /* Preserve the exact original checkout response. */ }
    return response;
  });
  return () => { axios.interceptors.request.eject(requestId); axios.interceptors.response.eject(responseId); };
}
