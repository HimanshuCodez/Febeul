# Mobile performance follow-up

This follow-up addresses the supplied mobile score of 86 and its startup CSS,
JavaScript, image and font request chains. The changes are local and have not
been deployed. A live score above 90 must be checked after deployment.

## Measured result

The final controlled local mobile audit scored **88 performance**, with **100
accessibility, best practices and SEO**. The requested score above 90 has **not
been verified**. The production build and functional checks pass.

| Local mobile measure | Before | Final |
| --- | ---: | ---: |
| Performance | 65 | 88 |
| First contentful paint | 2.3 s | 1.7 s |
| Largest contentful paint | 4.3 s | 3.4 s |
| Total blocking time | 370 ms | 170 ms |
| Layout shift | 0.194 | 0 |
| Transferred payload | 679 KiB | 463 KiB |

The screenshot's live score of 86 is a separate measurement and is not the
baseline for this local comparison. The local preview uses gzip; the production
CDN negotiates Brotli/gzip, and host CPU/network conditions differ. Detailed
results are in `mobile-performance-verification-2026-12-28.json`.

## Changes

- The build inlines approximately 14 KB of first-screen CSS. The complete hashed
  stylesheet preloads without blocking the first screen, retains its cacheable
  asset URL and has a normal stylesheet fallback without JavaScript. React waits
  for the complete stylesheet before mounting its controls.
- Initial JavaScript drops from approximately 672 KB to 443 KB before compression
  (222 KB to 150 KB with gzip). Address screens, notifications, the detailed
  loader, mobile search and animation features load separately.
- The closed mobile menu no longer requests bestsellers during startup. It loads
  that rail when opened and reuses it when reopened.
- The footer loads when approached or focused, preserving its own footer
  landmark and its cookie settings control.
- The public homepage HTML includes its configured first collection and usable
  navigation while React starts. Maintenance mode and pages without a startup
  snapshot keep their existing loader. Failed bundles recover readable public
  content; private customer data is never included in the startup HTML.
- The first hero offers responsive AVIF with the existing automatic-format
  fallback. Mobile AVIF delivery has a 640-pixel budget. Signed images, existing
  transformations, GIFs and other media providers retain their original URLs.
- The existing 35,137-byte logo has a 13,552-byte WebP copy. The original PNG
  remains as a fallback. Explicit image dimensions reserve the logo and payment
  artwork space. The favicon reuses the existing small brand SVG.
- The configured font stylesheet is discovered in the initial HTML and reused
  by the client. Font origins are preconnected. Typography reads the viewport
  before writing styles, avoiding its forced layout during startup.
- Promotional widgets, chat and home particles mount after the first frame.
  Lower-page sections load when approached, retain accessible section names and
  work with keyboard focus and saved Back/Forward positions. Cookie consent
  retains its behavior and reduced-motion preference with CSS animation.
- Fresh navigation skips an unnecessary scroll-restoration layout check. Saved
  positions, fragment links and in-app navigation keep restoration. The initial
  Back-to-top visibility check runs in a frame callback.

## Verification

- Production `npm run build:vercel`, targeted ESLint and source diff checks.
- 32 Node checks covering startup data, CSS extraction, image fallbacks, fonts,
  deployment HTML, SEO and analytics privacy.
- Browser checks cover mobile search, media fallbacks, checkout, sign-in,
  affiliate reporting, membership coupons, carousels and scroll restoration.
  The media fixture advances its paused browser clock while lazy modules load.
- Production-browser checks cover initial artwork on mobile and desktop,
  delayed CSS, absent/failed JavaScript, early scrolling, metadata and navigation.
- Gift and membership popup checks cover publishing, consent, sign-in return,
  redemption limits, reduced motion and failures (10 cases).

Local Lighthouse audits use a compressed production build, the same captured
public homepage API content and actual remote image/font assets. These lab
measurements do not replace live PageSpeed or real-user field data. Test
artifacts are under `frontend/test-results/mobile-performance/`.

Deploy the storefront with its normal production `VITE_BACKEND_URL` and
`npm run build:vercel`, then repeat mobile PageSpeed on `https://www.febeul.com/`.
The already implemented `/api/cms/storefront_bootstrap` endpoint remains required
for the full early-homepage benefit. No new backend deployment or migration is
introduced by this follow-up.
