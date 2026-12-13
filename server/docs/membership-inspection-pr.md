# Automatic dealer eligibility and inspection readiness

Status DRAFT. **Scope audit verdict: NOT READY to merge.** See [membership-inspection-scope-audit.md](membership-inspection-scope-audit.md) for the complete changed-file classification and real non-inspection failures. Merge and deployment require a staging pass, a verified database backup, read-only production legacy-eligibility and share-token index checks, and confirmation of production configuration. Confirm FREE_MEMBERSHIP_EMAIL is explicitly configured for the authorized account, DEBUG_AUTH is disabled, and SAFEPAY_LIVE_* is enabled only with approved live credentials.

Outstanding verification includes real Safepay sandbox purchase/renewal/failure, the live production catalogue, production MongoDB topology and real Cloudinary upload delivery. Repository-wide lint is an open merge gate.

Lint comparison used the same ESLint configuration, which has no diff from main, against main's tracked JavaScript/JSX sources and the feature checkout. Main reports 115 errors and 47 warnings. A new Fast Refresh warning on the feature branch was fixed by moving shared provider defaults into inspectionProviderDefaults.js. The remaining lint failures require a separate approved cleanup or an explicit CI decision before merge.

The baseline's second failure was the integration parent failing because its paid-inspection child failed. Both reported failures came from one occupied-slot assertion and were resolved by selecting actual available capacity.

Approved active Business Membership automatically enables dealer auctions and inspection services. Admin verification and explicit access revocation remain authoritative. Existing manual access paths remain available for legacy dealers. Eligible dealers configure paid inspection services from the dashboard.

This change adds browser dealer registration and evidence submission, more-information resubmission, rejection remarks and approval checks at 1366 and 390 pixels. It fixes the paid-inspection test's occupied-slot selection and connects Socket.io in the test harness. Cloudinary storage is substituted only at the external SDK boundary in tests. Registration, password hashing, persistence, application submission and browser login use the real local API. Real Cloudinary delivery remains outside this evidence.

## Reconciliation

No requested implementation commits were missing. The hashed-password fix is 2efa831, automatic eligibility coverage is 561dcc4, sharing is 02d9ce1, audit logging is 0963b96 and UI eligibility coverage is ce003be. The harness grew from ten nested integration cases to sixteen. A connection failure counts 34 top-level tests and never enters those nested cases. Earlier counts of 44 and 50 reflect nested cases available and executed at those revisions.

The Docker baseline executed 50 tests with 48 passing and two failures (the paid-slot assertion and its parent test). After the fixes and two production-default unit tests, the full suite executes 52 tests. Final acceptance results and evidence paths are in membership-inspection-review.md. The sandbox build passed. The registration test and API tests use run-specific fixture markers, with cleanup restricted to those markers inside sello_test. Repository lint reports 115 errors and 47 warnings. Targeted lint of the changed report component and inspection API passes. Full lint remains an outstanding repository issue.

## Sharing privacy and compatibility

Owners see a disclosure before creating a bearer link. Registration number and VIN are hidden by default and can be explicitly included. Changing that setting rotates the link. Shared payloads use an allowlist, omit report photos and private document URLs, and redact known customer identity/contact/address values, email/phone patterns and CNIC patterns from findings. Arbitrary personal information entered as unrecognized free text still needs owner review. Owner-authenticated reports and PDF downloads retain their existing content.

The new includeIdentifiers Boolean is optional and defaults to false. Existing service descriptions and access-override fields remain optional. No destructive migration is required. Unique sparse reportShare.token was present in sello_test with correct options. Read-only preflight found zero explicit nulls and zero duplicate groups. Run the preflight again on the deployment dataset through the approved operations workflow; test-data results do not establish production index readiness.

## Changed areas

- Inspection report component and RTK endpoint for disclosure and identifier choice.
- Inspection routes/model for share privacy, revocation and expiry.
- scripts/preflightInspectionShareIndex.js for read-only test index checks.
- config/index.js for hard auction approval by default in production.
- services/dealerFeatureEligibility.js to prevent a legacy subscription bypassing an explicitly suspended Business Membership.
- Integration and production-default tests for registration, privacy, legacy behavior and replica-set execution.
- This description, deployment runbook and environment inventory.

## Production configuration

When unset, AUCTION_ACCESS_ENFORCEMENT now defaults to hard in production and DEBUG_AUTH defaults to false. AUCTION_PAID_MEMBERSHIP_REQUIRED remains opt-in for the separate legacy Auction Membership gate; automatic Business Membership eligibility bypasses that separate product gate. INSPECTION_BUSINESS_MEMBERSHIP_REQUIRED unset retains legacy verified subscription access for accounts without a Business Membership. New dealer access is computed from active approved Business Membership regardless of either product-gate flag. A legacy subscription cannot override a suspended, expired or unapproved Business Membership. Existing explicit manual auction approvals remain an additional allow, subject to Admin override.

DEBUG_AUTH=false remains recommended. Preserve the existing approved AUCTION_ACCESS_ENFORCEMENT policy for non-dealers; changing its default to hard is flagged for a separate policy PR and is not approved by this feature audit. Choose AUCTION_PAID_MEMBERSHIP_REQUIRED and INSPECTION_BUSINESS_MEMBERSHIP_REQUIRED after reviewing the legacy report because enabling them changes legacy product gates. FREE_MEMBERSHIP_EMAIL should identify the sole authorized account; leaving it unset falls back to COMPLIMENTARY_DEALER_EMAIL if previously configured, otherwise free grants are disabled.

Required deployment variable names are NODE_ENV, MONGO_URI, JWT_SECRET, CLIENT_URL and the frontend VITE_API_URL. Host-assigned PORT is supported. Production Safepay uses SAFEPAY_LIVE_ENABLED, SAFEPAY_LIVE_SECRET_KEY, SAFEPAY_LIVE_PUBLIC_KEY, SAFEPAY_LIVE_INTENT, SAFEPAY_LIVE_WEBHOOK_SECRET and SAFEPAY_LIVE_RETURN_URL. Production checkout stays disabled until live configuration is complete. Sandbox keys are never selected with NODE_ENV=production. Optional integration variable names and local presence are recorded in production-environment-inventory.md. No credentials belong in the PR.

## Deployment and rollback

Take and verify a restorable backup first. Review production share-token null/duplicate values and build the intended index through the approved operations process. Deploy backend and verify database/replica-set connectivity, eligibility, expiry and payment reconciliation. Build frontend with approved HTTPS VITE_API_URL, then deploy matching assets. Smoke-test login, dealer state, override, booking, report, PDF, share privacy/revocation and pending paid orders. Roll back matching backend/frontend revisions if needed while preserving additive fields and indexes. Preserve payment records and reconcile payments before reopening checkouts. See membership-inspection-deployment.md for operational detail.

## Outstanding manual verification

- Safepay E/F are BLOCKED. Supply sandbox variables in the test process, a public HTTPS host forwarding /api/billing/webhook/safepay, and its registration in Safepay sandbox. No real gateway delivery is established by signed replay tests.
- The UI consistency audit uses existing SELLO pages as requested. No separate client-supplied design file was compared; see inspection-ui-audit.md.
- Production replica-set topology, catalogue, credentials and index contents were not accessed.
- Verify real Cloudinary upload delivery with an approved test account.
- Review free-text findings before sharing because pattern redaction cannot identify every possible personal detail.
- Resolve repository-wide lint failures before strict lint-gated release.
- Keep all new test records and cleanup scoped to the run prefix inside sello_test. Never drop the database.

Do not open a PR automatically. Push the feature branch and use the title “Automatic dealer eligibility and inspection privacy with end-to-end coverage”.


## Inspection UI consistency

The UI audit in [inspection-ui-audit.md](inspection-ui-audit.md) records the existing theme tokens, per-screen gaps, reference inventory, file changes and evidence matrix. Public marketplace follows listing cards; booking follows sign-up form controls; dealer inspections follow DealerDashboard and Business Membership; Admin follows BusinessMembershipAdmin; report and shared report reuse public/profile cards. The PDF keeps print layout with matching branding and original disclaimer/content.

Shared inspection controls and spinner panels replace one-off styling, including minimum 44 px targets, focus states, status semantics and missing-value presentation. Dealer sidebar behavior, eligibility, API contracts, pricing, report privacy, routes and payment code are unchanged. Optional Google widgets no longer crash login/sign-up when no provider is configured; password registration and login are exercised by the browser regression.

Paired screenshots at 1366 px and 390 px and final regression results are linked in the audit. This comparison uses existing in-app pages, not a client-supplied design file. Real Safepay E/F, Cloudinary delivery and production operations remain separate release gates. This update is local only; no remote PR changes or push were performed.


UI acceptance result: baseline 52/52 and final 52/52 (zero failures/skips), 32 side-by-side comparisons across 1366 px/390 px and PDF page 1, zero unexpected browser errors, sandbox build passed (4,111 modules). Full client lint remains the existing 115 errors/47 warnings; changed frontend files have zero errors and one confirmed pre-existing Fast Refresh warning. Evidence is C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t and the detailed screen matrix is in inspection-ui-audit.md. Legacy membership and inspection payout values no longer display PKR NaN; unknown amounts are not presented as free. No production backend logic changed.


## Scope audit before review

The [scope audit](membership-inspection-scope-audit.md) classifies all 58 original changed files (33 core, 18 shared, 7 client-required auction integrations), plus three audit-only additions. No production behavior was changed and no revert or split was performed in this pass. No push or remote PR edit occurred.

KEEP the optional Google widget guards, display-only NaN handling, additive fields/routes, membership/inspection controls and required dealer auction eligibility integrations. SPLIT the unrelated GuideCards layout change, the global unset-production auction default change affecting non-dealers, and unrelated MongoDB SASL/semver lockfile drift (retain Playwright additions). These are recommendations awaiting approval.

Existing tests remain 52/52 before and after; main's existing suite is 17/17. Both sandbox builds pass; client lint is unchanged at 115 errors/47 warnings with no new normalized diagnostics. The separate 104-scenario browser audit is NOT a full PASS: feature has six functional failure rows (baseline listing reviews and actual bids), eight unrelated guide-layout scope failures, and two additional real-database compatibility failures. All 23 ordinary Admin pages match in captured desktop/mobile views. Screenshots and per-case evidence are linked in the audit.

Blocking findings: a legacy subscription loses inspection eligibility merely by submitting a pending membership application; publicly listed legacy providers may be rejected by the slot endpoint; and actual eligible bidding returns 500 on both main and feature because auctionController.js lacks a mongoose import. The last is pre-existing, but prevents claiming working auctions. Existing public-review 401/refresh requests and API-served CSS/CSP errors were also recorded separately rather than silently changed. No real gateway delivery, full other-feature CRUD, proxy-bid placement or production-data readiness is certified by this audit.

Manual verification/deployment gates remain in [membership-inspection-deployment.md](membership-inspection-deployment.md): backup first, replica-set confirmation, read-only index and legacy reports, explicitly approved environment values, backend-first deploy, matching frontend, smoke tests and rollback. Resolve the scope decisions and compatibility/bid findings before merge or staging sign-off. The external Safepay purchase/renewal/failure proof still needs its own sandbox run.

Client-facing summary: automatic dealer access and inspection UI changes are implemented, but the final scope audit found real compatibility and bidding issues. The branch remains draft; it has not been approved as complete or production-ready.
