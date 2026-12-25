# Integrated Admin management

## Current follow-up patch

The task-based operator walkthrough is [docs/admin-guide.md](../../docs/admin-guide.md). This follow-up keeps recurring renewals disabled by default (`ENABLE_RECURRING_SUBSCRIPTIONS=false`) until Stripe configuration and staging lifecycle checks are complete. The Admin missing-reference list is informational; an older subscription with no saved Stripe subscription ID must be cancelled in Stripe by its owner.

The database-backed owner verification script is `scripts/qa/run-final-verification.ps1`. In this session it is **NOT RUN** because the session cannot reach Docker or the test database. Only pure unit tests and syntax/lint checks are to be reported as run; do not infer an end-to-end pass from historical results later in this runbook.

Follow-up checks actually run: 19 pure unit tests passed, 0 failed and 0 skipped; changed server modules passed `node --check`; targeted lint for the three requested client files had 0 diagnostics versus 1 baseline warning and 0 new diagnostics. Full backend, database, build, browser, live Stripe, production and owner-script checks are **NOT RUN**.

### Current behavior-change register

- Paid legacy `/billing/purchase` and `/subscriptions/purchase` requests still return 409 `PAYMENT_VERIFICATION_REQUIRED`; no paid plan becomes free.
- The shared payment master switch still blocks new paid checkout across products. `ENABLE_RECURRING_SUBSCRIPTIONS` is an additional opt-in gate and defaults off.
- A single business document approval also sets dealer registration verification. It does not add an identity Blue Tick or mark a payment received.
- Garage membership enables inspection access only; garage membership does not enable auction access.
- Unified Payments uses `$unionWith` and requires MongoDB 4.4+.
- `/admin/business-membership` redirects to Dealer Management verification; `/admin/auction-membership` redirects to Settings → Plans & Memberships.
- Dealer verification reads and decisions use `viewDealers` and `approveDealers`; plan, price, membership-term, payment and activation-release controls stay behind `managePayments`.
- Owner cancellation schedules Stripe cancellation at period end when a Stripe subscription ID is present. Missing IDs return an instruction to cancel in Stripe and appear in a read-only Admin review list.

### Deploy order and smoke test

1. Take and verify a restorable database snapshot. Keep the prior API and client artifacts available for rollback.
2. Deploy the API first. Keep recurring subscriptions disabled by default; verify database compatibility and payment-provider configuration without logging secrets.
3. Deploy the client after the API is healthy.
4. In staging, review one dealer application, verify a paid order remains unactivated until its explicit release, confirm a garage has inspection access without auctions, inspect a refund record, and check provider setup and booking.
5. Confirm a legacy paid purchase returns 409 without changing the subscription or credits. Confirm recurring checkout is hidden and rejected while the flag is false. With a Stripe mock in unit tests only, verify cancellation requests `cancel_at_period_end`; do not make a real Stripe call as part of this QA pass.
6. Enable recurring subscriptions only after the owner has confirmed Stripe webhook delivery and support handling for older subscriptions with no stored Stripe ID.

### Rollback

Roll back the API and client as a matched pair after taking a fresh snapshot of the current state. Set `ENABLE_RECURRING_SUBSCRIPTIONS=false` first if a lifecycle defect appears, then restore the previous API and client artifacts. Preserve transaction and audit records; do not reverse verified payments or re-run checkout as part of rollback.

## Canonical screens

| Responsibility | Destination |
| --- | --- |
| Dealer/garage directory, documents, business approval and feature overrides | `/admin/dealers`, Verification & access tab |
| Business plans and membership terms, legacy listing packages, auction memberships, featured packages | `/admin/settings?tab=memberships` |
| All transaction sources, awaiting activation, inspection refund review and provider withdrawals | `/admin/payments` |
| Service setup, availability, bookings and inspection reports | `/admin/inspection-marketplace` |

Old Business Membership and Auction Membership Admin URLs redirect into these screens. Existing API URLs and historical records remain compatible. The sidebar's pending-business badge belongs to Dealer Management.

## Data and permissions

- User accounts remain the identity source. BusinessMembership remains the business verification/term source. One explicit Admin document approval synchronizes dealer registration verification transactionally; it does not change personal Blue Tick verification or mark a payment received.
- New memberships activate through existing idempotent fulfillment after verified payment and business approval. Existing activation holds remain explicit Admin actions in Settings. No holds are bulk-cleared.
- Dealer eligibility remains shared. Existing explicit legacy access is retained; a new dealer's listing package does not substitute for Business Membership. Garage membership enables inspection services, without automatically granting dealer auction privileges or changing account role.
- Eligible garages and dealers receive private, incomplete provider profiles. Address, hours and valid paid services must be completed before publication. Garage owner tools enforce membership/verification and Admin revocation.
- Authorized complimentary business terms still require Admin action and the configured free dealer email. The existing free listing tier does not grant Business Membership.
- The financial list is a read-only aggregation over PaymentOrder, legacy user payment history, wallet, deposit, refund, token and escrow records. It preserves original currencies. Related financial records may represent the same money movement; do not add every ledger row as revenue.
- Original transaction snapshots and membership end dates are not rewritten by catalogue price edits. Listing package keys cannot be renamed; display names remain editable.
- Plan actions remain disabled during a save or catalogue refresh, so reopening an old row cannot overwrite the newly saved price or duration. Successful changes invalidate the existing Admin and dealer caches.
- Paid legacy direct-purchase requests now return 409 `PAYMENT_VERIFICATION_REQUIRED`; valid paid clients use the existing verified checkout flow. Client-supplied references cannot activate paid subscriptions.
- The existing payment master switch blocks new paid gateway checkouts across products. Verified payments still reconcile and fulfill while new checkouts are paused.
- Inspection refund and payout controls are reused in Payments. Recording an external refund only requests independent review; a different Admin must verify it. It does not transfer funds.
- No production data migration, currency conversion or automatic legacy backfill is performed. Existing backend Admin authorization remains in place; existing membership staff can reach the canonical Dealer Management and Settings screens.

## Behavior-change register

| Change | Before | After | Test coverage | Limits / notes |
| --- | --- | --- | --- | --- |
| Paid legacy direct purchases | `/billing/purchase` and `/subscriptions/purchase` activated a paid listing plan from a client-supplied `transactionId` | Paid plans return 409 `PAYMENT_VERIFICATION_REQUIRED`; free plans still activate; paid clients use verified checkout | `central membership: legacy purchase aliases cannot activate paid plans from client payment references`; CEO connected workflow uses the verified checkout path | Only client call site is the unused `usePurchaseSubscriptionMutation` import in `client/src/components/subscriptions/SubscriptionManagement.jsx`; `handlePurchase` uses `createSubscriptionCheckout` (`client/src/redux/services/api.js:1581`). No mobile app exists in this repository. |
| Payment master switch | `paymentSystemEnabled` was not consistently enforced across products | Every new paid checkout (business, auction, inspection booking, featured, listing/boost) returns 503 `PAYMENTS_DISABLED`; verified payments still reconcile and fulfill | `central payment master blocks every new paid checkout without blocking verified fulfillment` | Existing `checkoutAvailable` flags now include the master switch. |
| One business document approval | Business verification and dealer registration verification could diverge; dealer approval required prior `dealerInfo.verified` | One explicit Admin verification decision in Dealer Management updates the business record and dealer registration verification transactionally; rejecting/suspending/revoking clears registration verification | `central Dealer Management: one document approval activates a paid dealer and provisions a private provider`; `central document approval never verifies identity or invents a payment for an unpaid dealer` | Never grants personal identity/Blue Tick verification and never marks an unpaid order paid. Garages now also require submitted business documents before approval. |
| Dealer Management directory | Listed non-suspended dealers only; garages were not managed here | Includes dealers, garage owners, registration applicants and suspended accounts; filters by kind/status; shows membership state and feature eligibility | `central business directory includes garages and suspended accounts; garage inspection revocation wins`; RBAC consolidation test | No records are deleted or migrated. |
| Garage inspection access | Garage accounts could not use inspection provider self-service; garage revocation was not enforced across owner tools | Garage membership enables inspection services only (not auctions); provider settings/bookings enforce membership, verification and Admin revocation | Same directory/garage test; CEO garage workflow at 1366/390 px; `O: public offers expose eight priced services with descriptions and still render legacy services` | Garage accounts keep their existing role (for example `individual`); dealer auctions stay denied. |
| Inspection provider provisioning | Only eligible dealers received a private provider profile | Eligible dealers and garages receive one deterministic private profile; incomplete profiles stay hidden until valid services/hours/address are saved; existing legacy provider IDs and restrictions are preserved | CEO dealer/garage walkthrough at 1366/390 px; `dealerInspectionProvisioning` unit tests; provider-gap report supports `kind=dealer|garage` | Existing provider profiles are never overwritten by provisioning. |
| Strict inspection eligibility for new dealers | Listing subscription alone could pass the inspection projection for a new dealer | `dealerInfo.membershipEligibilityRequired` new dealers cannot use a listing package as Business Membership; older listing subscriptions without that flag are still honored | `inspection eligibility projections retain the new-dealer gate while honoring older listing subscriptions`; `new dealer registrations cannot use a listing package instead of Business Membership`; `legacy manual auction approvals and legacy inspection subscriptions are independent allows` | Legacy manual approvals remain independent allows. |
| Listing package edits | Plan update accepted arbitrary fields and could rename the package key; invalid prices/durations could be stored | Key rename returns 409; only editable catalogue fields are applied; negative price/invalid duration return 400; edits are audit-logged; subscriptions list paginates and preserves purchased terms on cancellation | `central listing packages validate edits, paginate subscriptions and preserve terms on cancellation`; `admin-platform-settings-plan-edit-updates-client` browser case; stale-plan delayed-response regression | Existing package keys are immutable; display names remain editable. |
| Central Payments ledger | Payments screen showed only selected payment sources | Read-only aggregation over `PaymentOrder`, wallet, deposit, refund, token, escrow and legacy `paymentHistory` records with original currencies, stable pagination, totals and private fields removed | `central Payments projects all ledgers with exact totals, stable pagination, original currencies and no private fields`; CEO payment record cross-check | Uses MongoDB aggregation `$unionWith`, so production MongoDB must be 4.4+. No dedicated MongoDB-version test; functional coverage only on local MongoDB 7.0.48. Related ledger rows can describe the same money movement and must not be summed as revenue. |
| Admin route consolidation | Separate Business Membership, Auction Membership and withdrawal screens | `/admin/business-membership` redirects to `/admin/dealers?tab=verification` (query preserved); `/admin/auction-membership` to `/admin/settings?tab=memberships&view=auction`; inspection `section=withdrawals` to `/admin/payments?tab=provider-withdrawals` | Screenshot pack redirect checks; `Admin consolidation retains old-screen permissions and denies every ordinary role` | Old API URLs remain valid. Old-screen permissions still map to the new screens; ordinary roles are denied. |
| Membership suspension / reactivation | Suspension was handled on the old screen | Suspension locks both features and hides the public service; reactivation restores eligibility without extending the purchased term | CEO dealer/garage walkthrough cross-checks; `Verified Business requires approval and a current enabled term` | Existing activation holds and complimentary grants remain explicit Admin actions. |

## Rollout and rollback

### Plain-language summary for CEO

Admin work is now in three connected places instead of several overlapping screens. Dealer Management is the one queue for dealers and garages: review their documents, see their membership, and control feature access. Settings holds all plans, packages and membership terms in one catalogue. Payments shows every payment source in one list, including wallets, deposits, refunds and provider withdrawals. Old links still open the new screens. No historical records, purchased prices, currencies or membership end dates are rewritten, and nothing is migrated or deleted.

### Deploy order

1. Take and verify a restorable production database snapshot. Retain the previous API and client release artifacts. Confirm MongoDB is a replica set and supports `$unionWith` (MongoDB 4.4+), which the new Payments list uses.
2. Deploy the API first, then the matching client assets. Existing clients keep their API contracts; the intentional exception is that paid legacy direct-purchase requests now require verified checkout and return 409 `PAYMENT_VERIFICATION_REQUIRED`.
3. Run the read-only provider-gap dry run for dealers and garages. Review IDs before explicitly applying a batch. Existing provider IDs and service setup are preserved; new profiles remain private.

### Rollout flags

No new feature flag is introduced. Existing settings keep their current meaning: `paymentSystemEnabled` (master switch for new paid checkouts across products; verified payments still reconcile and fulfill), `businessMembershipSafepayEnabled`, `AUCTION_PAID_MEMBERSHIP_REQUIRED`, `INSPECTION_BUSINESS_MEMBERSHIP_REQUIRED` and `FREE_MEMBERSHIP_EMAIL`. Leave live Safepay credentials and `SAFEPAY_LIVE_ENABLED` off unless separately approved; local/QA builds use sandbox mode only.

### Staging smoke test

1. Review Dealer Management pending counts and garage/suspended-account filters. Open the same business through verification, membership and payment links and compare statuses.
2. Smoke-test one real document upload on staging, business review, sandbox payment, membership activation, service setup, booking, report/PDF and refund-review permissions.
3. Verify ordinary users cannot call Admin APIs, old Admin URLs redirect, and a paid legacy `/billing/purchase` or `/subscriptions/purchase` request returns 409 without changing subscription, payment history or boost credits.
4. Check legacy members, historical USD records, PKR orders, wallets, deposits, boost credits and fixed purchased terms. Check that production has no test fixtures and that the previous dashboard Retry recovery still works.

### Rollback

Roll back the matching API and client assets together. No destructive schema migration requires reversal. Preserve payment and audit records and reconcile any verified payments received during deployment; never re-run or manufacture charges. If the previous release permits unverified paid legacy purchases, keep that purchase endpoint blocked until the security fix is retained.

## Verification boundaries

Local tests connect only to `sello_test` on the `partner-qa` replica set at `127.0.0.1:27151`. Test-created records carry exact run markers and cleanup is scoped to those markers. Browser payment rows and external-transfer references are explicitly controlled fixtures. The stale-plan regression delays a real API response without replacing its contents. Local results do not certify real Safepay delivery, real bank transfers/refunds, Cloudinary delivery, live Google OAuth, production configuration or production-scale query performance.

## Client-facing flow

The account applies and supplies business evidence. Admin reviews it once in Dealer Management. Approved verification and a verified paid order activate new Business Membership terms through the existing fulfillment service. Both dealer features then follow shared eligibility; provider setup must be complete before its services become public. Suspension, expiry, cancellation and explicit revocation remain enforced. Existing activation holds and authorized free grants still require their existing explicit Admin action.

Historical listing packages and auction products retain their own prices, currencies and purchased terms, but their editors now share the same Settings catalogue. This release centralizes management without merging or rewriting historical financial records.

## Local verification

- Baseline: 213/213 passing. Final handoff full backend suite (`SELLO_INCIDENT_BROWSER=true`, `SELLO_TERMS_BROWSER=true`, `SELLO_TEST_BUILT_CLIENT=true`, `node --experimental-test-module-mocks --test --test-force-exit --test-concurrency=1 tests/*.test.js`): 229/229 passing, zero failures, cancellations or skips. A prior full-suite attempt exposed a timing flake in the pre-existing `390: account-429-deadline-then-real-retry` case because its 2-second test `Retry-After` expired during slow paint; the fixture now uses 5 seconds and still asserts the disabled state before waiting for the real deadline and retrying. Final log: `qa-evidence/ceo-pack/full-suite-final.log`.
- Recorded CEO connected walk-through passed at 1366 px and 390 px for one dealer and one garage, including registration, controlled signed payment, Dealer Management verification, membership summary, payment visibility, feature access/override, plan edit, automatic private provider setup, controlled signed booking, provider acceptance and suspension/reactivation. Each workflow recorded 33 database/API cross-checks with `cleanupRemaining=0`; evidence: `qa-evidence/ceo-pack/incident_fa477c60fb34/`. Only gateway and storage boundaries were controlled fixtures.
- BEFORE/AFTER pack compared detached `origin/main` (`4dde97b`) with this branch: 85 paired comparisons (46 unchanged Admin, 17 intentionally changed Admin, 22 public) plus 2 business-detail screenshots, producing 87 raw images per side in `qa-evidence/ceo-pack/before/` and `after/`. All three legacy redirects passed and the pack had zero failures. Public and unchanged Admin content text matched, except `settings-general` and `settings-roles`, where the only text change is the new `Plans & Memberships` tab. Residual pixel differences on public pages were limited to the animated homepage carousel/animations and the 1366 px animated site header; no public page source file changed on the branch.
- `node scripts/build-sandbox-qa.mjs` passed with 4,126 modules in 1m 28s (`NODE_OPTIONS=--max-old-space-size=4096`, single minifier worker). The standard parallel build previously encountered a Rollup worker-path error on this low-memory Windows host; the existing single-worker QA script completed without altering production build guards. Final log: `qa-evidence/ceo-pack/build-final.log`.
- Full client lint comparison with `origin/main`: 114 errors/46 warnings before versus 99 errors/46 warnings after, with zero new diagnostics. Existing lint debt remains. Comparison: `qa-evidence/ceo-pack/lint-comparison.json`.
- Twenty recorded incident/recovery browser cases passed at 1366 px and 390 px, including the three central-management journeys added with this integration. Other existing browser workflows also exercised booking, reports, PDF and sharing. No production database or gateway was used; test-created incident markers remaining in `sello_test` were zero after the final run.
- Earlier admin-integration evidence, including build/lint history and retained failed attempts, remains under ignored `qa-evidence/admin-integration/index.html`. The CEO handoff index is `qa-evidence/ceo-pack/index.html` with screen locations in `qa-evidence/ceo-pack/README.md` and measurements in `qa-evidence/ceo-pack/comparisons.json`.

## Current owner-run verification status

Run `scripts/qa/run-final-verification.ps1` from the repository root in Windows PowerShell 5+ to reproduce the local checks. The script verifies `sello-mongo-test`, `127.0.0.1:27151`, and the `partner-qa` writable primary before tests, and refuses any database name except `sello_test`. It then runs the serial backend suite, sandbox build, normalized lint comparison against a temporary clean `origin/main` worktree, and a secret-pattern scan. Logs and summary go to ignored `qa-evidence/final/`.

In this handoff session, database checks, backend suite, and connected walkthrough are **NOT RUN** because Docker and the local endpoint were inaccessible. Do not treat historical suite or walkthrough PASS records above as fresh results from this pass. The owner-run script must finish with `READY` before the local technical gate is considered passed. Real Safepay, Cloudinary, live Google, and production checks remain NOT VERIFIED.

Retry-After fixture note: the change is present in commit `4dde97b`; its stat includes client authentication files, `server/app.js`, and two test files. It is incorrect to describe that whole commit as test-only.

## Latest follow-up: subscription and auction corrections

This follow-up fixes four audited issues:

1. Admin cancellation now requests Stripe cancellation at period end before local renewal state changes. If no Stripe subscription ID exists, the response tells the Admin that the owner must cancel in Stripe; that attempt is audited. Stripe failures leave local state unchanged. Repeated cancellation is idempotent.
2. Auction Membership refunds and disputes recompute access from remaining paid, fulfilled, undisputed terms. Another term that covers the current time preserves approval; the membership expiry is set to the latest remaining valid paid term.
3. Auction Membership in Settings requires `managePayments`, matching the server routes. The tab is hidden for other staff and a direct link gives a read-only explanation. Ordinary roles receive no new payment permission.
4. Future auction terms display their start date and are not marked active before `startsAt`.

The task guide now includes the six screenshot assets copied into `docs/admin-guide/images/`, exact suspend/release controls, the dealer/garage access requirements and eligibility source references. A PDF was not created because no Markdown/PDF renderer was available.

Pure verification run for this follow-up: **32 tests passed, 0 failed, 0 skipped** across the related Admin, subscription, auction and client-state test files. Relevant JavaScript syntax checks and targeted client lint were run. The full backend suite, local MongoDB checks, Stripe/Safepay calls, browser walkthrough, client build and production checks are **NOT RUN**. Cloudinary, live Google OAuth and production remain **NOT VERIFIED**. The owner must run `scripts/qa/run-final-verification.ps1` before staging approval.

No paid feature became free and no historical charge or paid term was removed. No database-backed behavior was exercised in this session.
