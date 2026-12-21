# Automatic dealer eligibility and inspection privacy with end-to-end coverage

Status: **DRAFT FOR REVIEW / STAGING. Production release is NOT VERIFIED.** No push, PR edit, merge or deployment was performed by the housekeeping run.

## Automatic paid activation correction

New dealer applications now use the existing `requiresActivationApproval=false` schema default. An enabled membership activates through the existing transactional fulfillment path once both business verification and a verified paid order are present, in either order. Approval, webhook, payment-status recovery and scheduler races must create one term extension, one activation notice and one private inspection provider. Unpaid, suspended and cancelled accounts stay locked. Service setup must still be completed before the provider becomes public.

Existing records with `requiresActivationApproval=true` are preserved without migration. Admin can still use **Approve paid membership activation** for each approved, paid held application in the existing paid-orders queue. No new report script, production backfill or production database operation is included in this fix.

Dealer messages distinguish pending business verification, an existing activation hold, automatic activation recovery and explicit Admin stops. Temporary local QA covers a new application through the real application API, payment-before-approval, approval-before-payment, concurrent signed delivery/recovery, renewal, explicit holds and the authorized Admin-only free grant. At the user's explicit request, all 29 tracked repository test files have been removed; this change supplies no persistent automated regression suite. Earlier test counts refer to runs before that removal. Controlled sandbox fixtures do not certify a real gateway purchase or webhook delivery.

## Problem and resulting behavior

An active Business Membership plus Admin-approved business verification enables Auctions and Vehicle Inspections automatically. Payment and verification remain separate. Expiry, suspension, cancellation and explicit Admin feature revocation remove access. Only the authorized free-membership email may receive an Admin-granted complimentary term; no automatic term or badge is granted.

The current diff against `main` completes Admin audit visibility/pagination, financial mutation history, the scoped navy theme, and final regression/documentation coverage. The underlying membership/inspection feature and the first three Admin fixes below are already on `main` via PR #3; the seven-commit table records the full relevant change history rather than claiming all seven are unmerged.

Inspection coverage includes booking/status changes, validated findings and vehicle data, draft/report persistence, PDFs, explicit share-link consent, identifiers hidden by default, privacy allowlists and link revocation. Verified-payment recovery and expiry are idempotent and transaction-backed. Paid behavior is retained.

## Registration approval is a deliberate behavior change

`ba1de62` separates registration verification from auction approval. Approving a **new dealer registration**, through either the verify action or a `type=dealer` request review, sets registration verification but does not manufacture legacy auction flags. An approved new dealer without an active approved Business Membership receives **403** for a valid funded bid. Once the active approved term exists, the same bid succeeds.

Existing dealers retain access through their explicit legacy flags. `dealerInfo.membershipEligibilityRequired` is optional and defaults false; no fields are renamed/removed and no destructive migration is needed. The new real-database regression inserts a 2020 old-shaped dealer without that field, proves successful bidding without a Business Membership, and proves that re-verifying the registration preserves the explicit legacy approval. This is membership eligibility coverage, not a real-payment certification.

## Seven Admin QA commits

| Commit | Change | Already on current main? |
|---|---|---|
| `936cce1` | Membership/plan/override/evidence before/after audits; valid dealer audit action; office progress/draft/report/provider/withdrawal auditing. | Yes |
| `ba1de62` | New registration approval no longer creates legacy auction access; explicit legacy access remains compatible. | Yes |
| `4882c93` | Admin office reschedule uses the proper office fulfillment scope instead of requiring provider ownership. | Yes |
| `414a70c` | Repair Activity Log array/object response adaptation; add server-side filtering and additive pagination. | No |
| `5230ec9` | Before/after manual-refund and settlement audits; independent refund reviewer and one settlement/audit for five concurrent retries. | No |
| `5eeb53f` | Match Admin dark backgrounds/sidebar to footer navy `#050B20`, preserving primary accents and semantic status colors. | No |
| `49dbd81` | Browser DOM navigation, cold Vite warm-up, real Dashboard reference assertion and failure screenshots/diagnostics. | No |

`c50d5ae` records the detailed Admin audit. This housekeeping adds the explicit registration/bidding contract test and a reproducible Admin-only dark paired comparison; it adds no application feature.

## Shared-code review

- `client/src/redux/services/adminApi.js`: only the `getAuditLogs` response adapter changed. Its consumer, Activity Log, expects `{logs, pagination}`. The other API endpoints are unchanged.
- `server/controllers/adminController.js`: audit responses retain the existing `data` array contract and add pagination/filtering. Registration review no longer implicitly grants an auction capability; valid audit event names and before/after values are retained. Admin approval still controls verification.
- `server/models/userModel.js` and `server/services/dealerFeatureEligibility.js`: optional compatibility field and shared eligibility computation. Explicit legacy approvals remain stored and honored, subject to terminal state and Admin revoke.
- `client/src/components/features/admin/AdminLayout.jsx` and `client/src/index.css`: theme-only change. New CSS is scoped to `.admin-theme`; public pages and the global primary token are unchanged. Text contrast and the theme-toggle neutral surface are supporting palette adjustments. Commit `5eeb53f` passed a reverse-patch applicability check without being reverted.
- Auction consumers and the earlier independent bidding fix remain documented in [the scope audit](membership-inspection-scope-audit.md). No unrelated behavior was added in this housekeeping pass.

## Admin QA A–K

The UI runs used 1366px and 390px with real local API/database state. The full steps, expected/actual results, screenshots and limitations are in [the Admin audit](admin-panel-local-qa-2026-12-14.md).

| Check | Result and scope |
|---|---|
| A — Plans/pricing | PASS for create/edit/disable/enable/archive, validation, dealer quote updates and old snapshot preservation. Actual gateway purchase excluded. |
| B — Dealer requests | PASS for search, filters, 25/2 pagination, evidence upload/download, more-info/resubmission, approval/rejection and dealer status synchronization. |
| C — Free grant | PASS for authorized email plus Admin approval/grant, absence of automatic access/badge, and refusal for other dealers. |
| D — Lifecycle | PASS for local suspension, reactivation, extension, cancellation, renewal/date math and expiry gating; paid states were marked test fixtures. |
| E — Eligibility/legacy | PASS for computed reasons, legacy report/access, and Admin revoke/restore. |
| F — Payments | PASS for local paid-awaiting-approval message/alert, once-only activation, history, totals and exact-reference CSV. Not real Safepay delivery. |
| G — Inspection | PASS for provider/offers/availability/status, pagination, office reschedule, report validation/draft/completion, customer Report ready, PDF, copy/share/revoke. |
| H — Audit | PASS for persisted actor/action/time/before/after and visible Activity Log; independent refund review and idempotent settlement audits. |
| I — Permissions | PASS for exercised dealer/customer/inspector/anonymous denials, plus owner/document isolation in API tests. |
| J — Other Admin pages | Earlier comparison: 46 paired captures matched main before navy; final post-theme comparison is recorded below. Historical avatar DNS warnings occurred on both variants. |
| K — Conditional controls | Local tool/payment settings, provider row controls, withdrawal/manual-refund/payout and share controls exercised. Real gateway refund/status and native external sharing outcomes remain NOT VERIFIED. No exhaustive conditional-control claim. |

## Final housekeeping validation

- Git reconciliation: all seven commits present; clean starting branch. Main-only commits were the PR #2 and PR #3 merge records, not unrelated work. Main was ahead by two merge commits; its tree equaled `4882c93`. Five later feature commits were task-related.
- Baseline full suite: **93/93 passed**, zero failures/skips. New registration-to-bidding test: **PASS**, real funded bids prove legacy 200, both new-registration paths 403 without membership, and 200 after an active approved term.
- Final full suite: **94/94 passed**, zero failures/skips (120.698 seconds). The increase from 93 is one registration/bidding child test. Sandbox build: **PASS**, `npm run build:spa -- --mode sandbox`, 4,111 modules. Production HTTPS guard unchanged.
- Lint against current main: both **115 errors / 47 warnings**, **zero new normalized diagnostics**. This is parity, not clean lint.
- Paired post-theme Admin comparison: **46 pairs / 92 page renders, zero failed variants**, against main `5097e67` in a dedicated detached worktree; dark mode at 1366px and 390px. Only control/layout difference: Activity Log now displays real records and pagination. Beyond navy, base text is lighter and the theme toggle uses a translucent neutral surface. Historical avatar DNS warnings occur on both branches. Screenshots/metadata: `C:/Users/Lenovo/AppData/Local/Temp/sello-scope-JwS91s/`. The pixel threshold alone is not a visual-equivalence assertion; paired screenshots and control geometry were also reviewed.
- Reverse applicability of the isolated theme commit: **PASS**, `git apply --reverse --check`; no revert performed.
- Secret review: no known local secret values or common secret token formats in added lines against main; no environment file changes. The unchanged tracked `client/.env` is baseline public client configuration, not a newly added server secret file. The housekeeping commit contains only the test, comparison tool and documentation. See [the final evidence report](membership-inspection-housekeeping-2026-12-15.md) for commands, artifacts and the clean-tree gate.

## NOT VERIFIED — release gates

- [ ] **Real Safepay E/F:** sandbox purchase, renewal, cancelled/failed checkout, delivered signed webhook, Admin record, exactly-once term change and redelivery. Signed local replay/recovery tests are not real gateway delivery.
- [ ] **Real Cloudinary upload:** registration browser tests replace only the external SDK boundary. Private membership evidence storage/upload is locally exercised; a real Cloudinary destination still needs staging verification.
- [ ] **Native share completion:** PDF preparation/download fallback, clipboard and anonymous link/revoke pass locally. OS share-sheet completion and sending via real email/WhatsApp have not been verified.
- [ ] **Real refunds/payouts:** local fixtures prove validation, independent Admin review, wallet/record transitions and auditing. No real bank refund/payout or Safepay refund was executed.
- [ ] **Production replica set and backup/index preflight:** transactions are required by fulfillment/recovery, inspection finance and bidding. Local `partner-qa` success does not prove production topology or index safety.
- [ ] **Production catalogue/policies/contact:** local seeded offers and policy/footer renders pass. Eight actual production offers, their live price/description, policies and the real office contact details still need staging/production confirmation.
- [ ] Confirm production `FREE_MEMBERSHIP_EMAIL`, `DEBUG_AUTH` off and payment environment settings through the approved operations process; do not put values in the PR.

Follow [the deployment runbook](membership-inspection-deployment.md): verify a restorable backup, review the read-only legacy report and share-token index preflight, deploy backend before frontend, then smoke-test access and paid orders. Roll back matching application versions without removing additive fields or overwriting newer payment activity.

## Client-facing summary

The dealer membership, verification, automatic access and inspection workflows have been exercised locally, including Admin decisions, PDFs, share links and audit history. The Admin dark theme now matches the footer navy. Final local regression evidence is included for review; real payment delivery, external uploads/sharing/refunds and production checks remain release gates. Do not describe this as 100% production-ready or reply “Acknowledge” to Safepay yet.
