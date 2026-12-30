# FEBEUL AI search visibility: audit and implementation

Updated 30 December 2026. This follows the supplied
`FEBEUL_AI_Search_Visibility_Developer_Guide.pdf` and extends
[the existing search implementation](./seo-implementation.md).
The guide's examples were evaluated against the actual catalog and deployment;
example addresses, policies, identifiers and account approvals were not copied as facts.

## What was missing

| Guide item | Audit finding | Result |
| --- | --- | --- |
| Useful public HTML, canonical host, robots, product/collection sitemap | Already implemented, with real 404/503 handling and private-page noindex | Preserved the existing `https://www.febeul.com` canonical host and public rendering |
| Google ownership tag | Already present in source and public HTML | Preserved; authenticated ownership and URL inspection remain account checks |
| Organization identity, WebSite and breadcrumbs | Organization existed; identity links and additional schemas were incomplete | Added the configured public social identities, contact details, WebSite and ordered breadcrumbs |
| Policies readable before JavaScript | Saved policy content was fetched only by React; static policy routes were noindex | Added saved policy content to response HTML and sitemap; metadata follows saved content during client navigation |
| About/contact and useful buying guidance | Public brand/contact pages and fabric/care guides were missing | Added `/about`, `/contact`, `/guides/satin-and-cotton-nightwear` and `/guides/nightwear-care` |
| Merchant feed | No reviewed public feed pipeline | Added reviewed-only XML and JSON exports and an admin review field; account onboarding remains external |
| IndexNow | No key proof, durable change queue or retry worker | Added public key proof and an opt-in durable worker for added, changed and removed public URLs |
| Optional `llms.txt` | Missing | Added a readable directory of actual public collections, guides and policies |
| Sitemap growth | Single sitemap only | Added automatic count/byte partitioning and sitemap indexes |
| AI referrals and repeatable monitoring | General analytics existed without an AI-source breakdown | Added consented observed-referral reporting and a repeatable public HTTP audit command |
| Bing verification | No account-provided tag | Added configurable verification support; the owner's verification value is still required |
| Search Console/Bing accounts, Merchant approval, verified crawler/CDN logs | No connected authenticated account tools | Documented the remaining account steps below; no account submissions were made by this implementation |

## Public rendering and content

`GET /api/cms/storefront_discovery` exposes only normalized public social links
and public policy titles/content. Creator/account metadata is excluded. The server
loads and caches this context separately from the catalog; the homepage does not
download all policy content into its client bootstrap. Policy routes receive the
current policy only. Concurrent context requests are coalesced. A policy/sitemap
context outage returns a retryable 503 rather than inventing policy content.

Policies use their existing static URLs, for example `/ReturnRefund`.
`/policy/ReturnRefund` redirects to that canonical URL; unknown custom policies
return 404. A known policy route is indexable only when actual saved policy content
is available. Contact facts match the existing public footer. The new guides refer
to listed composition, fit, care labels and saved shopping terms rather than
inventing universal return rights, delivery promises or fabric specifications.

Product offers retain actual INR prices and size-level stock. Offer and feed links
carry `sku`, `color` and `size`, and the product page selects that size on arrival.
Canonical product URLs remain the parent product URL. Existing color-level SKUs
are used only where they describe the product accurately. There are no fabricated
size SKUs, GTINs, MPNs, ratings or reviews. ProductGroup enrichment is deferred until
the catalog has stable, accurate variant identities; Product with actual Offers
remains the implemented representation.

Sitemaps include current public products, collections, guides, brand pages and
saved policies. Private, inactive and Luxe-private products are excluded.
Out-of-stock public products retain accurate public pages. Parts are capped at
50,000 URLs and a conservative 45 MiB of encoded XML, with `/sitemaps/N.xml` routes.
Unreliable `lastmod` dates are omitted instead of using request or creation times.

Robots permits public search crawling. This task has not changed the owner's
GPTBot/ClaudeBot training preferences. Preview deployments remain noindex.
The same useful public content is served to browsers and claimed crawler agents.

## Merchant review and feeds

Product add/update forms now include **Merchant feed review**:

- `pending` is the default for new products.
- `approved` makes an otherwise valid, active public product eligible for export.
- `excluded` keeps it out of feeds. Existing products without an explicit approval
  stay excluded. Older API clients that omit the field preserve its existing value.

The field records the store's review decision. It does not assert Google or OpenAI
approval. Review product copy, imagery, target country, identifiers and platform
rules before approving a product. Google's adult-oriented listing rules include
country restrictions relevant to India; the product category alone is not an
eligibility decision. See [Google's sexual-content policy](https://support.google.com/merchants/answer/6150138).

Public exports:

- `/feeds/products.xml`: Google-style RSS product feed with escaped fields,
  actual size/color, availability, INR price, HTTPS image and exact landing URL.
- `/feeds/products.json`: normalized catalog export with `market: "IN"` and
  `currency: "INR"`. It is an integration source, not a claim of conformance to
  every merchant provider's ingestion contract.

Both exports include only explicitly reviewed products with the necessary data;
an empty feed before review is expected. Generated stable feed IDs identify rows
and are not represented as manufacturer identifiers. Feed files have a noindex
header; product pages remain indexable. Use Merchant Center diagnostics and its
[feed specification](https://support.google.com/merchants/answer/7052112) to validate
the target account and country after connection. OpenAI merchant onboarding and
country availability are separate; check the current
[merchant onboarding page](https://chatgpt.com/merchants/) before configuring an adapter.

## IndexNow operations

The worker is **disabled by default**. A real public verification key is generated
in `shared/indexnowKey.js`; the corresponding `/<key>.txt` endpoint returns that
key as plain text on production. It is a public ownership proof, not an account
password. An optional `INDEXNOW_KEY` override must be configured identically in
both storefront and backend environments. Deploy the frontend proof endpoint
before enabling submissions.

Backend deployment sequence, using the production environment's existing database
connection through the normal deployment process:

```powershell
cd backend
npm.cmd run search:indexes
npm.cmd run search:status
```

`search:indexes` adds indexes for only the new search-discovery collections. It
does not synchronize/drop existing application indexes. Then configure:

```dotenv
INDEXNOW_ENABLED=true
INDEXNOW_WORKER_ENABLED=true
# Optional: the same INDEXNOW_KEY override used by the storefront
```

Restart the backend to start its independent 60-second worker. For a managed
external scheduler, set `INDEXNOW_WORKER_ENABLED=false` on the web process and run
`npm.cmd run search:once` periodically with `INDEXNOW_ENABLED=true`. Use one of
these scheduling approaches. No ChatGPT reminder or external schedule is created.

The first reconciliation queues current public URLs once. Subsequent passes
fingerprint meaningful public content, price and stock availability, and create
durable tombstones for removed/unpublished URLs. Reordering/private creator data
and a stock change that leaves availability unchanged do not constitute new
public facts. Concurrent workers use database leases and revision checks.
Submissions contain only canonical www URLs without query strings or fragments.

The hardcoded provider endpoint is `https://api.indexnow.org/indexnow`. Network,
429 and server failures back off; 403 retries allow time for key/deployment fixes;
400/422 are terminal. Attempts are capped at eight. HTTP 200/202 means the provider
received the notification, not that the page is indexed. `search:status` shows
queue counts and timestamps. After fixing a terminal configuration/data issue,
an operator can run `node searchDiscovery/cli.js --retry-failed` to requeue failed
entries and perform a tick. Tests use an injected local provider; no live IndexNow
submissions were performed during this implementation. See the
[IndexNow protocol](https://www.indexnow.org/documentation).

## Search account and hosting steps still required

1. In the owner's Google Search Console account, confirm the preferred property
   is verified and submit `https://www.febeul.com/sitemap.xml`. Inspect a homepage,
   collection, product and policy URL. The existing public Google tag alone does
   not establish the state of that account.
2. Verify/import the same canonical site in Bing Webmaster Tools and submit the
   sitemap. If using meta verification, set frontend server environment variable
   `BING_SITE_VERIFICATION` to the account-provided value and redeploy. This tag
   survives client-side head updates. Do not use a fabricated verification code.
3. Complete Merchant Center identity/site/business review, select the target
   country, review eligible products in admin, connect the feed and resolve actual
   account diagnostics. Apply for OpenAI merchant access if appropriate; provider
   approval and shopping-market availability are not guaranteed by this code.
4. In Cloudflare/hosting logs, check actual verified crawler traffic and firewall
   challenges for Google, Bing and search-oriented AI crawlers. A request made
   with a bot user-agent string is not proof of a verified crawler IP. Check
   official [OpenAI crawler documentation](https://developers.openai.com/api/docs/bots)
   before changing firewall rules. Avoid trusting a user-agent string alone.
5. Decide separately whether to change optional AI training-crawler preferences.
   The search-discovery work does not require silently changing that preference.

No authenticated Search Console, Bing, merchant or Cloudflare account connection
was available in this session. These steps remain external account work, rather
than implemented-but-unverified approvals.

## Evidence and repeatable monitoring

[Public HTTP snapshot, 30 December 2026](./ai-search-baseline-2026-12-30.json)
records 24 successful responses and 41 locations in the public sitemap. At that
time, the new about/contact/policy pages, llms file, both feed endpoints and key
proof were already responding on the live host. The snapshot records presence of
the existing Google verification tag and absence of a Bing tag. Five requests to
one public product with claimed Googlebot, bingbot, OAI-SearchBot,
Claude-SearchBot and PerplexityBot agents returned 200 and Product/Offer content.
This is public HTTP evidence only; it is not a verified crawler log, search-engine
structured-data validation, account access or evidence of ranking/citation.

Repeat the read-only check after deployment, from `frontend`:

```powershell
npm.cmd run discovery:audit -- --out ../docs/ai-search-latest.json --strict
```

An optional `--origin https://your-preview-host` or local preview origin supports
deployment checks. The command makes no search-engine submissions and stores no
customer/account data. Preview noindex is expected.

Admin User Tracking now lists observed ChatGPT, Claude, Perplexity, Gemini, Copilot
and Grok referral sessions and sessions with confirmed purchase events. Reporting
uses the existing consented retention window and first observed source per
session. Only permitted source hosts/campaign values are retained; referral paths,
queries and customer identifiers are not added. Direct/unknown traffic is not
guessed as AI traffic. These observations measure visits, not AI impressions or
citations.

Each week, record the date, engine, country, exact query, observed URL/citation,
Search Console/Bing indexing findings, verified crawler errors and consented AI
referral totals. Start with the brand query, product names, collection terms,
nightwear sizing and satin/cotton buying questions. Save actual observations;
leave unobserved results empty. Google states that its existing search eligibility
and useful-content practices also apply to AI search features; see its
[AI search guidance](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide).
Neither `llms.txt`, structured data nor this implementation guarantees sitelinks,
ranking, AI citation or merchant acceptance. Mobile PageSpeed above 90 needs a
separate measured performance result and is not established by this audit.

## Validation

The implementation includes Node tests for normalized public policies, identity
and breadcrumbs, crawler-agent parity, reviewed feeds, exact variant links,
escaping, sitemap partitioning, key proof, previews, context caching, privacy,
change reconciliation, deletion, durable leases, revision races, retries, disabled
egress, merchant API validation and AI-referral aggregation. Browser checks cover
response HTML without JavaScript, client navigation and responsive shopping flows.
The test fixtures use synthetic catalog/customer data and local or injected
providers; no real orders or customer messages are created.

Recorded results on 30 December 2026:

| Check | Result |
| --- | --- |
| Full backend Node suite | 415 passed |
| Frontend discovery, SEO, deployment isolation and analytics Node tests | 34 passed |
| Production SEO/header/navigation browser suite | 15 passed |
| Cart suggestions: responsive layout, all products, arrows, keyboard, real touch swipe, retry, exact variant link | 6 passed |
| Cart coupons and checkout browser regressions | 23 passed |
| Analytics storefront/admin browser regressions, including observed AI referral table | 10 passed |
| Targeted lint of cart suggestions, cart and navbar | Passed |
| Storefront `build:vercel` | Passed |

The checkout test configuration now runs its cart/checkout files only; analytics
uses its own configuration, which starts both storefront and admin servers.
The analytics cart test uses the current descriptive quantity-button labels.

To repeat the relevant checks:

```powershell
# From backend
npm.cmd test

# From frontend
node --test tests/discovery.test.mjs tests/seo.test.mjs tests/seo-deployment.test.mjs tests/analytics-client.test.mjs
npm.cmd run build:vercel
npm.cmd exec -- playwright test --config playwright.seo.config.mjs
npm.cmd run test:cart-suggestions
npm.cmd exec -- playwright test --config playwright.checkout.config.mjs
npm.cmd run test:analytics:browser
```

Browser configurations use the same local storefront port, so run them one at a
time. The cart suggestions and navbar tablet-overflow fix are workspace changes
that need the normal storefront deployment to appear publicly.
