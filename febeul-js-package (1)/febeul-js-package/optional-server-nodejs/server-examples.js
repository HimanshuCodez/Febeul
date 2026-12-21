/**
 * FEBEUL - SERVER (Node.js / Express) EXAMPLES
 * ------------------------------------------------------------------
 * Ye file "copy karke chalane" ke liye nahi hai. Isme dikhaya gaya hai ki apne
 * EXISTING code me kahan kya lines jodni hain. Node 18 ya naya chahiye (fetch built-in hota hai).
 *
 * Render > Environment me ye variable banao:
 *     FEBEUL_SHIP_TOKEN = <owner se mila token>
 */

const FEBEUL_RPC_URL  = 'https://xqbbnilrmticusvkzkkq.supabase.co/rest/v1/rpc/track_order';
const FEBEUL_FUNC_URL = 'https://xqbbnilrmticusvkzkkq.supabase.co/functions/v1/ship-status';
const FEBEUL_KEY      = 'sb_publishable_vJoZeWzBRhCxiHDrtx3Rbw_L2DVJOcd';   // public key hai, isme koi secret nahi

/* ==================================================================
 * PART 1 - Order sach me ho gaya, ab app ko batao
 * ==================================================================
 * KAB: wahi jagah jahan aap order ko Shiprocket me push karte ho (order pakka ho chuka hota hai).
 *      Prepaid = payment success ke baad. COD = order accept hone ke baad.
 * NAHI: add-to-cart par, payment fail par, kabhi nahi.
 *
 * Token kahan se aayega: checkout ke time frontend se bheja gaya  febeul_ref  (Part 0 neeche dekho)
 * aur order ke record me save hua hoga.
 */
async function febeulTrackOrder({ token, orderId, amount }) {
  try {
    if (!token || !orderId || !(Number(amount) > 0)) return false;        // token nahi = ye link ka order nahi
    const r = await fetch(FEBEUL_RPC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: FEBEUL_KEY },
      body: JSON.stringify({ p_tok: String(token), p_oref: String(orderId), p_amt: Number(amount) }),
      signal: AbortSignal.timeout(5000),
    });
    const j = await r.json();
    return !!(j && j.ok);
  } catch (e) {
    console.error('febeul track failed:', e.message);                       // fail ho to bhi checkout na rukey
    return false;
  }
}

/* ---- PART 0 (frontend + order route) ----
 * Frontend se checkout request me token bhejo:
 *     body: JSON.stringify({ ...cart, febeul_ref: window.febeulToken ? window.febeulToken() : null })
 *
 * Backend me order save karte waqt use bhi save karo (apne order model/table me ek field jodo):
 *     order.febeulRef = req.body.febeul_ref || null;
 */
// Example (apne code me jaisa hai waisa adjust karo):
//
// app.post('/api/orders', async (req, res) => {
//   const order = await createOrder({ ...req.body, febeulRef: req.body.febeul_ref || null }); // aapka purana function
//   ...
//   res.json({ success: true, order });
// });

// Example: jahan Shiprocket me order push hota hai, wahin ye jodo:
//
// async function pushToShiprocket(order) {
//   const resp = await shiprocketCreateOrder({ order_id: order.orderNumber, /* ... */ });   // aapka purana code
//   // NAYA (await mat karo):
//   febeulTrackOrder({
//     token:   order.febeulRef,
//     orderId: order.orderNumber,          // SAME jo Shiprocket ko order_id me gaya
//     amount:  order.productAmount,        // product ka amount, shipping / COD charge ke bina
//   });
//   return resp;
// }

/* ==================================================================
 * PART 2 - Shiprocket ka status app ko forward karo
 * ==================================================================
 * Shiprocket webhook aapke route par pehle se aata hai (jaise /api/tracking/...).
 * Shiprocket me URL BADALNA NAHI hai. Apne usi route me neeche ka function chalao.
 */
function febeulForwardStatus(b) {
  try {
    if (!process.env.FEBEUL_SHIP_TOKEN || !b) return;
    fetch(FEBEUL_FUNC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.FEBEUL_SHIP_TOKEN },
      body: JSON.stringify({                       // sirf ye 7 fields, customer ki koi detail nahi
        order_id: b.order_id,
        channel_order_id: b.channel_order_id,
        sr_order_id: b.sr_order_id,
        awb: b.awb,
        current_status: b.current_status,
        shipment_status: b.shipment_status,
        is_return: b.is_return,
      }),
      signal: AbortSignal.timeout(5000),
    }).catch((e) => console.error('febeul forward failed:', e.message));
  } catch (e) {
    console.error('febeul forward error:', e.message);
  }
}

// Example: apne existing webhook route me
//
// app.post('/api/tracking/...', async (req, res) => {
//   // ... aapka purana code jaisa tha waisa hi ...
//   febeulForwardStatus(req.body);        // NAYA - sirf ye ek line, await nahi
//   res.sendStatus(200);
// });

module.exports = { febeulTrackOrder, febeulForwardStatus };
