# Automatic dealer eligibility and inspection privacy with end-to-end coverage

Status: **DRAFT — READY FOR REVIEW AND STAGING**. Merge/deployment and Safepay acknowledgement remain gated by staging and external evidence below. Nothing has been pushed or changed in the remote PR.

## Summary

An Admin-approved, active Business Membership automatically enables both dealer auctions and inspection services. The API computes access from one shared function and the dashboard/sidebar reflects it; no manual assignment is needed. Payment and verification remain separate. Explicit Admin revoke and suspension/cancellation/expiry deny access. A pending, more-info or rejected-never-approved application preserves independent existing legacy auction approvals and verified inspection subscriptions. Free terms still require the sole authorized email and an Admin grant; no automatic badges are issued.

Inspection work includes consistent SELLO controls/states, report validation, accurate legacy-value display, report/PDF download, owner-approved sharing with identifiers hidden by default, privacy allowlists and revocation. Payment recovery and expiry retain idempotent transactional behavior. Public provider lists and slot endpoints now agree across membership states.

## Scope and files

The full classification and risks for every changed file are in [membership-inspection-scope-audit.md](membership-inspection-scope-audit.md): **60 files — A 37 core/test/docs; B 16 shared; C 7 auction consumers/hotfix**. No feature was removed. Schema changes on the feature branch are additive; this final bounded pass changes no schema file.

Kept: automatic eligibility integrations, pending-payment messages, optional Google widget guards preventing password-auth crashes, legacy price fallbacks, inspection/share privacy, expiry/reconciliation, tests and docs.

Restored to main: `client/src/components/common/GuideCards.jsx`, `server/config/index.js`, and unrelated runtime SASLprep/semver lock entries. Only Playwright/core dev dependencies remain new. Three reusable split-out patches are recorded and apply-checked in [membership-inspection-followups.md](membership-inspection-followups.md). The non-dealer auction default is `off`; dealer eligibility is enforced independently. DEBUG_AUTH was already false when unset on main.

**Cherry-pickable production bidding hotfix: `44a5f74`.** It imports mongoose and saves one wallet-ledger document with the transaction session. Branch-specific bidding regression tests are in the separate regression commit, so the hotfix does not depend on a newly added integration test file.

This final audit supersedes the earlier review snapshots and their old test counts/defaults. The current non-dealer default is off; the current full suite is 87/87.

## Validation

- Initial disconnected baseline: 35 pass / 1 blocked integration parent failure, resolved by starting Docker. Connected lock-revert checkpoint: **52/52**. Final full `node --test`: **87/87**, zero fail/skip (68 unit, 17 API children, one desktop/mobile browser child, one integration parent).
- Real Docker database: only `127.0.0.1:27151/sello_test`, setName `partner-qa`, writable primary. Unique fixture markers and exact-prefix cleanup; no dropDatabase, other database, destructive migration or real message delivery.
- New coverage: 32 eligibility state combinations plus explicit revoke checks; pending application true -> true; actual normal/proxy execution with wallet balance checks, legacy approval, 403 denial and invalid/ended 4xx; provider list/slots agreement for 16 state combinations and revoke.
- Existing coverage rerun: concurrent signed replay/recovery, expiry, permissions, pricing snapshots, free-email checks, old-shaped records, paid/free inspection flow, report validation, share privacy/revocation, dealer registration/upload/request/resubmission and approval/rejection state sync. External Cloudinary upload is substituted only at its SDK boundary; signed local webhooks are not real gateway delivery.
- Full membership/inspection browser matrix at 1366/390: **50 PNGs, 30 paired comparisons, two downloaded PDFs**; zero unexpected browser errors. Two intentional unavailable-share 404s are recorded.
- Paired non-inspection regression at both widths: **110 rows, 108 feature PASS, 2 pre-existing excluded listing-detail failures**. All 23 ordinary Admin pages render at both widths with 0% threshold pixel difference. Eligible/legacy browser bids return 200; ineligible returns 403. Main's original bid 500s are retained in evidence.
- Eight guide pages at both widths: 13/16 strictly pixel-identical; three image-only RGB differences up to 10/255, none above the visual threshold of 30. All 225 common built image assets are byte-identical. Exact pixel counts and screenshots are retained; no literal all-zero-pixel claim.
- `npm ci` server/client passes; sandbox builds pass (feature 4,111 modules, main 4,107). Production VITE_API_URL HTTPS guard unchanged. Google intentionally unconfigured for the paired auth build.
- Client lint matches main: **115 errors / 47 warnings**, zero new normalized diagnostics. This is a passing comparison, not a clean repository lint result. Controller/engine `no-undef`: **0** after the bidding fix.

Evidence and the per-item/per-page tables are in the scope audit. Key logs: `C:/Users/Lenovo/AppData/Local/Temp/sello-fix-final-suite-2.log`; browser evidence: `C:\Users\Lenovo\AppData\Local\Temp\sello-scope-MfwvJo` and `C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-l7z5md`.

## Risks and rollout

Backend-first rollout is required for the additive eligibility response and shared public report route. Legacy flags remain stored; explicit terminal Business Membership state/revoke intentionally overrides them. Review the read-only legacy eligibility report before release. Payment fulfillment/recovery and bidding transactions require a replica set; test topology is not proof of production topology. Report free text still requires owner review before sharing. The scoped lint comparison does not remove existing lint debt, public listing-review 401s or API-served CSS/CSP issues excluded from this pass.

Follow [membership-inspection-deployment.md](membership-inspection-deployment.md): verify a restorable backup first; review production replica-set topology and share-token index preflight; deploy backend, then the HTTPS-configured frontend; smoke-test dealer/inspection states and paid orders. Roll back matching backend/frontend revisions while preserving additive fields, indexes and payment records; reconcile verified payments before reopening checkout. Never restore an old snapshot blindly over newer payment activity.

## Manual staging / production verification checklist

- [ ] Real Safepay sandbox E/F: supply a public HTTPS host and registered `/api/billing/webhook/safepay`; configure sandbox variable names from the environment inventory securely. Run purchase, renewal and cancelled/failed checkout. Capture gateway delivery, Admin payment record and exactly-one term change. Currently **BLOCKED**; no host supplied.
- [ ] Real Cloudinary document upload through registration with an approved staging account/destination. Currently **NOT VERIFIED**.
- [ ] Verified backup, production replica set, read-only legacy report and share-token index preflight. Currently **NOT VERIFIED**; no production data was accessed.
- [ ] Live/staging privacy, refund, service, terms, Pakistan office address/phone and 8+ actual offers with price/description. Local seeded checks pass; production catalogue is **NOT VERIFIED**.
- [ ] UI-driven verification of every Admin financial action (plans/prices, activation/grants/revoke, suspension/reactivation, order recovery, inspection refunds/payouts) with approved test roles/funds. Read-only page rendering is not this coverage. Currently **NOT VERIFIED**.
- [ ] Confirm deployment `FREE_MEMBERSHIP_EMAIL`, DEBUG_AUTH disabled and payment environment settings through the approved operations process. Do not put values in the PR.

Client summary: local fixes and regression evidence are ready for review/staging. Production and real payment readiness are not certified. **Do not reply “Acknowledge” to Safepay until the external gates pass.**
