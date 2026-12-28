# Febeul notifications

The automated promotional push extension is documented in [automated-push-notifications.md](./automated-push-notifications.md), including its dedicated admin page, persisted daily schedules, shared promotional push maximum, API/schema changes, deployment steps, and verification.

The notification system reuses MongoDB/Mongoose, the existing authenticated customer/admin routes, Resend, the branded email builder and saved email templates. Authentication and password-reset codes stay on their existing private email flow. No SMS, WhatsApp or reply-based COD confirmation was added.

## Enable in a local or staging environment

No production migrations, deployment, live customer emails or live device pushes were performed during implementation. `NOTIFICATIONS_ENABLED` is opt-in, so installing this code does not start a customer broadcast or replace the existing transactional email flow until rollout is explicitly enabled in the environment.

From the repository root in PowerShell:

```powershell
npm.cmd --prefix backend ci
```

Configure the backend environment using `backend/.env.example`. Use a local/staging database and test customer accounts. Set `NOTIFICATIONS_ENABLED=true` only in that environment after configuring the worker. Existing database URI handling appends `/e-commerce` to `MONGODB_URI`.

```powershell
npm.cmd --prefix backend run notifications:indexes
npm.cmd --prefix backend start
```

`notifications:indexes` is the additive migration: it creates notification collections and their indexes, plus only the `notificationOutbox.0` index on existing order/user/product/ticket/review collections. It disables automatic index/collection initialization before loading models, so it never rebuilds unrelated account or product constraints such as unique mobile numbers. It does not delete indexes or rewrite customer/business records. The real CLI is tested against disposable databases with duplicate legacy phone numbers, order references and ticket numbers, including repeated runs and notification-index failures. Production rollout uses the existing configured database; do not change its name during this setup.

A persistent Node web service can use the embedded worker (`NOTIFICATION_WORKER_ENABLED=true`). For a separate worker, set `NOTIFICATION_WORKER_ENABLED=false` on the web service and start this process with the same database and backend secrets:

```powershell
npm.cmd --prefix backend run notifications:worker
```

The repository also contains a Vercel backend configuration. A serverless request process cannot reliably keep an interval running after a response. For that deployment, run the dedicated worker on a persistent worker/service host. The API and storefront can stay on their existing hosts. Alternatively, an externally managed scheduler can run `npm.cmd --prefix backend run notifications:once` every minute. No new unauthenticated cron endpoint was added.

Run the storefront and admin using their existing commands:

```powershell
npm.cmd --prefix frontend run dev
npm.cmd --prefix admin run dev
```

Both apps still use their existing `VITE_BACKEND_URL`. The customer bell sits immediately to the right of Help in the black top bar on desktop and mobile. Customers see notification history, read actions, an offer toggle and device controls, without the full admin Settings interface or server configuration. Admin keeps History and Settings. `/notifications` is the standalone history route in each app, and Profile also links to customer history. Admin Sidebar includes Notifications for all authenticated admin/staff accounts, while the server filters their records by current permissions.

Every notification category explicitly defaults to email and push enabled in both audiences; marketing and engagement channels also default to enabled without saving a preference record. Admin foreground sound defaults to enabled. Saved false values, email unsubscribes, category exclusions, and device opt-outs remain respected, including a saved sound opt-out. Missing choices on a partial preference record use these defaults. Each event retains its supported delivery channels and business eligibility checks. Default policy is not recorded as an explicit customer consent action. Optional messages retain their quiet hours and daily limit, and browser push requires native browser permission and an attached device. No historical transactions are replayed by this change.

Admin feeds include unread counts grouped by destination page across all unread history, independent of category filters and pagination. Sidebar badges show those counts and the overall Notifications total, including collapsed/mobile navigation and an Inventory group total. Opening an activity page marks only that admin's existing alerts for that destination read; later arrivals remain unread until the page is revisited. Notification history still uses its explicit read actions. Tickets retains the existing unread customer-message count rather than adding duplicate support alerts. Push and read actions refresh the badges immediately, with visible polling as a fallback; staff counts and acknowledgements enforce current permissions.

The storefront shows an optional permission card after a suitable trusted interaction; its Enable button starts the native browser dialog. Cart, checkout, forms and explicit enabling controls do not trigger the automatic card. Admin retains its native first-interaction prompt. Granted/blocked browsers are not asked again, and dismissal has a seven-day cooldown. Guests attach only after sign-in. Existing device opt-outs remain authoritative; permission and subscription requests are coalesced. The native permission choice does not create email consent.

Device registration also observes permission changes made in browser site controls. The bell and history share one registration controller per authenticated session. A failed connection retries while visible every 30 seconds, on focus, and when the network returns; successful connections stop rebinding. Browsers without permission-change events use those fallback checks. Connection failures appear in notification history with a Retry browser notifications action, while customer history exposes only offer and device controls. Logout, account switching, and saved device opt-outs remain respected. Production customer registration accepts both `https://febeul.com` and `https://www.febeul.com` when either is the configured storefront; unrelated sites and admin origins remain separate, and the request Origin must match the submitted origin.

## Configuration

| Variable | Purpose |
| --- | --- |
| `NOTIFICATIONS_ENABLED` | `true` enables source outboxes, API and worker. Default is disabled. It also transfers covered transactional emails and the existing marketing composer to the queue, avoiding duplicate legacy sends. |
| `NOTIFICATION_WORKER_ENABLED` | Set `false` in a serverless API or when using a dedicated worker. |
| `NOTIFICATION_TIMEZONE` | Store scheduling and daily marketing allowance timezone; defaults to `Asia/Kolkata`. |
| `STOREFRONT_URL` | Exact customer origin used for safe links and push subscription origin checks. |
| `ADMIN_URL` | Exact admin origin. Storefront and admin should use separate origins, as their existing token storage is shared within an origin. |
| `NOTIFICATION_API_URL` | Public HTTPS backend origin for scoped click and unsubscribe actions. Required for optional email sends. |
| `NOTIFICATION_EMAIL_ENABLED` | Explicitly opt in to live Resend delivery after verifying the sender domain. Default is disabled. |
| `NOTIFICATION_EMAIL_FROM` | Verified Resend sender address. |
| `RESEND_API_KEY` | Existing server-side Resend credential. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Standards-based browser push configuration; subject should be a real `mailto:` contact or HTTPS URL. Only the public key reaches the browser. |
| `JWT_SECRET` | Existing authentication/signing secret; also derives encryption for frozen email retry payloads. Rotating it invalidates scoped links and makes old frozen payloads unreadable. Drain or cancel old queued jobs before rotation. |
| `MONGODB_URI`, `CORS_ORIGINS` | Existing database and exact storefront/admin API access configuration. |

Generate VAPID keys once in a trusted terminal and put the private key in the server/worker secret store:

```powershell
cd backend
npm.cmd exec -- web-push generate-vapid-keys
```

For Resend, verify the sender domain in its dashboard and publish the exact SPF and DKIM DNS records it supplies; use the domain's intended DMARC policy. Do not invent DNS values or place secrets in `VITE_*`. The existing templates remain editable in **Email Templates**. Existing welcome/order/shipping/cancellation/return/refund designs are reused. A new **Notification Update** entry supplies the branded layout for the additional event types; it does not overwrite the existing designs.

Without provider configuration, jobs record `disabled`, rather than claiming a message was sent. There is no fake live transport. Tests inject safe transports or intercept Resend/Web Push locally. Configure providers before enabling rollout; disabled historical jobs are not silently replayed when a credential appears.

## Event and delivery behavior

- `outbox.js` embeds safe event envelopes in the same `save`, `updateOne` or `findOneAndUpdate` that commits a supported business change. The worker copies them to a uniquely keyed event collection, then removes acknowledged envelopes. Concurrent draining/expansion is idempotent. Outboxes are excluded from customer serialization. No account codes, reset links, free-form complaints or provider payloads enter event/attempt logs.
- Orders emit separate creation and verified payment events. Pending prepaid creation uses a neutral receipt update; the saved Order Confirmation email is used after verified payment. AWB/pickup booking uses preparation copy, while courier collection is dispatch. Repeated scans of the same in-transit state do not create messages. Refund completion requires the persisted completed refund state and a positive amount.
- Return request, approval, rejection, pickup, receipt, inspection and settlement derive from the existing return evidence. External rejection copy is generic. Internal Critical Return/Investigation/Lost Return/Claim states remain admin-only. Customer order APIs still use the existing safe return serializer.
- Stock alerts follow size-option crossings into 1–10 or zero stock. A reconciliation pass covers native inventory writes that do not invoke Mongoose middleware. Saved SKU wishlist membership and current stock/price are checked again before optional delivery.
- Admin recipients are owners and staff with the existing operation permission (`/orders`, `/list`, `/return-requests`, `/tickets`, `/reviews`, `/`). Permissions are checked at expansion, delivery, feed/read requests and destination APIs. No new record-scope field is invented; the repository's existing scope is used.
- Due jobs are claimed with an atomic lease. Transient failures retry up to three total attempts with 1- and 4-minute backoffs. Permanent failures stop immediately. Web Push 404/410 disables the subscription. Eligible transactional email fallback uses the same uniquely keyed email job, so it cannot add a second email.
- Provider success is **accepted**, not confirmed delivery. Delivery attempts contain timestamps and sanitized codes. Frozen email payloads are encrypted and excluded from normal queries so template changes do not break Resend idempotency on retries. Browser push uses stable topic/tag identifiers; Web Push has no provider idempotency guarantee, so rare transport replays replace the same visible notification rather than creating distinct history entries.
- Feeds poll every 30 seconds while visible, paginate with a scoped cursor and support read/all-read. An accepted push also tells open app windows to refresh immediately. Admin category filters affect the displayed history without silencing other categories. When enabled, the navbar plays sound for every new admin notification type after user interaction; initial unread history and repeated refreshes stay quiet. Saving preferences updates the navbar sound setting immediately. Settings includes a Test sound button. Audio is unlocked during a user gesture; background push requests normal notification sound, subject to browser/device mute and Focus settings.
- Customer marketing and engagement email/push default to enabled, while explicit saved choices remain authoritative. Preference changes record their evidence atomically and also write to an audit collection; using defaults does not fabricate a customer consent action. Category channel switches and device opt-out are rechecked immediately before provider I/O. Signed email unsubscribe opens a confirmation form; visiting the URL alone does not unsubscribe through mail scanners.
- Optional push defaults to quiet hours 21:00–09:00 in the saved timezone. The two-delivery allowance is atomic across push/email/devices and uses the store timezone so changing a user timezone cannot reset the budget. Quiet deferral and allowance limits do not consume provider retries.
- Cart reminders run at 1h/24h from the last observed cart revision (first observation establishes the baseline for preexisting carts). Completed checkout, emptied/changed/unavailable cart, removed wishlist variant, reviewed order, changed/expired/redeemed coupon or withdrawn consent cancels stale optional sends. Review reminders occur 5–7 days after verified delivery. Coupon reminders reuse checkout coupon eligibility against current available cart lines, including SKU, membership, usage and minimum restrictions.
- The return-threshold check runs once per configured local day, measured from confirmed collection: 10-day critical and 50-day lost events are unique per return. Receipt/resolution cancels pending threshold deliveries. Late receipt uses the existing actor/timestamp/history and adds an admin recovery notification. This worker never issues a refund.
- The digest runs once in the local 09:00 hour and summarizes the preceding 24 hours. Confirmed revenue explicitly excludes unverified COD collections. Keep a worker running during that hour.
- Existing **Email Marketing** sends now queue campaigns when notifications are enabled. All/luxe/new/specific segmentation is retained; new Notification API campaigns support sale/new-collection and all/luxe/regular segments. Repeated expansion deduplicates each recipient/channel/device. Admin Notifications → Campaigns reports provider-accepted sends and scoped link clicks. Email opens are not fabricated or tracked.

## Additive storage and changed files

`backend/notifications/models.js` adds `NotificationEvent`, `Notification`, `NotificationDelivery`, `NotificationPushSubscription`, `NotificationPreference`, `NotificationConsent`, `NotificationBudget`, `NotificationCampaign`, and `NotificationClock`. Indexes cover unique recipient/audience/event/channel/subscription, feed ordering/unread counts, due deliveries, endpoints, preferences and budget expiry. Existing user/order/product/ticket/review schemas gain optional hidden `notificationOutbox` and `notificationRevision` fields. The prior revision deduplicates concurrent writes while retaining later threshold crossings and different SKU events. Existing business data needs no backfill; historical transactions are not mass-notified.

Implementation files:

- `backend/notifications/{outbox,events,models,policy,transport,worker,schedule,routes,indexes,cli}.js`.
- Existing `backend/{server.js,package.json,package-lock.json,.env.example}`, five source models, `middleware/adminAuth.js`, `controllers/{orderController,adminController}.js`, `utils/{orderNotifications,sendEmail,sendTemplateEmail,emailTemplates}.js`. The existing email helper now initializes Resend lazily and returns a failed-send result if credentials are missing; this permits bell-only startup without falsely claiming an OTP was sent.
- `shared/{notifications.js,notificationClient.js,notificationRegistration.js,notificationSound.js,NotificationPermission.js,NotificationCenter.js,notifications.css,emailTemplates.js}`.
- `frontend/src/{App.jsx,Pages/Profile.jsx,components/Navbar.jsx,components/NotificationCenter.jsx,store/authStore.js}`.
- `admin/src/{App.jsx,components/Navbar.jsx,components/Sidebar.jsx,components/NotificationCenter.jsx,components/UnreadCountBadge.jsx,components/UnreadTicketBadge.jsx,hooks/useTicketNotifications.js,pages/Orders.jsx,pages/ReturnRequests.jsx,pages/Tickets.jsx}`.
- Both apps' `index.html`, `vercel.json`, `public/{notification-sw.js,manifest.webmanifest,notification-icon.svg}`. Service workers only handle push/session/click events and do not intercept fetches or replace application caching.
- `backend/tests/{notifications,notification-service-worker,notification-indexes}.test.js`, `frontend/playwright.notifications.config.mjs`, `frontend/tests/browser/notifications.spec.mjs`, this runbook.

## Verification commands

```powershell
npm.cmd --prefix backend run test:notifications
cd backend
node --test tests/security.test.js tests/transactional-emails.test.js tests/email-templates.test.js tests/cod-payouts.test.js tests/cancellations.test.js
cd ../frontend
npm.cmd exec -- playwright test --config playwright.notifications.config.mjs --reporter=line
npm.cmd exec -- playwright test --config playwright.order-aftercare.config.mjs --reporter=line
npm.cmd exec -- playwright test --config playwright.email-templates.config.mjs --reporter=line
node node_modules/vite/bin/vite.js build --outDir .security-build/notifications --logLevel error
cd ../admin
node node_modules/vite/bin/vite.js build --outDir .security-build/notifications --logLevel error
```

Verification passed: 119 backend checks (27 new notification/service-worker checks and 92 existing regression checks); 28 browser checks (5 customer/admin notification, 18 order-aftercare, 5 email-editor); targeted lint; both production builds. All provider calls were intercepted or disabled; databases were disposable. The existing admin `App.jsx` fast-refresh warning (it exports shared constants as well as a component) remains unrelated to notification behavior.

The scoped index-migration fix also passed all 30 checks in `npm.cmd --prefix backend run test:notifications`, including the real CLI with duplicate legacy data, repeat execution, preserved records/indexes, and correctly rejected duplicate notification identities.

The all-admin-notification sound update passed 10 browser checks, including actual browser AudioContext playback, every alert type, immediate preference changes, category filtering, duplicate suppression and blocked audio recovery; 4 service-worker checks; targeted lint; and both production builds. These checks do not verify physical device volume or native OS popup sound.

The automatic permission flow passed 19 notification browser checks and both production builds. Permission decisions and push registration were simulated to cover first-click prompts on both origins, guests allowing before sign-in, automatic account attachment, blocked/dismissed prompts, coalesced requests, and device opt-out during registration. Targeted shared/component lint passed; the admin App retains its existing fast-refresh warning, and frontend App has a preexisting unused typography state lint error.

The sidebar activity badges passed 34 backend notification checks, 23 browser checks, targeted lint, and both production builds, covering full-history counts, query-string destinations, category/pagination independence, account and permission isolation, page acknowledgements, later arrivals, live push refresh, retained ticket message counts, search, collapsed navigation, and mobile staff navigation. Browser APIs were mocked and backend databases were disposable; these tests send no real notifications. The existing admin App fast-refresh warning remains.

The simplified customer history and enabled defaults passed 36 backend notification checks, 23 browser checks, targeted lint, and both production builds. Coverage includes delivery without a preference record, partial settings and legacy opt-outs, unsubscribe without prior settings, retained admin settings, automatic browser registration, and bell placement beside Help at 1280, 390, and 320 pixels. Default quiet-hour handling accepts a missing preference record. Provider calls were mocked, databases were disposable, and no real notifications were sent.

Explicit defaults for every category and admin sound passed 37 backend notification checks and 23 browser checks. Every catalog event's supported channels are checked against both the preferences API and delivery policy; partial admin settings retain default sound, and saved sound/category opt-outs remain respected. Admin category controls start checked. These tests use disposable databases and mocked providers and send no real notifications.

Registration recovery passed 39 backend notification checks, 28 browser checks, targeted shared lint, and both production builds. New coverage includes permission enabled through browser site controls without reloading, focus fallback without permission-change events, a visible retry after a failed registration, automatic retry followed by a stable connection, preserved customer device opt-out, and production storefront origin aliases with rejected lookalikes/header mismatches/admin crossover. Provider calls were mocked and databases were disposable. The live customer account still had no registered push device during the final read-only check; the code changes require backend and app deployment before retesting that browser.

After the customer device registered, the initial manual test pushes were provider-accepted but discarded by the customer worker because their `/notifications` destination was missing from its allowlist. A corrected test using the already-supported `/profile` destination was accepted and the user confirmed the Chrome popup appeared. The customer history destination is now allowed in shared validation and both identical push workers. Regression verification passed 40 backend notification checks, 3 focused customer browser checks, targeted lint, and both production builds, including history push display/click handling, navigation from the bell, and rejected lookalike destinations. Provider acceptance alone does not establish browser display; the corrected live test has explicit user confirmation. Both public production workers were subsequently verified serving the updated history allowlist with HTTP 200.

## Remaining configuration and device checks

- No real birthday field/promotion workflow exists, so birthday notifications are not scheduled. A catalog entry is reserved; adding a birthday workflow should use the existing coupon service and explicit consent rather than invent dates or coupons.
- No internal COD confirmation pending/completed workflow exists. No COD confirmation notification is fabricated.
- No structured persisted missed-pickup, courier-delay or incident-monitor source exists. Those integrations remain inactive. Wire a real verified monitoring/courier source to the durable event catalog before enabling them. No automatic outage emails are inferred from failed customer requests.
- Payment-failure notifications require a persisted payment failure. Rejected authentication/signature checks or unrecorded gateway/browser errors do not manufacture a payment-failed event. Existing verified payment success handlers are integrated.
- Email delivery/open webhooks are not configured in this repository. Reports distinguish provider acceptance from confirmed delivery; scoped action clicks are recorded. Native inbox delivery and real recipient behavior were not verified.
- Test actual installed Safari/iOS, Android Chrome, desktop browsers, denied permissions, VAPID configuration and sender-domain DNS on staging devices before rollout. Home Screen manifests/hints are provided. A headless browser and isolated service-worker tests cannot verify OS push delivery.
- For long retry outages, Resend's provider idempotency retention is finite. Database leases/unique jobs and stable encrypted payloads minimize repeats; no exactly-once guarantee is claimed after an ambiguous provider acceptance and a prolonged process outage. See the [Resend idempotency documentation](https://resend.com/changelog/idempotency-keys) and [Web Push library reference](https://github.com/web-push-libs/web-push).

## Short staging smoke test

1. Configure the isolated database, worker and test-only sender/device settings. Choose Enable in the storefront permission card after interaction; admin can also use Settings to retry. Sign in to the storefront with a test buyer and to the admin origin with an authorized test owner; granted devices attach automatically. Verify customer history shows offer controls without exposing server configuration and defaults enable unsaved channels while existing opt-outs remain respected.
2. Place a test COD order (or complete a sandbox verified prepaid payment). Within one worker tick, confirm customer History contains the order update and the owner sees **New order** with an incremented unread count. Confirm the push opens the buyer's own order or the authorized admin order record. Confirm a configured email job is accepted once.
3. Repeat the same verified payment/courier webhook. Confirm no extra history entry or email job. Mark the customer update read and verify the admin unread count stays independent.
4. Log out, then sign in as a different buyer on that browser. Verify the prior session's displayed push is cleared and old-account pushes are suppressed. Withdraw optional email consent while a reminder is queued and confirm it cancels at send time.
