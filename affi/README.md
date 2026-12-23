# FEBEUL PARTNER TRACKING - JAVASCRIPT PACKAGE

Ye package un developer ke liye hai jo **JavaScript** me kaam karte hain (plain HTML/JS, React, Next.js, Vue wagairah).
**Isme koi PHP nahi hai.** Aapke server me kuch badalna nahi padega.

## Is zip me kya hai

| File / folder | Kya hai |
|---|---|
| `README.md` | Ye guide |
| `febeul-tracking.js` | **Website me lagane wala code** (browser JavaScript) |
| `test.html` | Testing ka page. Browser me kholkar bina website badle check kar sakte ho |
| `optional-server-nodejs/` | **Optional.** Sirf tab kaam aayega jab server Node.js me ho (Delivered / Return status ke liye). Abhi ignore karo. |

---

## 1) Ye sab kyun? (Chhoti kahani)

Hamare **Partner App** me partners apna link bhejte hain. Customer us link se aakar order kare, to partner ko commission milta hai, **par sirf tab jab order sach me ho, Delivered ho, aur return na ho.**
App ko abhi sirf click pata chalta hai. Aapki website se ye batana hai ki **kaun sa order kis partner ke link se aaya.**

**Flow (ek example se):**
1. Partner ka link khulta hai. App customer ko aapki website par bhejta hai: `https://febeul.com/shirt?febeul_ref=46051e75617f0362df`
2. `febeul-tracking.js` us token ko browser me **60 din** ke liye yaad rakhti hai.
3. Customer order karta hai (**wahi product ya koi bhi doosra product**). Aapka code ek line chalata hai: `febeulTrack('ORDER_NUMBER', AMOUNT, { name, url })`.
4. App me wo order **Rahul ke link ka, "Auto / Pending"** dikhta hai, commission nikla hua.

---

## 2) KAAM 1 - File lagao (2 minute)

1. `febeul-tracking.js` ko apne **public folder** me rakho (jaise `/febeul-tracking.js`).
2. **Har page** ke header me ye line lagao:

```html
<script src="/febeul-tracking.js"></script>
```

- **React (Vite / CRA):** file `public/` me rakho, `public/index.html` ke `<head>` me ye line.
- **Next.js:** `layout.js` me `import Script from 'next/script'` karke `<Script src="/febeul-tracking.js" strategy="afterInteractive" />`.

File ye karti hai: URL me `?febeul_ref=...` ho to use browser me aur cookie me **60 din** save karti hai. Do functions deti hai:
- `window.febeulToken()` : saved token deta hai (ya `null`).
- `window.febeulTrack(orderId, amount)` : order app ko bhejta hai (`true` = bhej diya, `false` = nahi bheja).

## 3) KAAM 2 - Order hone par ek line chalao (5 minute)

Jab order **sach me ho jaye**, tab:

```js
window.febeulTrack('ORDER_NUMBER', ORDER_AMOUNT, { name: 'Cotton Shirt', url: 'https://febeul.com/cotton-shirt' });
```

Teesri cheez `{ name, url }` customer ne **jo product kharida** uski hai. Ye **zaroori nahi** hai, par bhejoge to app sahi product pehchankar sahi commission lagayega. Nahi bhejoge to app maan legi ki wahi product kharida jiska link tha.

Example (aapki order API ka jawab aane ke baad):

```js
const res = await fetch('/api/orders', { method: 'POST', body: JSON.stringify(cart) });
const order = await res.json();
if (order.success) {
  window.febeulTrack(order.orderNumber, order.productAmount,
    { name: order.items[0].name, url: order.items[0].url });   // <-- sirf ye ek line nayi
}
```

React / Next.js (thank-you page par, ek baar):

```jsx
useEffect(() => { window.febeulTrack?.(order.orderNumber, order.productAmount, { name: order.items[0].name, url: order.items[0].url }); }, []);
```

### Rules
| Rule | Matlab |
|---|---|
| **Kab** | Prepaid: payment success ke baad. COD: order accept hone ke baad. |
| **Kab NAHI** | Add-to-cart par, payment fail par, kabhi nahi. |
| **ORDER_NUMBER** | Wahi jo Shiprocket ko `order_id` me jata hai (dono jagah same hona chahiye). |
| **ORDER_AMOUNT** | Order ke products ka amount, shipping / COD charge ke bina. |
| **Koi bhi product** | **Customer link wala product kharide ya doosra, order HAMESHA bhejna.** Product ke hisaab se filter mat karna. App khud sambhalti hai. |
| **Kai products ek order me** | `name` me mukhya product ka naam / `url` me uska link bhejo, aur `ORDER_AMOUNT` me poora total. |
| **Link se nahi aaya** | Function kuch nahi bhejta, `false` deta hai. Aapko kuch check nahi karna. |
| **Dobara chale** | Koi dikkat nahi, ek hi order do baar nahi banta. |
| **Fail ho to** | Checkout par koi asar nahi padta (promise `false` deta hai, error nahi phenkta). |
| **Personal data** | Customer ka naam, phone, address kabhi nahi bhejna. Ye function bhejta bhi nahi. |

---

## 4) TESTING (Windows PC par, browser me)

### Taiyari
Owner se ek **PARTNER_TOKEN** lo (owner ek partner link kholkar address bar me `febeul_ref=` ke baad ka code dega). Ek token par **maximum 5 orders** ban sakte hain aur ye 60 din valid hai. Zyada test karne ho to owner se naya token lo.

### Test 1 - Token yaad ho raha hai (Kaam 1)
1. Is folder me **PowerShell** kholo (File Explorer ke address bar me `powershell` likhkar Enter) aur chalao: `npx serve .`
2. Browser me kholo: `http://localhost:3000/test.html?febeul_ref=abcdefghij1234567890`
3. **"1) Token dikhao"** dabao. **Expected:** `Token: abcdefghij1234567890`.
4. Ab `http://localhost:3000/test.html` (bina `?febeul_ref=`) kholo aur dobara dabao. **Expected:** wahi token dikhe (yaad hai).

### Test 2 - Order app tak pahunch raha hai
1. `http://localhost:3000/test.html?febeul_ref=ASLI_PARTNER_TOKEN` kholo.
2. **"2) Test order bhejo"** dabao (order number `TEST-1001`, amount `500`).
3. **Expected:** `febeulTrack -> true (app tak pahunch gaya)`.
   - `false` aaye to: token galat / purana / 5 order ho chuke / amount 0.
4. **Owner ko batao.** Owner ke app ke **Orders** me `TEST-1001` **"Auto / Pending"** dikhna chahiye. Owner use **Cancel** kar dega.

### Test 3 - Galat cheezein nahi jaani chahiye (negative tests)
1. Bina `?febeul_ref=` wale naye browser tab (incognito) me `test.html` kholo, order bhejo. **Expected:** `false`, app me kuch nahi.
2. Order number khali chhodkar bhejo. **Expected:** `false`.
3. Amount `0` karke bhejo. **Expected:** `false`.

### Test 4 - Apni asli website par
1. Owner se ek partner link lo, kholo. 10 second baad website khulegi, URL me `febeul_ref=` dikhna chahiye.
2. Ek chhota **test order** do (COD sabse aasan). App me **Auto / Pending** dikhna chahiye.
3. **Negative:** bina link ka order do. App me **nahi** dikhna chahiye.
4. **Negative:** link kholkar sirf cart me daalo, order mat do. App me kuch nahi aana chahiye.

---

## 5) Kuch na chale to

| Dikkat | Wajah | Kya karein |
|---|---|---|
| `Token: null` | Script nahi laga, ya URL me `febeul_ref` nahi | `<script src>` ka path check karo. URL me `?febeul_ref=` hai? |
| Console me `febeulTrack is not defined` | `febeul-tracking.js` load nahi hua | F12 > Network me file `200` hai? Path sahi hai? |
| `false` (token ke baad bhi) | Token purana (60 din+), 5 order ho chuke, amount 0 | Owner se naya token lo |
| Asli order app me nahi aaya | `febeulTrack` chala hi nahi, ya order number khali | `if (order.success)` ke andar call hua? Console me error dekho |
| App me aaya par galat partner | Customer ne beech me kisi aur partner ka link khola | Normal hai, aakhri link wale partner ko credit milta hai |

---

## 6) Delivered / Return status (abhi ke liye owner khud karega)

Order link se judne ka kaam upar wale 2 kaamon se ho jata hai. **Delivered / Return ka status** Shiprocket ke webhook se aata hai, jo aapke server (`febeul.onrender.com`) par pehle se aata hai. Use app tak pahunchana server ka kaam hai (browser JavaScript se nahi ho sakta).

- **Abhi:** owner Delivered / Return app me khud badal dega. Aapko kuch nahi karna.
- **Baad me (optional):** agar server **Node.js** me hai, to `optional-server-nodejs/` folder me ready code hai (`server-examples.js` me PART 2, aur `test-febeul.js` Windows test ke liye). Server kisi aur language me ho to owner se kaho, uska code alag se mil jayega.

---

## 7) Kaam poora hone ka checklist

- [ ] `febeul-tracking.js` har page par laga hai (Test 1 pass)
- [ ] Order sach me hone par `febeulTrack(orderNumber, amount)` chalta hai, **wahi order number jo Shiprocket ko jata hai**
- [ ] Test 2 pass (`true`) aur owner ne app me `TEST-1001` dekha
- [ ] Add-to-cart / payment fail par kuch nahi jata
- [ ] Bina link wala order app me nahi dikha (Test 3 aur 4)

Sab tick ho jaye to owner ko batao.
