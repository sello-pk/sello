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
