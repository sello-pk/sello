# Dealer automatic-flow final hardening

Baseline: 145/145 passed (no skips), on codex/dealer-inspection-auto-flow. Evidence: C:/Users/Lenovo/AppData/Local/Temp/sello-hardening-baseline.log.

## Item 1: production-capable backfill checkpoint

Admin-only GET /api/admin/inspection-marketplace/provider-gaps is a read-only, paginated dry run containing counts and dealer IDs only. POST /api/admin/inspection-marketplace/provider-backfill requires explicit owners (maximum 20) and confirmation=CREATE_MISSING_INSPECTION_PROFILES. The Admin UI requires selecting IDs and checking the confirmation box; it never silently applies a report page.

Each dealer uses the existing shared eligibility/provisioning function inside its own transaction. A created profile and its audit commit together; failed audit rolls back creation. Repeated/concurrent runs return existing rather than duplicate profiles/audits. Ineligible accounts are skipped without writes. Profiles remain pending and setupComplete=false with no services until valid setup is saved. Production database names are no longer blocked by the mechanism; a replica set or mongos is required. No production connection or apply occurred in this session.

Backfill audits store actor/target/provider IDs and before/after statuses, without names, emails or contact details. The existing audit schema still requires actorEmail for other operations; only this new ID-only backfill operation may omit it. No field was renamed/removed and no migration is required.

Executed: dealerHardening.integration.test.js 4/4 (production-mode behavior against local sello_test only; dry run, missing confirmation, batch bound, non-admin denials, repeat/five-concurrent runs, ineligible skips, private skeleton, ID-only audit and forced audit rollback/retry). Existing provider/API regression 21/21. Logs: sello-hardening-backfill.log and sello-hardening-provider-regression.log in C:/Users/Lenovo/AppData/Local/Temp. Final browser/build/lint gate is still pending at this checkpoint.

## Item 2: exact seed markers

Public car catalogue, auction list/header live lookup, inspection directory/owner/slots queries share publicRecordFilter(). It excludes only records where one of these exact internal fields exists: _localSeedSource, _localSeedKey, _qaRunPrefix, _scopeAuditPrefix, _adminQaPrefix, _testRunPrefix. No title/name/address/email regex participates in exclusion. Private inventory is unchanged. Unmarked historical QA records require explicit, reviewed tagging; text must not infer ownership.

Reproduced before fix: an unmarked real-looking vehicle titled My local demo test vehicle was hidden. After fix: dealerHardening.integration.test.js 5/5, including actual catalogue, auction list, live-header lookup, provider directory, all six marker exclusions, and an unmarked business with test/local/demo words and an example.test email. Logs: sello-hardening-markers-before.log (expected failure) and sello-hardening-markers-after.log (5 passing).

## Item 3: refresh, login and audience safety

Reproduced: tokenManager cleared an expired subject before the refresh cookie could be used; a mismatched access bearer plus another account's cookie returned 200; Admin email login omitted status/adminRole/roleId, redirecting a valid Admin to home; remember-me text was not associated with its checkbox. Fixed each root cause. Expired identities remain provisional until the server refresh succeeds. The refresh request sends the current access bearer, which the server verifies (signature/type, allowing only expiry) and matches to the cookie owner before rotating. Cookie-only callers remain backward compatible. Mismatches and invalid signatures return 401 without consuming the legitimate cookie.

Executed unit/API coverage: same-account expired refresh and server identity; wrong account/invalid signature rejected; 7/30-day remember-me cookie and DB expiration; email login/logout and Admin redirect DTO; Google login against a stubbed external verification boundary; no claim of live Google OAuth. Notifications from actual application/rejection and inspection creators plus role/global broadcasts were read as Admin, dealer, customer, provider and ordinary user; private notices and read actions stayed scoped. Test teardown now removes only exact refresh-token records owned by its prefix users.

Browser coverage: real email login, UI remember-me selection, expired access token plus HttpOnly refresh cookie, verified /users/me identity, and Admin dry-run/row selection/explicit confirmation/private profile/audit at 1366 and 390 px. All four browser cases pass. Evidence: C:/Users/Lenovo/AppData/Local/Temp/sello-hardening-1950cf35982b/{refresh-1366.png,refresh-390.png,admin-backfill-1366.png,admin-backfill-390.png,results.json}. Targeted browser integration log: sello-hardening-browser.log, 15/15. Unit/API combined log before browser: sello-hardening-session-after.log, 17/17 (before the additional Admin-login regression). The updated combined count is recorded in the final gate below.

Updated combined targeted run: 23/23 passed, zero skips; sello-hardening-targeted-final.log. Latest browser artifacts: C:/Users/Lenovo/AppData/Local/Temp/sello-hardening-de172cca97f8 (four PNGs and results.json).

## Item 4: review and deployment document

server/docs/dealer-auto-flow-pr.md contains the summary, before/after state-sync table, every changed file classified A/B/C, shared-code impact and risks, external NOT VERIFIED items, backup/replica-set/deploy/dry-run/review/apply/smoke/rollback runbook, manual checklist and client summary. Historical local-only backfill notes are explicitly superseded by the production-capable Admin contract. No remote PR was created or edited.
