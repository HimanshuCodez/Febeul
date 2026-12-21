#!/usr/bin/env node
/**
 * FEBEUL TEST SCRIPT (Windows / Mac / Linux, Node 18+ chahiye)
 * ------------------------------------------------------------------
 * Ye script wahi calls karti hai jo aapki website karegi, taaki aap bina website badle
 * check kar lo ki sab judta hai ya nahi.
 *
 * Zaroori: Node 18 ya naya.  Check:   node -v
 *
 * COMMANDS (PowerShell ya CMD me, is file wale folder me):
 *
 *   1) Sirf order bhejna test karo (SHIP_TOKEN nahi chahiye):
 *        node test-febeul.js track <PARTNER_TOKEN> <ORDER_ID> <AMOUNT>
 *      Example:
 *        node test-febeul.js track 46051e75617f0362df TEST-1001 500
 *
 *   2) Shiprocket status test karo (SHIP_TOKEN chahiye, owner se lo):
 *        PowerShell :  $env:FEBEUL_SHIP_TOKEN="owner-ka-token"
 *        CMD        :  set FEBEUL_SHIP_TOKEN=owner-ka-token
 *        node test-febeul.js status <ORDER_ID> "<STATUS>"
 *      Example:
 *        node test-febeul.js status TEST-1001 DELIVERED
 *
 *   3) Poora flow ek baar me (order + 4 status + galat order), PASS / FAIL ke saath:
 *        node test-febeul.js all <PARTNER_TOKEN>
 *
 * PARTNER_TOKEN: owner se kaho ki ek partner link kholkar address bar se "febeul_ref=" ke baad
 * ka code copy karke de. Ek token par maximum 5 orders ban sakte hain, aur 60 din valid hai.
 * Test orders owner ke app me "Auto / Pending" dikhenge. Test ke baad owner unhe Cancel kar dega.
 */
const BASE = process.env.FEBEUL_API_BASE || 'https://xqbbnilrmticusvkzkkq.supabase.co';
const KEY = 'sb_publishable_vJoZeWzBRhCxiHDrtx3Rbw_L2DVJOcd';
const FUNC = process.env.FEBEUL_FUNC_URL || BASE + '/functions/v1/ship-status';
const SHIP_TOKEN = process.env.FEBEUL_SHIP_TOKEN || '';

async function call(url, headers, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch (e) { json = { raw: text }; }
  return { http: r.status, body: json };
}
const track = (tok, oref, amt) => call(BASE + '/rest/v1/rpc/track_order', { apikey: KEY }, { p_tok: tok, p_oref: String(oref), p_amt: Number(amt) });
const status = (oref, st) => call(FUNC, { 'x-api-key': SHIP_TOKEN }, { order_id: String(oref), current_status: st, awb: 'TESTAWB123' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, got) => { if (!ok) fails++; console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (ok ? '' : '   -> mila: ' + JSON.stringify(got))); };

(async () => {
  const [cmd, a, b, c] = process.argv.slice(2);
  if (cmd === 'track') {
    if (!a || !b || !c) return console.log('Use: node test-febeul.js track <PARTNER_TOKEN> <ORDER_ID> <AMOUNT>');
    console.log(JSON.stringify(await track(a, b, c)));
  } else if (cmd === 'status') {
    if (!SHIP_TOKEN) return console.log('Pehle FEBEUL_SHIP_TOKEN set karo (upar comment dekho).');
    if (!a || !b) return console.log('Use: node test-febeul.js status <ORDER_ID> "<STATUS>"');
    console.log(JSON.stringify(await status(a, b)));
  } else if (cmd === 'all') {
    if (!a) return console.log('Use: node test-febeul.js all <PARTNER_TOKEN>');
    if (!SHIP_TOKEN) return console.log('Pehle FEBEUL_SHIP_TOKEN set karo (upar comment dekho).');
    const id = 'TEST-' + Date.now();
    console.log('Test order ID:', id, '\n');
    let r = await track(a, id, 500);        check('1. order app ko bheja (ok:true)', r.body.ok === true, r);
    r = await track(a, id, 500);            check('2. wahi order dobara bhejo (duplicate safe, ok:true)', r.body.ok === true, r);
    await sleep(500);
    r = await status(id, 'PICKUP SCHEDULED'); check('3. status PICKUP SCHEDULED  -> updated', r.body.result === 'updated', r);
    r = await status(id, 'IN TRANSIT');       check('4. status IN TRANSIT        -> updated', r.body.result === 'updated', r);
    r = await status(id, 'DELIVERED');        check('5. status DELIVERED         -> updated', r.body.result === 'updated', r);
    r = await status(id, 'IN TRANSIT');       check('6. purana status baad me aaya -> ignored', r.body.result === 'ignored', r);
    r = await status('NO-SUCH-ORDER-' + Date.now(), 'DELIVERED'); check('7. app me na hone wala order -> not_found (ye theek hai)', r.body.result === 'not_found', r);
    console.log('\n' + (fails ? fails + ' check FAIL hue. Upar "mila:" dekho.' : 'Sab PASS.'));
    console.log('\nAb owner se kaho: app ke admin > Orders me ' + id + ' dikhna chahiye:');
    console.log('  Auto tag, status Delivered, "Courier: DELIVERED", AWB TESTAWB123.  Phir owner use Cancel kar de.');
  } else {
    console.log('Commands: track | status | all   (file ke upar comment me examples hain)');
  }
})().catch((e) => { console.error('Error:', e.message); process.exit(1); });
