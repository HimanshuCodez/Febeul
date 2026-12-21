# Febeul affiliate tracking

The storefront serves an adapted copy of the supplied package at
`/febeul-tracking.js`. The original supplied folder is unchanged. The RPC endpoint,
public key and payload names are the ones supplied with the package. No new API
secrets or dependencies are needed.

## Referral capture

Use the normal product link with `febeul_ref` appended, for example:

```text
https://www.febeul.com/product/PRODUCT_MONGODB_ID?sku=PRODUCT-SKU&febeul_ref=PARTNER_TOKEN
```

The product ID must be the real 24-character product ID. `sku` is optional. A color
selection is retained when there is no SKU. The referral and its original product
are stored for 60 days in local storage and cookies, with memory fallback when
storage is blocked. Client-side navigation also captures new referral links.
Ordinary browsing never replaces the original referred product. Another referral
link replaces the saved attribution, following the package's last-link rule.

A token on a generic homepage/category link is still saved, but the integration
does not guess which product it refers to. Such links need a product destination
to calculate the correct product amount in mixed carts. Merely visiting a different
product without a new referral link does not make that product eligible.

## Order confirmation

An isolated Axios bridge attaches `febeul_ref`, `febeul_product_id` and any selected
SKU/color only to the shop's existing COD, Stripe and Razorpay creation requests.
The backend stores a snapshot when it matches an actual order item. Ordinary
orders receive no extra tracking response data.

COD success and verified prepaid success return `affiliateTracking` containing
the saved token, order ID and amount. The browser then calls `febeulTrack` without
waiting for it. Prepaid creation, failed verification and cart activity do not
report conversions. Repeated payment verification returns the same snapshot.

The order reference is the MongoDB order `_id`, which the existing Shiprocket
Create Order request sends as `order_id`. It is not the eight-digit display number,
invoice number or Razorpay gateway order ID.

The amount follows the existing `productAmount` convention: saved unit price times
quantity for the referred product/variant, in rupees. Other products, shipping, COD
charges and gift wrap are excluded. This is the product subtotal before coupon
discounts; it does not change the prices, discounts or totals charged at checkout.
The browser's supplied price, amount and order reference are not used to calculate
the tracking response.

Only `{ p_tok, p_oref, p_amt }` is sent to the partner RPC. No name, email, phone,
address, auth token or payment proof is sent. Fetch uses no credentials or referrer,
has a five-second timeout and uses `keepalive`. Failed requests return false and can
be retried. Concurrent confirmations share one request; successful order references
are remembered using the original package's last-50-orders cache and session memory.

The existing analytics consent, payment verification, stock updates, shipping,
coupons, gift wrap, emails and notifications keep their existing logic.

## Validation

From `frontend/`:

```sh
node --test tests/affiliate-tracking.test.mjs
node node_modules/@playwright/test/cli.js test --config playwright.affiliate.config.mjs
```

From `backend/`:

```sh
node --test tests/affiliate-tracking.test.js
```

Tests use disposable databases and mocked gateway, courier, email and partner APIs;
they do not create live affiliate orders. The partner endpoint's CORS preflight can
be checked without submitting an order. Confirm receipt in the partner dashboard
with an actual valid partner link and a genuine successful purchase after deployment.

Deploy both backend and storefront for automatic reporting. An older backend will
not supply the confirmed metadata, and the browser safely skips reporting.

The package's optional delivered/return status forwarding is a separate integration
requiring `FEBEUL_SHIP_TOKEN`. Existing Shiprocket webhooks are unchanged.
