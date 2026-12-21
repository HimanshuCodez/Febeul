# OPTIONAL - Sirf tab jab server Node.js me ho

Ye folder **abhi zaroori nahi hai.** Main README me Kaam 1 aur Kaam 2 browser JavaScript se hi ho jate hain.

Ye tab kaam aayega jab Delivered / Return ka status bhi app me apne aap lana ho, aur aapka server (`febeul.onrender.com`) Node.js me ho:

- `server-examples.js` : **PART 2** me `febeulForwardStatus()` hai. Apne Shiprocket webhook route me ek line jodni hai: `febeulForwardStatus(req.body);` (await nahi). Render > Environment me `FEBEUL_SHIP_TOKEN` banana hai (owner se milega, secret hai).
  PART 1 (server se order bhejna) browser wale tarike ka badla hua rasta hai, ise tab hi lena jab browser wala kaam na kar sake.
- `test-febeul.js` : Windows PowerShell me chalane ke liye (Node 18+). Examples file ke upar comment me likhe hain.

**Shiprocket me webhook URL BADALNA NAHI hai** (Shiprocket me sirf ek hi URL lagta hai, aur aapka pehle se laga hai).
