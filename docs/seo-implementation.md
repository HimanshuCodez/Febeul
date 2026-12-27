# FEBEUL search discovery implementation

## Live baseline: 26 December 2026

The live audit ran before storefront source changes. The record is in
[seo-live-audit-2026-12-26.json](./seo-live-audit-2026-12-26.json).
It includes HTTP responses, final URLs, redirect chains, initial HTML and rendered
page observations. Public catalog data selected two active, in-stock products;
no login, order, payment or live affiliate conversion was performed.

| Sample | HTTP | Canonical / robots | Initial HTML / rendered result |
| --- | --- | --- | --- |
| `https://www.febeul.com/` | 200 | No canonical, meta robots or X-Robots-Tag | Title `FEBEUL`; initial body empty apart from the title; React renders the store, with no homepage H1 |
| `/products/babydoll` | 200 | None | Generic title; collection content appears only after JavaScript |
| `/product/6a4e61ab125e7922ac205bb9` | 200 | None | Generic title; product name and shopping content appear after JavaScript |
| `/product/6a4e65b7125e7922ac205cb8` | 200 | None | Generic title; product name and shopping content appear after JavaScript |
| `/robots.txt` | 200 | Not a robots file | `text/html`, containing the SPA shell |
| `/sitemap.xml` | 200 | Not a sitemap | `text/html`, containing the SPA shell |

HTTPS apex already redirects permanently to `https://www.febeul.com/`. The HTTP
apex has two permanent hops: HTTP apex → HTTPS apex → HTTPS www. HTTP www has one
hop to HTTPS www. The existing preferred www host is retained.

## Live verification: 27 December 2026

The corrected storefront was already live when the deployment request was checked.
The homepage, sign-in page, robots file, XML sitemap, babydoll collection and two
sample products all returned HTTP 200. Public pages had their www canonical URLs
and indexable metadata; sign-in/profile had both noindex metadata and response headers.
The homepage, collection and both products also rendered successfully in a browser,
with no failed storefront/backend resources observed during those checks.

Public requests using OAI-SearchBot, Googlebot and bingbot user-agent headers returned
200 with HTML content. This is not verification of real crawler IPs or a private CDN
log review. The owner chose to submit the sitemap manually; no Google/Bing submission
or authenticated URL inspection was performed. See the saved
[live verification record](./seo-live-verification-2026-12-27.json).

## Implemented

- A public Vercel renderer serves useful HTML, product/collection links, page titles,
  descriptions, absolute canonical URLs, social metadata and product structured
  data before JavaScript runs. The same response is served to people and crawlers;
  there is no crawler-user-agent switch.
- Existing React shopping, account and payment flows take over after loading.
  Metadata also updates after client-side navigation and browser Back. A branded
  loader appears before the application starts and while app settings are loading,
  without flashing the text-only public document. The same public HTML is sent to
  all visitors; it remains readable without JavaScript or if the bundle fails.
- Product offers use saved catalog prices in INR and per-size stock. No review
  ratings, delivery guarantees, return promises or product measurements are invented.
- `robots.txt` is a real text file allowing public search crawling and assets.
  API routes remain excluded. No explicit GPTBot training preference was introduced.
- `/sitemap.xml` is generated from the current public catalog, with one www URL per
  published product and collection plus the original shopping guides. Inactive and
  Luxe-private items, private routes, search/filter URLs and redirect aliases are
  excluded. Out-of-stock published products retain a valid public page and accurate
  availability.
- `lastmod` is omitted: the existing product model has no reliable date for the last
  meaningful content change. The creation date or current request time is not used
  to manufacture a modification date.
- Private pages have both `noindex` metadata and `X-Robots-Tag`; private-page HTML
  has no account/order data or embedded catalog. Existing API authentication remains
  the security boundary. Private HTML is not publicly cached.
- Missing/unpublished products return real 404 responses. Temporary catalog outages
  return retryable, noncached 503 responses for product/sitemap requests, while the
  static homepage and guide content remain available. Short-lived public catalog
  caching coalesces duplicate requests and handles brief provider outages.
- Preview deployments use `noindex`. Canonicals always use the public www host.

## Content and internal links

- New `/collections/satin-nightwear`: actual fabric/composition, size options, stock
  and INR prices, with a maximum-price filter. The Rs 1,500 option appears only when
  a matching in-stock size exists. An exact Rs 1,500 price is included in this budget.
- The existing `/products/babydoll` collection is retained. The proposed
  `/collections/babydoll-nightwear` permanently redirects to it.
- New `/guides/nightwear-size-guide`: measuring bust, waist and hip; centimetres and
  inches; body versus garment measurements; Free Size cautions; a unit converter.
- New `/guides/nightwear-gifts`: comparing actual contents and budget, checking
  delivery estimates, and links to the existing return policy, gift wrap and support.
- The homepage and footer link to the collections and guides. Collections link to
  product pages and the size guide. Product size selection links to the size guide;
  guides recommend only currently in-stock public styles.
- Cards on the new pages remain visible without requiring a scroll animation.
  Existing cards keep their current default behavior elsewhere.

## Deployment

Deploy **the storefront project**. No backend deployment or new API secrets are
required for these changes. Keep its existing `VITE_BACKEND_URL` configured.

`frontend/vercel.json` selects `npm run build:vercel`. If a Vercel dashboard Build
Command override is enabled, set that override to the same command.
The matching `vercel-build` hook also generates the artifacts for Vercel's Node
function builder, following its [generated-file build guidance](https://vercel.com/docs/functions/runtimes/node-js/advanced-node-configuration).

The build produces normal hashed Vite assets and embeds the generated HTML shell
directly in the Node renderer at `seo/compiled/storefront.mjs`.
Only the generated static root `index.html` is removed from the Vercel output so it
cannot bypass the server rewrite. Assets, images, the notification service worker
and the rest of `public/` are retained. The generated server bundle is self-contained:
it needs no HTML file, runtime working-directory assumptions or sibling source files.
Generated bundle files are ignored by Git and rebuilt on deployment.

The normal `npm run dev`, `npm run build` and `npm run preview` workflows stay available.
To preview the server-rendered production site locally:

```sh
cd frontend
npm run build:vercel
npm run preview:seo
```

The local SEO preview listens at `http://127.0.0.1:4173` by default. It exposes no
admin or customer APIs and uses the existing backend's public catalog.

## Checks

```sh
cd frontend
npm run vercel-build
node --test tests/seo.test.mjs tests/seo-deployment.test.mjs
node node_modules/@playwright/test/cli.js test --config playwright.seo.config.mjs
```

Unit checks cover public HTML, canonical URLs, structured data, bot/shopping response
parity, privacy, missing products, query filters, aliases, XML, HTML/JSON escaping,
catalog outages/cache behavior, preview indexing and honest budget claims. Browser
checks use the actual production renderer and cover initial HTML without JavaScript,
interactive navigation, price filtering, measurement conversion and mobile layouts.
Deployment regression checks copy only the compiled function into an empty temporary
directory and verify it can still serve the built HTML without reading a template file.
Checkout and sign-in/signup checks verify the existing workflows separately.

## Owner actions requiring account access or verified business information

1. After deployment, check `/robots.txt`, `/sitemap.xml`, the homepage, the collection
   and both sample products again. Confirm the content type, status, canonical,
   robots directives and rendered content. A local test is not a live deployment.
2. Submit `https://www.febeul.com/sitemap.xml` in the verified Google Search Console
   and Bing Webmaster Tools properties. Run URL Inspection for the four sample
   pages and save their live-test/indexing results. No Search Console/Bing account
   connection was available in this workspace, so these submissions were not made.
3. Review Vercel/Cloudflare logs for actual OAI-SearchBot, Googlebot and Bingbot
   challenges or 403s. Allow verified public search crawlers and required assets;
   keep authentication, Turnstile and private API protections in place. Changing
   robots text alone cannot override a CDN challenge.
4. If strict one-hop handling of **HTTP apex** is required, configure the outermost
   domain/CDN redirect to go directly to HTTPS www. Vercel's automatic HTTP upgrade
   currently precedes the apex-to-www redirect; application code cannot remove that
   first platform hop. HTTPS apex already uses a single permanent hop.
5. All 15 audited public products use a Free Size label. Their model has no dedicated
   tested body-fit range/size-chart field. Add verified bust/waist/hip ranges, units,
   measurement method and any garment measurements to each product's description;
   the new guide does not invent a chart or claim that Free Size fits everyone.
6. Verify the composition of product `6afb120bf27e2dce50492a3b` (the contrast lace mesh
   three-piece set): the current listing says **85% Net, 20% Lace**, which totals 105%.
   Correct it in admin using the manufacturer's verified composition, rather than
   guessing which value should change.
7. Confirm each listing's lining, stretch, strap adjustment and included pieces;
   supply original front/back/detail photos and confirm permission to publish reviews.
   No photos, measurements, reviews or permissions were fabricated.
8. Check return/exchange copy across the site: the live announcement said two days
   for return/exchange while another homepage banner said three days for free return.
   Align promotional copy with the actual configured policy. The new gift guide links
   to the policy and address-specific delivery checker rather than repeating a promise.
9. Keep brand spelling aligned on external social/marketplace profiles. Those accounts
   were not changed. Search indexing and recommendations are not guaranteed by this work.

## References reviewed

- [OpenAI crawler controls](https://developers.openai.com/api/docs/bots)
- [Google JavaScript SEO](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics)
- [Google AI search features](https://developers.google.com/search/docs/appearance/ai-features)
- [Google product structured data](https://developers.google.com/search/docs/appearance/structured-data/product-snippet)
- [Google sitemap guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)
- [Vercel configuration and rewrite precedence](https://vercel.com/docs/project-configuration/vercel-json)
