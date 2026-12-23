# Integrated Admin management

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

## Rollout and rollback

1. Back up the production database and retain the previous API/client release. Confirm MongoDB is a replica set and supports `$unionWith` (MongoDB 4.4+).
2. Deploy API first, then the matching client assets. Existing clients keep their API contracts, with the intentional rejection of unverified paid activation.
3. Review Dealer Management pending counts and garage/suspended-account filters. Open the same business through verification, membership and payment links and compare statuses.
4. Run the provider-gap dry run for dealers and garages. Review IDs before explicitly applying a batch. Existing provider IDs and service setup are preserved; new profiles remain private.
5. Smoke-test one real document upload on staging, business review, sandbox payment, membership activation, service setup, booking, report/PDF and refund-review permissions. Verify ordinary users cannot call Admin APIs.
6. Check legacy members, historical USD records, PKR orders and fixed purchased terms. Check that production has no test fixtures and that the previous dashboard Retry recovery still works.
7. Roll back matching API/client assets together if needed. No destructive schema migration requires reversal. Preserve payment/audit records and reconcile any verified payments received during deployment; never re-run or manufacture charges. If the previous release permits unverified paid legacy purchases, keep that purchase endpoint blocked until the security fix is retained.

## Verification boundaries

Local tests connect only to `sello_test` on the `partner-qa` replica set at `127.0.0.1:27151`. Test-created records carry exact run markers and cleanup is scoped to those markers. Browser payment rows and external-transfer references are explicitly controlled fixtures. The stale-plan regression delays a real API response without replacing its contents. Local results do not certify real Safepay delivery, real bank transfers/refunds, Cloudinary delivery, live Google OAuth, production configuration or production-scale query performance.

## Client-facing flow

The account applies and supplies business evidence. Admin reviews it once in Dealer Management. Approved verification and a verified paid order activate new Business Membership terms through the existing fulfillment service. Both dealer features then follow shared eligibility; provider setup must be complete before its services become public. Suspension, expiry, cancellation and explicit revocation remain enforced. Existing activation holds and authorized free grants still require their existing explicit Admin action.

Historical listing packages and auction products retain their own prices, currencies and purchased terms, but their editors now share the same Settings catalogue. This release centralizes management without merging or rewriting historical financial records.

## Local verification

- Baseline: 213/213 passing. Final `node --test --test-concurrency=1`: 226/226 passing, zero failures, cancellations or skips. Browser flags enabled the real desktop/mobile harnesses against the sandbox client.
- Twenty recorded incident/integration cases passed at 1366 px and 390 px, including six central-management journeys. Those cover single business approval, automatic private provider creation, membership suspension/reactivation without term extension, centralized payment visibility, catalogue CRUD reflected to the dealer, and independent inspection refund review. Other existing browser workflows also exercised booking, reports, PDF and sharing.
- `node scripts/build-sandbox-qa.mjs` passed with 4,126 modules. The standard parallel build encountered a Rollup worker-path error on this low-memory Windows host; the existing single-worker QA script completed without altering production build guards.
- Full client lint comparison with `origin/main`: 114 errors/46 warnings before versus 99 errors/46 warnings after, with zero new diagnostics. Existing lint debt remains.
- Final recorded fixture cleanup found zero matching records left. No production database or gateway was used. Raw logs, screenshots, traces, videos, retained failed attempts and `results.json` are under ignored `qa-evidence/admin-integration/index.html`.
- Retained failures distinguish stale selectors/navigation and test timing/handler cleanup from the actual stale-plan overwrite defect. The latter was fixed and verified with a delayed real API response and database price/duration checks.
