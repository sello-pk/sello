# Integrated Admin: dealer review, plans and payments

## Follow-up patch — current checkout

This section describes the current follow-up changes in this checkout. The older verification counts below are historical results from the earlier integration pass; they are not fresh results for this patch. Database-backed, owner-run QA, production and real payment checks are **NOT RUN** here.

Pure unit tests for RBAC, Admin summaries, plan counts, Stripe state, legacy subscriptions and Auction Membership were run: **32 passed, 0 failed, 0 skipped**. The relevant server JavaScript syntax checks passed. Targeted lint on the changed client files has 0 current diagnostics; the focused comparison for `SubscriptionManagement.jsx`, `Payments.jsx`, and `BusinessMembershipPanel.jsx` previously found 1 baseline diagnostic, 0 current diagnostics, and 0 new diagnostics. The full backend suite, owner verification script, database checks, client build and browser walkthrough were not run for this follow-up.

### CEO summary

Dealer staff now get dealer-specific read and decision controls in Dealer Management, while plan pricing, payment records and paid activation release remain with finance permissions. The page summarizes verification, membership, payment and access with one next step, and Settings shows each business plan’s benefits and current member count. Recurring Stripe subscriptions remain off by default until the server explicitly enables them; old recurring records without a Stripe reference are reported for manual review.

### Added behavior-change register

| Change | Behavior | Coverage / limits |
| --- | --- | --- |
| Dealer verification RBAC | `viewDealers` reads verification; `approveDealers` decides verification and feature access; `managePayments` retains plan, price, membership term, payment and activation-release actions. Scoped Admin roles no longer inherit full access merely because `role=admin`. | Pure role/permission matrix tests; DB route suite NOT RUN |
| Recurring checkout switch | `ENABLE_RECURRING_SUBSCRIPTIONS` defaults to `false`; client hides the recurring option and the server rejects a recurring checkout while disabled. One-time paid checkout remains subject to the existing payment master switch and verified fulfillment. | Pure policy and mocked Stripe tests; live Stripe and database tests NOT RUN |
| Stripe subscription lifecycle | Checkout completion persists the optional Stripe subscription ID. Cancellation schedules `cancel_at_period_end`; old records with no ID receive a clear instruction to cancel in Stripe. Subscription and invoice events update renewal/payment state idempotently. | Pure state tests and mock Stripe call assertion; webhook integration NOT RUN |
| Missing Stripe references | Payments → Subscription Management shows a read-only list of auto-renewing records without a stored Stripe ID. It never displays a stored Stripe ID. | Pure report projection test; database report NOT RUN |
| Dealer clarity | Dealer list and detail show status chips and a next step from one tested pure summary. Settings shows configured plan grants and counts currently active members. | Pure summary/count tests; browser screenshots were not regenerated |
| Legacy paid purchase | `/billing/purchase` and `/subscriptions/purchase` continue to return 409 `PAYMENT_VERIFICATION_REQUIRED` for paid plans; free plan behavior is unchanged. | Existing integration test is historical; database suite NOT RUN in this follow-up |
| Shared payment switch | New paid checkout remains blocked by the existing platform payment switch across products; recurring opt-in does not bypass it. | Existing integration coverage is historical; database suite NOT RUN here |
| Business approval | Document approval also updates dealer registration verification. It grants no Blue Tick/badge and does not mark payment received. | Existing integration coverage is historical; database suite NOT RUN here |
| Garage access | Garage membership allows inspection use only and does not grant auctions. | Existing pure/integration coverage is historical; database suite NOT RUN here |
| Payments aggregation | Unified ledger uses MongoDB `$unionWith`; supported server versions must be MongoDB 4.4 or newer. | No version matrix was run in this follow-up |
| Old Admin URLs | `/admin/business-membership` redirects to `/admin/dealers?tab=verification`, and `/admin/auction-membership` redirects to `/admin/settings?tab=memberships&view=auction`. | Route code inspected; browser redirect check NOT RUN here |
| Admin legacy-subscription cancellation | Admin cancellation schedules Stripe cancellation at period end when an ID is stored. Missing IDs return an audited manual cancellation instruction; Stripe errors leave local state untouched; repeated calls do not repeat the Stripe request. Replacing an Admin-managed plan also stops existing Stripe renewal first. | Pure tests with mocked Stripe SDK; database route and Stripe webhook checks NOT RUN |
| Auction Membership refund/dispute | Membership is recomputed from remaining paid, fulfilled, undisputed terms. A remaining term covering now keeps access; the end date becomes the latest remaining valid paid end. | Pure tests cover single, overlapping, sequential, disputed and repeated adjustment cases; transactional DB test NOT RUN |
| Auction Settings RBAC | `managePayments` is the shared route and UI permission. Roles without it do not see the tab; direct navigation shows a read-only message. | Role/permission matrix tests; browser route behavior NOT RUN |
| Future Auction Membership term | Client state now checks both start and end dates and shows “Starts on” before the term begins. | Pure client-state tests; browser display NOT RUN |

Admin task guide: [docs/admin-guide.md](../../docs/admin-guide.md). Current release notes and rollback steps are in [admin-management-integration.md](admin-management-integration.md).

Audit details and remaining verification gaps: [docs/admin-subscription-audit.md](../../docs/admin-subscription-audit.md). The guide now embeds six copied screenshots under `docs/admin-guide/images/`; no other `qa-evidence` files are included. A PDF export was not generated because no PDF renderer is available in this session.

Draft for review and staging only. No push, PR creation, deployment, production connection, or production data change was performed in this pass.

## Branch and scope

- Head: `release/admin-integration` (7 commits ahead of `origin/main` `4dde97b` before the final handoff checkpoint commits; 0 behind).
- Base: `origin/main` at `4dde97b`.
- Scope: verification and handoff for the Admin consolidation already committed on this branch. No new features or redesigns were added in this pass.

## Plain-language summary for the CEO

Admin work now lives in three connected places instead of several overlapping screens:

- **Dealer Management** (`/admin/dealers`) is the one queue for dealers and garages. Review business documents once, see the membership summary and payment, and control feature access and overrides.
- **Settings → Plans & Memberships** (`/admin/settings?tab=memberships`) holds every plan and package: business plans, business memberships, auction memberships, legacy listing packages and featured packages.
- **Payments** (`/admin/payments`) shows all transaction sources in one list, including wallets, deposits, refunds, legacy payment records and provider withdrawals.
- **Inspection Marketplace** (`/admin/inspection-marketplace`) keeps providers, availability, bookings and reports.

Old Admin URLs still work: `/admin/business-membership` redirects to Dealer Management verification (preserving query), `/admin/auction-membership` redirects to Settings → Auction memberships, and the old inspection Withdrawals tab redirects to Payments → Provider withdrawals. Existing API URLs and historical records remain compatible. No data is migrated, merged destructively, deleted or re-priced; purchased terms, currencies and membership end dates are preserved.

## What changed

- Consolidated Admin navigation and screens (`AdminLayout`, `Dealers`, `Settings`, `Payments`, `BusinessMembershipAdmin`, `AuctionMembership`, `InspectionMarketplaceAdmin`, `InspectionProviderGaps`).
- Central read models for Dealer Management and Payments; single document approval synchronizes dealer registration verification transactionally; garage membership enables inspection services only.
- Central plan/package catalogue with validation, immutable package keys, audit logging and stale-edit protection.
- Strict inspection eligibility for new dealers while retaining legacy explicit access; garage provider provisioning and revocation enforcement.
- Master payment switch enforced on all new paid checkouts; verified payments still reconcile and fulfill.
- Paid legacy direct purchases now require verified checkout (409 `PAYMENT_VERIFICATION_REQUIRED`).
- Old-screen permissions retained in `rbacPolicy.js` and mapped to new screens; ordinary roles denied.

### Behavior-change register

| Change | After behavior | Test coverage | Notes / limits |
| --- | --- | --- | --- |
| Paid legacy direct purchases | `/billing/purchase` and `/subscriptions/purchase` return 409 `PAYMENT_VERIFICATION_REQUIRED` for paid plans; free plans still activate; paid clients use verified checkout | `central membership: legacy purchase aliases cannot activate paid plans from client payment references`; CEO connected workflow | Only client reference is the unused `usePurchaseSubscriptionMutation` import in `client/src/components/subscriptions/SubscriptionManagement.jsx` (`handlePurchase` uses `createSubscriptionCheckout`); no mobile app in repo |
| Payment master switch | New paid checkouts across business, auction, inspection booking, featured, listing/boost return 503 `PAYMENTS_DISABLED`; verified fulfillment continues | `central payment master blocks every new paid checkout without blocking verified fulfillment` | Existing `checkoutAvailable` flags include the switch |
| One business document approval | One explicit Dealer Management decision updates business verification and dealer registration verification transactionally; rejection/suspension/revocation clears registration verification | `central Dealer Management: one document approval activates a paid dealer and provisions a private provider`; `central document approval never verifies identity or invents a payment for an unpaid dealer` | Never grants personal identity/Blue Tick verification or invents a payment; garages also require submitted documents |
| Dealer Management directory | Includes dealers, garage owners, registration applicants and suspended accounts; filters by kind/status; shows membership state and eligibility | `central business directory includes garages and suspended accounts; garage inspection revocation wins`; RBAC consolidation test | No records deleted or migrated |
| Garage inspection access | Garage membership enables inspection services only (not auctions); owner settings/bookings enforce membership, verification and Admin revocation | Same garage test; CEO garage workflow 1366/390 px | Garage keeps its account role; dealer auctions stay denied |
| Inspection provider provisioning | Eligible dealers and garages get one deterministic private profile; incomplete profiles stay private until valid setup; existing provider IDs/restrictions preserved | CEO dealer/garage walkthrough 1366/390 px; provisioning unit tests; provider-gap report `kind=dealer\|garage` | Existing providers never overwritten |
| Strict inspection eligibility | New dealers with `membershipEligibilityRequired` cannot use a listing package as Business Membership; older listing subscriptions without that flag still honored | `inspection eligibility projections retain the new-dealer gate while honoring older listing subscriptions`; `new dealer registrations cannot use a listing package instead of Business Membership`; `legacy manual auction approvals and legacy inspection subscriptions are independent allows` | Legacy manual approvals remain independent allows |
| Listing package edits | Key rename returns 409; only editable catalogue fields applied; invalid price/duration return 400; edits audit-logged; subscriptions paginate; cancellation preserves purchased terms | `central listing packages validate edits, paginate subscriptions and preserve terms on cancellation`; `admin-platform-settings-plan-edit-updates-client`; stale-plan delayed-response regression | Existing package keys immutable; display names editable |
| Central Payments ledger | Read-only aggregation over `PaymentOrder`, wallet, deposit, refund, token, escrow and legacy `paymentHistory` records with original currencies, pagination, totals and private fields removed | `central Payments projects all ledgers with exact totals, stable pagination, original currencies and no private fields`; CEO payment record cross-check | Uses `$unionWith`; production MongoDB must be 4.4+. No dedicated version test; functional coverage only on local MongoDB 7.0.48. Related ledger rows may describe the same money movement and must not be summed as revenue |
| Admin route consolidation | `/admin/business-membership` → `/admin/dealers?tab=verification` (query preserved); `/admin/auction-membership` → `/admin/settings?tab=memberships&view=auction`; inspection `section=withdrawals` → `/admin/payments?tab=provider-withdrawals` | Screenshot pack redirect checks; `Admin consolidation retains old-screen permissions and denies every ordinary role` | Old API URLs remain valid; old-screen permissions mapped; ordinary roles denied |
| Membership suspension / reactivation | Suspension locks both features and hides public service; reactivation restores eligibility without extending purchased term | CEO dealer/garage walkthrough cross-checks; `Verified Business requires approval and a current enabled term` | Existing activation holds and complimentary grants remain explicit Admin actions |

## Verification

- Backend full suite: **229/229 passing**, zero failures, cancellations or skips (`SELLO_INCIDENT_BROWSER=true`, `SELLO_TERMS_BROWSER=true`, `SELLO_TEST_BUILT_CLIENT=true`, `node --experimental-test-module-mocks --test --test-force-exit --test-concurrency=1 tests/*.test.js`). A prior full-suite attempt surfaced a timing flake in the pre-existing 390 px Retry-After browser case; its test `Retry-After` fixture was widened from 2 to 5 seconds without changing the assertion that the retry stays disabled until the real deadline, and the final rerun passed.
- Sandbox client build: **PASS**, `node scripts/build-sandbox-qa.mjs` with `NODE_OPTIONS=--max-old-space-size=4096`; 4,126 modules transformed in 1m 28s.
- Client lint vs `origin/main`: 114 errors / 46 warnings before → 99 errors / 46 warnings after, **zero new diagnostics**.
- CEO recorded walk-through (1366 px and 390 px, one dealer and one garage): **PASS** for all four workflows (registration → controlled signed membership payment → Dealer Management verification → membership summary → payment visibility → feature access/Admin override → plan edit → automatic provider creation → controlled signed booking/provider acceptance → suspension/reactivation). Each workflow recorded 33 database/API cross-checks, and fixture cleanup remaining was 0.
- CEO BEFORE/AFTER screenshot pack: **PASS**, 0 failures. 85 paired comparisons (46 unchanged Admin, 17 intentionally changed Admin, 22 public) plus 2 business-detail captures = 87 raw images per side. All 3 legacy redirect checks passed. Public and unchanged Admin content text matched, except `settings-general` and `settings-roles` where the only text difference is the intentional new `Plans & Memberships` tab. Residual pixels on unchanged public pages were localized to the animated homepage carousel/animations and the 1366 px animated site header; public page source files were not modified on this branch.
- Legacy listing subscriptions, boost credits, wallet, deposits, refunds and historical payment records remain covered by the central listing-package, Payments-ledger, legacy-purchase and browser tests; the behavior comparison logged 31/31 passing after versus 29/31 before (the two before failures were defect-reproduction cases). No application records were deleted or migrated.
- Database guard: only local Docker `sello_test` (`partner-qa`, `127.0.0.1:27151`); no production database, real gateway, email, SMS or Cloudinary delivery used. Controlled fixtures only for Safepay SDK/hosted response and Cloudinary upload, labelled in evidence. Final cleanup check found zero remaining incident markers.

Evidence paths (git-ignored):

- CEO pack: `qa-evidence/ceo-pack/index.html`, `qa-evidence/ceo-pack/README.md`, `qa-evidence/ceo-pack/comparisons.json`, raw images in `qa-evidence/ceo-pack/before/` and `qa-evidence/ceo-pack/after/`.
- Final recorded walk-through: `qa-evidence/ceo-pack/incident_fa477c60fb34/` (videos, traces, screenshots, `results.json`, `environment.json`); earlier separate 1366/390 evidence is retained in `qa-evidence/ceo-pack/incident_3496526596a1/` and `incident_daf0d9608f4a/`.
- Final gate logs: `qa-evidence/ceo-pack/full-suite-final.log`, `qa-evidence/ceo-pack/build-final.log`, `qa-evidence/ceo-pack/lint-comparison.json`.
- Prior admin-integration evidence: `qa-evidence/admin-integration/index.html`, `results.json`, full-suite/build/lint logs.
- Release runbook and behavior-change register: `server/docs/admin-management-integration.md`.

## Deployment order, smoke test and rollback

1. Take and verify a restorable production database snapshot. Retain the previous API and client release artifacts. Confirm MongoDB replica set and `$unionWith` support (MongoDB 4.4+).
2. Deploy the API first, then the matching client assets. Existing clients keep their API contracts except the intentional paid legacy direct-purchase 409.
3. Run the provider-gap dry run for dealers and garages; review IDs before applying any batch.
4. Staging smoke: real document upload, business review, sandbox payment, membership activation, service setup, booking, report/PDF, refund-review permissions, old URL redirects, legacy 409 without subscription/payment-history/boost-credit changes, and ordinary-role denial.
5. Rollout flags: no new flag. Existing settings (`paymentSystemEnabled`, `businessMembershipSafepayEnabled`, `AUCTION_PAID_MEMBERSHIP_REQUIRED`, `INSPECTION_BUSINESS_MEMBERSHIP_REQUIRED`, `FREE_MEMBERSHIP_EMAIL`) keep their meaning; leave live Safepay credentials/`SAFEPAY_LIVE_ENABLED` off unless separately approved.
6. Rollback: roll back matching API and client assets together. No destructive schema migration needs reversal. Preserve payment/audit records and reconcile verified payments received during deployment; never re-run or manufacture charges. If the previous release permits unverified paid legacy purchases, keep that endpoint blocked until the security fix is retained.

## NOT VERIFIED

- Real Safepay sandbox/production checkout, webhook delivery and hosted-page behaviour (no approved `REAL_HTTPS_HOST`/sandbox credential confirmation); local signed fixtures and controlled SDK/hosted response are not gateway certification.
- Real Cloudinary storage delivery, real bank transfers/refunds/payouts, live Google OAuth, real email/SMS.
- Production replica set, restorable backup, production configuration/indexes, production 8-offer catalogue and `FREE_MEMBERSHIP_EMAIL` confirmation.
- Production-scale Payments aggregation performance and a dedicated MongoDB 4.4/5.0/6.0 `$unionWith` compatibility test (functional coverage on local MongoDB 7.0.48 only).
- Affected production account state after deployment.

## GO / NO-GO

- **Staging: GO**, subject to completing the controlled staging smoke checklist above.
- **Production: NO-GO for production rollout from this pass alone** until staging smoke, real Safepay sandbox delivery, production backup/replica-set/configuration verification and production-scale Payments check are completed and approved.

## Commands for the user (not run in this pass)

```powershell
# Push the branch
git push -u origin release/admin-integration

# Create a draft PR using this file as the description
gh pr create --draft --base main --head release/admin-integration --title "Integrated Admin: dealer review, plans and payments" --body-file server/docs/admin-integration-pr.md
```

## Owner-run final verification

Run `scripts/qa/run-final-verification.ps1` from the repository root in Windows PowerShell 5+. It requires the approved local `sello-mongo-test` container and only connects to `sello_test` on replica set `partner-qa` at `127.0.0.1:27151`. It captures backend, client build, lint comparison and secret scan logs in ignored `qa-evidence/final/`. This script does not replace staging smoke or external service checks.

This handoff pass did not run database-backed verification because the current session could not reach Docker or the local Mongo endpoint. Current backend, database and connected walkthrough results are **NOT RUN**; previous PASS records are historical evidence only. Real Safepay, Cloudinary, live Google and production checks remain NOT VERIFIED.

Retry-After history correction: the 2-to-5-second fixture adjustment is present in `4dde97b` (`fix(auth): isolate endpoint cooldowns and restore dashboard retries`). That commit also includes production client/server authentication changes; it did **not** touch only the test file. `git show --stat 4dde97b` reports six files changed: `RouteGuards.jsx`, `api.js`, `authRequestPolicy.js`, `server/app.js`, `localCheckoutSetup.test.js`, and `productionIncidents.integration.test.js` (345 insertions, 104 deletions).

Exact Retry-After commit stat inspected with `git show --stat 4dde97b`:

```text
4dde97b fix(auth): isolate endpoint cooldowns and restore dashboard retries
 client/src/components/shared/RouteGuards.jsx       |  85 ++++++------
 client/src/redux/services/api.js                   |  79 ++++-------
 client/src/utils/authRequestPolicy.js              |  65 ++++++++++
 server/app.js                                      |   2 +
 server/tests/localCheckoutSetup.test.js            |  74 ++++++++++-
 server/tests/productionIncidents.integration.test.js | 144 ++++++++++++++++++++-
 6 files changed, 345 insertions(+), 104 deletions(-)
```
