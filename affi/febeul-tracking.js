/*!
 * Febeul partner tracking - plain JavaScript (koi library nahi chahiye)
 *
 * KAISE LAGAYEIN:
 *  1) Is file ko apni website ke public folder me rakho (jaise /febeul-tracking.js).
 *  2) Har page ke header me is file ka script tag lagao (src="/febeul-tracking.js").
 *  3) Jab order SACH ME ho jaye (prepaid: payment success, COD: order accept), tab ye chalao:
 *         febeulTrack(ORDER_ID, ORDER_AMOUNT, { name: 'Cotton Shirt', url: 'https://febeul.com/cotton-shirt' });
 *     3rd cheez (name / url) customer ne jo product kharida uska hai. Zaroori nahi, par bhejoge to sahi commission lagega.
 *     ORDER_ID  = wahi jo Shiprocket ko order_id me jata hai
 *     ORDER_AMOUNT = order ke products ka amount (shipping / COD charge ke bina)
 *  Add-to-cart par kabhi mat chalana.
 *
 *  Backend (server) se order bhejna ho to: checkout request me  febeul_ref: window.febeulToken()  bhejo
 *  aur server me server-examples.js dekho.
 */
(function (w, d) {
  var API = 'https://xqbbnilrmticusvkzkkq.supabase.co/rest/v1/rpc/track_order';
  var KEY = 'sb_publishable_vJoZeWzBRhCxiHDrtx3Rbw_L2DVJOcd';   // public key hai, isme koi secret nahi
  var K = 'febeul_ref', DAYS = 60, SENT = 'febeul_sent';

  // Token ko browser me aur cookie me yaad rakho (60 din)
  function store(t) {
    try { localStorage.setItem(K, JSON.stringify({ t: t, at: Date.now() })); } catch (e) {}
    try { d.cookie = K + '=' + encodeURIComponent(t) + '; max-age=' + (DAYS * 86400) + '; path=/; SameSite=Lax'; } catch (e) {}
  }
  // Yaad rakha hua token wapas padho (60 din se purana ho to null)
  function read() {
    var r = null;
    try { r = JSON.parse(localStorage.getItem(K) || 'null'); } catch (e) {}
    if (r && r.t && Date.now() - r.at <= DAYS * 864e5) return r.t;
    var m = d.cookie.match(new RegExp('(?:^|; )' + K + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : null;
  }

  // 1) Page khulte hi URL se token pakdo
  try {
    var q = new URLSearchParams(w.location.search).get(K);
    if (q) store(q);
  } catch (e) {}

  // Checkout request me bhejne ke liye token chahiye ho to: window.febeulToken()  (token ya null deta hai)
  w.febeulToken = read;

  // 2) Order hone par app ko batao. true = bhej diya, false = nahi bheja / fail
  //    item (optional) = { name: 'Product ka naam', url: 'Product page ka link' }  (customer ne jo kharida)
  w.febeulTrack = function (orderId, amount, item) {
    orderId = String(orderId == null ? '' : orderId).trim();
    amount = Number(amount);
    var tok = read();
    if (!tok || !orderId || !(amount > 0)) return Promise.resolve(false);   // token nahi ya data galat

    var sent = [];
    try { sent = JSON.parse(localStorage.getItem(SENT) || '[]'); } catch (e) {}
    if (sent.indexOf(orderId) > -1) return Promise.resolve(true);           // pehle hi bhej chuke

    return fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: KEY },
      body: JSON.stringify({ p_tok: tok, p_oref: orderId, p_amt: amount, p_pname: item && item.name ? String(item.name).slice(0, 200) : null, p_purl: item && item.url ? String(item.url).slice(0, 500) : null }),
      keepalive: true
    })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.ok) {
          sent.push(orderId);
          try { localStorage.setItem(SENT, JSON.stringify(sent.slice(-50))); } catch (e) {}
        }
        return !!(j && j.ok);
      })
      .catch(function () { return false; });   // fail ho to bhi checkout kabhi na rukey
  };
})(window, document);
