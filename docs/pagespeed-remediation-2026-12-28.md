# Storefront PageSpeed remediation — 28 December 2026

The supplied mobile PageSpeed report scored 48 performance, 82 accessibility,
73 best practices and 100 SEO. A fresh public Lighthouse check reproduced the
problem at 42 / 82 / 73 / 100. No live content, orders, payments or affiliate
conversions were changed during the audit.

## Controlled comparison

Both comparison runs use Lighthouse 13.9.1 mobile defaults, the production Vite
build, the same saved public homepage API responses and actual ImageKit assets.
The local preview compresses HTML/JS/CSS. These are lab measurements, not a new
production PageSpeed score or real-user field data; network/CPU results can vary.

| Measure | Before | Latest captured audit |
| --- | ---: | ---: |
| Performance | 43 | 80 |
| Accessibility | 82 | 100 |
| Best practices | 73 | 100 |
| SEO | 100 | 100 |
| First contentful paint | 1.8 s | 1.0 s |
| Largest contentful paint | 10.0 s | 4.4 s |
| Total blocking time | 1,860 ms | 200 ms |
| Layout shift | 0.026 | 0.081 |
| Initial transferred payload | 10,985 KiB | 652 KiB |

LCP still has room to improve. Do not present the lab score as a guarantee of
production results. The report's “No Data” real-user section is separate from
these lab checks.

## Changes

- Non-home routes load as separate JavaScript chunks. Initial main JavaScript
  fell from approximately 1.14 MB to 672 KB before compression. Other page
  features remain available when navigating to their routes.
- Razorpay downloads on payment intent, before creating a payment order, with
  shared loading and retry after failure. Google sign-in loads on the auth page.
  The homepage no longer starts their third-party requests or payment cookies.
- Public homepage startup data is embedded with the initial HTML, including
  responsive, high-priority hero image preloads. React uses the same saved data
  immediately while checking for newer CMS settings in the background.
- The new public `/api/cms/storefront_bootstrap` endpoint returns only whitelisted
  maintenance, typography, theme and hero fields. No account data or unrelated
  configuration is embedded. Short caching, coalesced requests and bounded stale
  fallback protect startup; older backends without the endpoint retain the
  existing client loading path.
- Public ImageKit photos use responsive widths, modern format selection and
  compression. Signed URLs, GIF animation, videos and non-ImageKit providers are
  preserved. Optimized images retain the original composition.
- Later hero slides prepare shortly before their turn. Off-screen videos and
  heavy product carousels wait until approached. Deferred sections support
  keyboard focus and saved Back/Forward positions, including sections above the
  returning viewport. Initial HTML still supplies crawlable public links.
- The branded loader uses CSS motion instead of updating React every frame.
  Off-screen rail scrolling pauses. The site's saved festive theme is retained.
- Accessible control names, main landmark, heading order, redundant image text,
  nested interactive controls and failing text contrast are corrected.
- The absent legacy QR fallback no longer makes a 404 request. Configured QR
  images still display. Hashed assets receive immutable cache headers and source
  maps are built. COOP allows the existing sign-in/payment popup flows; the CSP
  remains enforced.

The image delivery and early image discovery changes follow the
[ImageKit image optimization documentation](https://imagekit.io/docs/image-optimization)
and [Chrome's LCP discovery guidance](https://developer.chrome.com/docs/performance/insights/lcp-discovery).

## Deployment and validation

Deploy the backend first so `/api/cms/storefront_bootstrap` is available, then
deploy the storefront with `npm run build:vercel` and its production
`VITE_BACKEND_URL`. No new secrets or database migration are required. Run
PageSpeed on the live production URL after deployment.

Automated checks cover public startup privacy/cache behavior, responsive image
URLs, contrast, SEO HTML, auth, payment SDK loading, checkout, coupons, affiliates,
carousel configuration and returning navigation. Browser payment/auth tests use
fixtures; they do not charge a card, send OTPs or sign in to a real Google account.
The production `build:vercel` completed successfully. The final isolated
deployment checks (2), production SEO browser checks (6), targeted ESLint checks
and `git diff --check` passed. Source/backend checks and the checkout, auth,
affiliate, coupon, carousel and scroll-restoration browser regressions also passed.
These changes have not been deployed to the live services during this task.
Video captions and other manual accessibility items still need review against
the actual media; no empty or fabricated caption files were added.
