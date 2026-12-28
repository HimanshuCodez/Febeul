# Automated promotional push notifications

## What was integrated

The project already had Express/Mongoose notification models, Web Push with VAPID, authenticated subscription and preference APIs, signed click tracking, push-only service workers, React notification centers, an additive index migration, and a persistent notification worker. This implementation extends those components. It does not introduce Firebase, a second push provider, a cron dependency, or a separate authentication system.

The dedicated admin page is **Marketing & Content → Push Notifications**, at `/push-notifications`. Owners can access it. Staff need the new `/push-notifications` permission, assigned through All Users or the existing `STAFF_PERMISSIONS` configuration for environment-managed staff. Email Marketing permission alone does not grant this access.

Automation defaults to **off**. No real campaigns, subscribers, or credentials were created by implementation or tests. Administrators supply all campaign content.

## Behavior and defaults

| Setting | Default |
| --- | --- |
| Daily target | Random integer from 3 to 4 |
| Allowed hours | 09:00–21:00, end exclusive |
| Timezone | Existing `NOTIFICATION_TIMEZONE`, otherwise `Asia/Kolkata` |
| Randomized interval | 90–240 minutes |
| Same campaign cooldown | 24 hours per account |
| Missed slot grace | 15 minutes |
| Audience | All subscribed customer accounts |

Settings reject invalid timezones, reversed hours, and frequencies/intervals that cannot fit in the window. Daily schedules are generated once per local calendar date, persisted in MongoDB, and recovered without rerandomizing on restart. Scheduling uses local time boundaries rather than the host machine's timezone. Ambiguous or nonexistent DST boundaries fail safely rather than sending outside the allowed hours.

Timing changes apply to the next new daily schedule. Global allowed hours, reduced daily caps, campaign eligibility, consent, and subscription state are enforced during dispatch. Disabling automation or pausing/deleting a campaign cancels pending/prepared jobs. Already submitted provider requests cannot be recalled. Re-enabling automation does not regenerate the day's schedule or resend completed slots.

The daily target is approximate: missing templates, cooldowns, audience rules, quiet hours, opt-outs, provider failures, and worker downtime can reduce sends. With the default 24-hour cooldown, create at least four active, date-valid templates eligible for each intended audience to support four daily sends. Nothing invents promotional content when no campaign matches.

Each account gets at most one promotional job per slot. The latest active device is selected, so several devices do not multiply the account's daily target. Automated pushes and existing sale/coupon marketing pushes share the configured promotional push maximum. The preexisting two-delivery allowance for other marketing/engagement notifications is also preserved, so older campaigns cannot add extra promotional pushes above the configured maximum. Transactional order/support alerts retain their existing policies.

Global and campaign audiences must both match:

- `all`: customer accounts with active subscriptions, excluding blocked accounts and staff/admin accounts.
- `new`: accounts created within 30 days.
- `customers`: accounts with at least one non-cancelled paid or COD order. Failed/unpaid prepaid orders do not count.
- `inactive`: customers whose most recent qualifying purchase was more than 30 days ago.
- `never-purchased`: accounts without a qualifying purchase.

Priority is a random-selection weight from 1 to 10. It does not bypass cooldowns or preferences. Queued jobs retain their content snapshot; current campaign activation/dates and recipient eligibility are checked before sending.

## Persistence, concurrency, and failures

New Mongoose models in `backend/notifications/models.js`:

| Model | Purpose and indexes |
| --- | --- |
| `NotificationPromotionSettings` | Singleton `_id: global`, validated admin configuration |
| `NotificationPromotionCampaign` | Admin content, dates, audience, priority, active/paused/deleted status; indexed status/date eligibility |
| `NotificationPromotionDay` | Unique date `_id`, timezone, saved random slots and configuration snapshot |
| `NotificationPromotionDispatch` | Unique day/slot, expansion cursor, lease/fencing token, deadline, skipped/queued status; due-job index |
| `NotificationPromotionUserState` | Unique account `_id`, last attempted job/time and latest attempt per campaign for spacing/cooldown |

Existing delivery documents gain automation identifiers, a campaign name/audience snapshot, deadline and provider-start timestamp. Delivery indexes cover automation status/due time, history, and campaign reporting. The existing unique event/account/channel/device constraint remains. Subscription records gain an index for streaming active recipients. Orders gain the non-unique `{ userId: 1, date: -1 }` index named `notification_promotion_purchase_history` for batched cohort checks.

The existing index command adds these collections/indexes and preserves legacy records and unrelated indexes. It does not synchronize/drop existing indexes or process jobs. Automated attempts reuse `NotificationBudget` with separate `promotion:` keys and the existing expiry mechanism. `NotificationClock` stores the last successful promotion worker check.

Expansion streams 100 accounts per page, persists its cursor after queue writes, and uses bulk upserts. Account, preference, order, and cooldown reads are batched; there is no per-recipient audience lookup loop. Stable dispatch/account job IDs prevent duplicate jobs when pages are retried or workers overlap. Provider workers claim batches with leases; each send requires a successful fenced state transition. Immediate opt-outs, device detach, and campaign pauses also remove pending preparation leases.

Partial failures do not stop other recipients. HTTP 404/410 deactivates the endpoint. Explicit transient provider rejections retry up to three total attempts with backoff, subject to the original deadline and preferences. Missed slots expire instead of being replayed in a burst.

A crash after starting a provider request, network ambiguity, or timeout can leave acceptance unknown. Such jobs are recorded as `uncertain` and are **not automatically replayed**. This avoids blindly sending duplicates at the cost of potentially missing an alert. Web Push does not provide an end-to-end exactly-once display guarantee. Stable Web Push topics and notification tags are also retained.

Order/support and promotional ticks have independent process guards. A slow promotional provider does not prevent the next operational tick. MongoDB records and leases remain authoritative across processes; memory flags are only local overlap guards.

## Customer experience

Storefront visitors receive a small optional permission card after an appropriate trusted interaction. The browser's native permission dialog starts only when they choose Enable. Automatic prompting avoids cart, checkout, form fields, and explicit notification-enabling controls. Dismissal is remembered for seven days and the current session. Blocked or unsupported browsers are not repeatedly prompted. The admin's existing native interaction-based permission behavior is retained.

Customer `/notifications` now includes **Offers and promotions**, a promotional push toggle, device enable/disable controls, and browser-specific fallback guidance. Turning offers off preserves order preferences and cancels queued automated promotions. Explicit device disable also unsubscribes the browser. Logout continues to detach the account binding, clear displayed notifications for the old session, and preserve account isolation.

Expired local subscriptions are replaced. Browser subscription-change events request authenticated reconnection from open tabs; if no tab is open, reconnection occurs on the next visit. The service worker does not store authentication tokens or make unauthenticated subscription registrations. Successful bindings are deduplicated across concurrent automatic/manual registration flows.

Both service workers remain identical and push-only, with no application fetch/cache interception. They display the admin title/message and optional HTTPS image, verify session binding, reject unsafe destinations, and discard promotional payloads that arrive after their deadline. Destinations support the storefront home, product IDs, category/filter pages, supported collections, new arrivals, bestsellers and Luxe. Absolute destinations must use the configured storefront origin or its existing Febeul apex/www alias.

Analytics distinguish **provider accepted** from browser displayed/read. Click counts come from validated signed notification-click actions and count unique clicked deliveries. Historical subscriber totals include recorded inactive subscriptions; active subscriber/device counts are shown separately.

## APIs

History preserves both global and campaign audience snapshots, displays their intersection when needed, and matches either audience in filters. Concurrent settings saves write a complete validated snapshot so partial edits cannot produce an invalid min/max combination.

All management paths below are under `/api/notifications/admin/promotions`. They require the existing admin token header and owner/Push Notifications staff authorization, including when the main notification rollout flag is off. Mutation and read rate limits apply; existing unsafe-input middleware remains in use.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/settings` | Configuration, supported audiences, safe readiness and heartbeat information |
| POST | `/settings` | Validate and save global configuration |
| GET | `/campaigns` | Non-deleted campaign templates |
| POST | `/campaigns` | Create a template; maximum 500 non-deleted templates |
| POST | `/campaigns/:id` | Edit complete content/configuration |
| POST | `/campaigns/:id/status` | `{ status: "active" / "paused" / "deleted" }`; deletion retains history |
| GET | `/analytics` | Subscriber counts, scheduled jobs, accepted/failure/unknown counts, today's counts, per-campaign results and saved slots |
| GET | `/history` | Cursor-paginated dispatch history; filters `from`, `to`, `campaign`, `audience`, `status`, `before` |

Campaign create/edit fields: `name`, `title`, `message`, optional `image`, `destination`, ISO `startAt`/`endAt`, `audience`, integer `priority`, and `status`. Plain text is validated; destination URLs are limited to supported storefront pages. Date inputs in admin use the browser's local timezone, while schedules and report dates show the selected scheduling timezone.

Existing customer/admin APIs are reused: `GET/POST /preferences`, `POST /subscribe`, `POST /detach`, and the signed `POST /api/notifications/push-click`. No private VAPID key, push endpoint/key material, session binding, or environment secret is exposed in admin analytics/history.

## Dependencies and environment

**No new dependencies.** Existing `web-push`, Mongoose, Express rate limiting, test MongoDB, Nock, and Playwright are reused.

Keep the existing server configuration:

- `MONGODB_URI`, `JWT_SECRET` and the current authentication settings.
- `NOTIFICATIONS_ENABLED=true` when the existing notification rollout is ready.
- `NOTIFICATION_WORKER_ENABLED=true` to run the worker in the web process, or `false` on the web process when running a dedicated worker.
- `NOTIFICATION_TIMEZONE`, normally `Asia/Kolkata`.
- `STOREFRONT_URL`, `ADMIN_URL`, `NOTIFICATION_API_URL` and `CORS_ORIGINS` with the real HTTPS origins. Retain both storefront apex/www origins when used, plus the admin origin.
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Reuse the existing stable keypair. For a first-time setup, generate a pair once using `npm exec -- web-push generate-vapid-keys` in `backend`; keep the private key server-side.

New **optional** worker tuning, documented in `backend/.env.example`:

| Variable | Default | Allowed range |
| --- | --- | --- |
| `PROMOTION_DELIVERY_LIMIT` | 500 jobs/tick | 1–2000 |
| `PROMOTION_DELIVERY_BATCH_SIZE` | 20 concurrent jobs | 1–50 |
| `PROMOTION_EXPANSION_PAGES` | 10 pages/tick, 100 accounts/page | 1–100 |

These limits provide bounded concurrency. Actual throughput depends on MongoDB and provider latency. Monitor skipped deadlines, retry rates and heartbeat freshness; additional persistent worker instances can share the queue safely. The automated tests exercise hundreds of accounts and multiple processes, not a production-scale load or provider throughput benchmark.

## Deployment and manual configuration

1. Deploy the updated backend, customer frontend and admin app together. Retain existing notification rollout/provider settings. No live environment file was changed by this implementation.
2. In `backend`, run `npm run notifications:indexes` once against the intended deployment database. Reruns are additive and safe; investigate any preexisting duplicate notification keys if reported.
3. Run a persistent worker. Either retain the web-process worker, or set `NOTIFICATION_WORKER_ENABLED=false` on the web service and start `npm run notifications:worker` as a separate always-running process. Request-limited/serverless hosts need an external runner invoking `npm run notifications:once` regularly; an in-memory timer in a sleeping/request-only process is insufficient.
4. Build the customer site with its existing deployment command (`npm run build:vercel` when using the SEO/Vercel setup). Build admin with `npm run build`. Backend runs native Node ESM and has no transpilation/build script.
5. Confirm both origins serve the updated `/notification-sw.js` at the root, HTTPS works, allowed origins are correct, and the admin readiness panel shows the service/provider configured with a recent worker check.
6. On a test account/device, grant browser permission after interaction, verify the subscription, create date-valid campaign content, and check a controlled test notification with the site tab closed. Verify the title, image where supported, destination, signed click count and opt-out. Real device delivery/display was not exercised by the automated tests.
7. Create enough eligible templates, review audience/hours/frequency/cooldown, then enable **automated promotional pushes** in admin and save. No database seed or code deployment automatically enables broadcasts.

The main `NOTIFICATIONS_ENABLED` flag also governs the project's existing operational notification/email rollout. Follow `docs/notifications.md` when enabling that platform for the first time so legacy immediate emails and queued emails do not overlap.

## Files

Created:

- `backend/notifications/promotionPolicy.js`
- `backend/notifications/promotions.js`
- `backend/notifications/promotionRoutes.js`
- `backend/tests/promotions.test.js`
- `backend/tests/fixtures/promotion-worker.mjs`
- `admin/src/pages/PushNotifications.jsx`
- `shared/notificationPrompt.css`
- `docs/automated-push-notifications.md`

Updated:

- `backend/notifications/models.js`, `events.js`, `routes.js`, `transport.js`, `worker.js`, `indexes.js`
- `backend/models/orderModel.js`, `backend/middleware/adminAuth.js`
- `backend/package.json`, `backend/.env.example`
- `backend/tests/notification-indexes.test.js`, `backend/tests/notification-service-worker.test.js`
- `admin/src/App.jsx`, `admin/src/components/Sidebar.jsx`, `admin/src/pages/AllUsers.jsx`
- `shared/NotificationCenter.js`, `NotificationPermission.js`, `notificationClient.js`, `notificationRegistration.js`, `notifications.js`
- `frontend/public/notification-sw.js`, `admin/public/notification-sw.js`
- `frontend/tests/browser/notifications.spec.mjs`, `docs/notifications.md`

Generated build/test artifacts are not part of the source change. Existing user files under `.claude` are untouched.

## Verification

Verification uses disposable MongoDB instances, local HTTP fixtures, a mocked provider response for the encrypted Web Push transport, and injected test transports. No production database or real customer push/email is used.

- Backend full suite: `npm test` (404 checks passed during implementation).
- Notification subset: `npm run test:notifications`, including actual separate Node processes for restart/cursor recovery and competing deliveries, input/auth checks, randomized slots, cooldowns, daily caps, consent fencing, expired subscriptions, retry exhaustion, missed deadlines, and pagination.
- Browser notification flows: `npm exec -- playwright test --config playwright.notifications.config.mjs` (37 checks passed).
- Cart/checkout regressions: `npm exec -- playwright test --config playwright.checkout.config.mjs checkout.spec.mjs cart-coupons.spec.mjs` (23 checks passed).
- Authentication regressions: `npm exec -- playwright test --config playwright.auth.config.mjs` (16 checks passed).
- Built storefront header: `npm exec -- playwright test --config playwright.seo.config.mjs --grep "production header"` (2 checks passed for messages, search and navigation on desktop/mobile across normal and seasonal themes).
- Customer/admin Vite production builds, server/module syntax checks, and targeted lint for the new admin page and changed shared modules passed.

Further device verification remains a deployment task: actual provider acceptance, notification display while the browser/site is closed, OS power/background policies, browser-specific image support, and the real deployment's throughput. Automated provider acceptance and service-worker simulations do not prove those live behaviors.
