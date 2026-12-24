/*!
 * Febeul partner tracking, adapted from the supplied JavaScript package.
 * API compatibility: febeulToken() and febeulTrack(orderId, productAmount, { name, url }).
 * Any referred purchase is reported using confirmed, server-priced order metadata.
 */
(function (w, d) {
  'use strict';
  var API = 'https://xqbbnilrmticusvkzkkq.supabase.co/rest/v1/rpc/track_order';
  var KEY = 'sb_publishable_vJoZeWzBRhCxiHDrtx3Rbw_L2DVJOcd';
  var K = 'febeul_ref', CONTEXT = 'febeul_ref_context', SENT = 'febeul_sent';
  var AGE = 60 * 864e5, memory = null, pending = Object.create(null), sentMemory = [];
  function validToken(value) { return typeof value === 'string' && /^[A-Za-z0-9._~-]{1,512}$/.test(value); }
  function getLocal(key) { try { return JSON.parse(w.localStorage.getItem(key) || 'null'); } catch { return null; } }
  function cookie(key) {
    try {
      var match = d.cookie.match(new RegExp('(?:^|;\\s*)' + key + '=([^;]*)'));
      return match ? decodeURIComponent(match[1]) : null;
    } catch { return null; }
  }
  function setCookie(key, value, seconds) {
    try { d.cookie = key + '=' + encodeURIComponent(value) + '; max-age=' + seconds + '; path=/; SameSite=Lax' + (w.location.protocol === 'https:' ? '; Secure' : ''); } catch { /* Storage is optional. */ }
  }
  function alive(record) {
    return record && validToken(record.t) && Number.isFinite(record.at) && record.at <= Date.now() && Date.now() - record.at < AGE;
  }
  function read() {
    var local = getLocal(K), savedCookie = null;
    try { savedCookie = JSON.parse(cookie(CONTEXT) || 'null'); } catch { /* Invalid cookie. */ }
    var candidates = [local, savedCookie, memory].filter(alive).sort(function (a, b) { return b.at - a.at; });
    if (candidates.length) return candidates[0];
    if (local || savedCookie || memory) {
      memory = null;
      try { w.localStorage.removeItem(K); } catch { /* Storage is optional. */ }
      setCookie(K, '', 0); setCookie(CONTEXT, '', 0);
      return null;
    }
    // Compatibility with the original token-only cookie; its browser expiry applies.
    var legacy = cookie(K);
    return validToken(legacy) ? { t: legacy } : null;
  }
  function capture(href) {
    try {
      var url = new URL(href || w.location.href, w.location.href);
      if (url.origin !== w.location.origin) return;
      var token = url.searchParams.get(K);
      if (!validToken(token)) return;
      var match = url.pathname.match(/^\/product\/([a-f0-9]{24})\/?$/i);
      var record = { t: token, at: Date.now() };
      if (match) {
        record.productId = match[1].toLowerCase();
        var sku = url.searchParams.get('sku'), color = url.searchParams.get('color');
        if (sku && sku.length <= 128) record.sku = sku;
        else if (color && color.length <= 128) record.color = color;
      }
      memory = record;
      try { w.localStorage.setItem(K, JSON.stringify(record)); } catch { /* Fall back to cookie/memory. */ }
      setCookie(K, token, AGE / 1000);
      setCookie(CONTEXT, JSON.stringify(record), AGE / 1000);
    } catch { /* Referral capture must never interrupt the storefront. */ }
  }
  w.febeulCapture = capture;
  w.febeulToken = function () { var record = read(); return record ? record.t : null; };
  w.febeulAttribution = function () {
    var record = read();
    if (!record) return null;
    return { token: record.t, ...(record.productId ? { productId: record.productId } : {}), ...(record.sku ? { sku: record.sku } : {}), ...(record.color ? { color: record.color } : {}) };
  };
  w.febeulTrack = function (orderId, amount, confirmed) {
    orderId = String(orderId == null ? '' : orderId).trim();
    amount = Number(amount);
    // A confirmed response can retain the order's original token after another referral visit.
    var token = confirmed && validToken(confirmed.token) ? confirmed.token : w.febeulToken();
    if (!validToken(token) || !orderId || orderId.length > 200 || !Number.isFinite(amount) || !(amount > 0)) return Promise.resolve(false);
    var sent = getLocal(SENT);
    if (!Array.isArray(sent)) sent = [];
    if (sent.indexOf(orderId) >= 0 || sentMemory.indexOf(orderId) >= 0) return Promise.resolve(true);
    if (pending[orderId]) return pending[orderId];
    var controller = typeof w.AbortController === 'function' ? new w.AbortController() : null;
    var timer = controller ? w.setTimeout(function () { controller.abort(); }, 5000) : null;
    var task = Promise.resolve().then(function () {
      return w.fetch(API, {
        method: 'POST', headers: { 'Content-Type': 'application/json', apikey: KEY },
        body: JSON.stringify({ p_tok: token, p_oref: orderId, p_amt: amount,
          p_pname: confirmed && typeof confirmed.name === 'string' ? confirmed.name.trim().slice(0, 200) || null : null,
          p_purl: confirmed && typeof confirmed.url === 'string' ? confirmed.url.trim().slice(0, 500) || null : null }),
        keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer',
        ...(controller ? { signal: controller.signal } : {})
      });
    }).then(function (response) { return response.ok ? response.json() : null; }).then(function (result) {
      if (!result || result.ok !== true) return false;
      var latest = getLocal(SENT);
      if (!Array.isArray(latest)) latest = [];
      sentMemory = sentMemory.concat(orderId).slice(-50);
      try { w.localStorage.setItem(SENT, JSON.stringify(latest.concat(orderId).slice(-50))); } catch { /* Memory still deduplicates this session. */ }
      return true;
    }).catch(function () { return false; }).finally(function () {
      if (timer !== null) w.clearTimeout(timer);
      delete pending[orderId];
    });
    pending[orderId] = task;
    return task;
  };
  w.addEventListener('storage', function (event) { if (event.key === K || event.key === null) memory = null; });
  capture();
})(window, document);
