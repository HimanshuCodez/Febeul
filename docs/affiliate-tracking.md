# Febeul affiliate tracking

The storefront serves an adapted copy of the updated `affi/` package at
`/febeul-tracking.js`. The original supplied folder is unchanged. The RPC endpoint,
public key and payload names are the ones supplied with the package. No new API
secrets or dependencies are needed.

## Referral capture

Use the normal product link with `febeul_ref` appended, for example:

```text
https://www.febeul.com/product/PRODUCT_MONGODB_ID?sku=PRODUCT-SKU&febeul_ref=PARTNER_TOKEN
```

The product ID must be the real 24-character product ID for a product destination.
Homepage and category destinations also work. The referral is stored for 60 days
in local storage and cookies, with memory fallback when
storage is blocked. Client-side navigation also captures new referral links.
Ordinary browsing never replaces the saved referral. Another referral
link replaces the saved attribution, following the package's last-link rule.

The updated package attributes **any purchased product** to the saved referral.
The customer can follow a link to Product A and buy Product B, or buy a mixed cart.
The partner app determines commission from the actual purchased product metadata.
Legacy product/SKU/color context remains readable but does not filter conversions.

## Order confirmation

An isolated Axios bridge attaches `febeul_ref` only to the shop's existing COD,
Stripe and Razorpay creation requests. The backend stores the token at order creation,
including orders from generic referral links or purchases of a different product. Ordinary
orders receive no extra tracking response data.

COD success and verified prepaid success return `affiliateTracking` containing
the saved token, order ID, amount and actual first purchased product's name and URL.
The browser then calls `febeulTrack(orderId, amount, { token, name, url })` without
waiting for it. Prepaid creation, failed verification and cart activity do not
report conversions. Repeated payment verification returns the same snapshot.

The order reference is the MongoDB order `_id`, which the existing Shiprocket
Create Order request sends as `order_id`. It is not the eight-digit display number,
invoice number or Razorpay gateway order ID.

The amount follows the existing `productAmount` convention: saved unit price times
quantity for **all purchased products**, in rupees. Shipping, COD
charges and gift wrap are excluded. This is the product subtotal before coupon
discounts; it does not change the prices, discounts or totals charged at checkout.
The browser's supplied price, amount and order reference are not used to calculate
the tracking response.

Only `{ p_tok, p_oref, p_amt, p_pname, p_purl }` is sent to the partner RPC. The
product name comes from the saved order, and the product URL is built from the
saved product ID and `STOREFRONT_URL` (default `https://www.febeul.com`). Memberships
link to `/luxe`. Product names are limited to 200 characters and URLs to 500.
Customer names, email, phone, address, auth tokens and payment proofs are excluded.
Fetch uses no credentials or referrer,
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

Deploy the backend first, then the storefront. Both releases are required for
full-cart attribution and purchased-product metadata. No new environment variables
are required for these package updates.

The package's optional delivered/return status forwarding is a separate integration
requiring `FEBEUL_SHIP_TOKEN`. Existing Shiprocket webhooks are unchanged.
