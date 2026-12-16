# Dealer, membership and inspection automatic flow

Base: freshly fetched `origin/main`, `3a917f0`. Branch: `codex/dealer-inspection-auto-flow`.
Only local database `sello_test`, replica set `partner-qa`, `127.0.0.1:27151`, is authorized. No push or PR changes.

## Before fixes: executed evidence

- Baseline `node --test`: **95/95 passed**, no skips, 291.29 seconds. The earlier 104/107 counts belong to additional site-content work not present in this main revision.
- New reproduction suite with `SELLO_AUTO_BROWSER=true`: **21 tests, 1 pass, 20 failures, zero cancelled/skipped**. Aggregate parent failures are included in these counts. Legacy auction access passed. Ten dashboard browser checks failed at 1366/390 px because the separate onboarding checklist is absent.
- Log: `C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-before-browser.log`.
- Before state records and ten screenshots: `C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-50cb68d625f2/state-sync.json` and `before-{1366|390}-{newDealer|legacy|googleDealer|applicant|eligible}.png` in the same directory.
- Fixtures have unique ObjectId prefixes and local test markers. Their records are cleaned by owned IDs/owners. The Google-dealer fixture represents an already-registered, email-verified dealer account; this does not constitute a live Google OAuth test.

## State synchronization before fixes

| Chain step | Observed local result | Stop or limitation |
| --- | --- | --- |
| Registration | Five real-shaped records prepared; existing baseline also exercises real dealer registration | Google provider interaction is not executed by fixture construction |
| Dealer role | Active dealer role returned correctly for all five shapes | Navbar sends unverified dealers to Seller Dashboard |
| Verification request | No request correctly means no BusinessMembership; applications create pending records | UI conflates membership application with becoming a dealer |
| Admin queue | Submitted normal and Google-shaped dealer applications appear in the default list | Pending count absent; notification absent |
| Decision | Approved verification plus an active term is represented in the eligible fixture | Further transition tests follow in the fix pass |
| Notification | No Admin application notification is created | Submit/evidence routes do not call a notification service |
| Membership term | No term for new/Google/legacy accounts; approved active fixture has its stored term | No free term is granted during reproduction |
| Feature eligibility | Eligible dealer is automatically eligible; explicit legacy auction access works | Shared server rule is separate from the old dashboard flag |
| Provider record | Eligible fixture still has zero providers after five concurrent membership reads | Provider creation is currently an explicit settings/Admin save only |
| Dashboard visibility | All five accounts load a dashboard, but unverified accounts get a membership-only stub | Early `!dealerInfo.verified` return removes the full sidebar despite eligibility |
| Admin inspection list | No provider belonging to the eligible fixture appears | Missing provisioning connection |
| Public listing | Eligible profile cannot be listed without a provider/service setup | Public setup and visibility checks will be tested after provisioning |

The missing default-list symptom from the live client is not reproduced locally: these local applications do appear. Account identity, UI filters and status refresh must also be checked rather than asserting an unobserved queue failure.

## Existing session storage

Access token and cached user are held in localStorage. Refresh token is an HttpOnly server cookie.
Login/logout currently invalidate only User/Users tags; other account-specific caches can survive identity changes.
There is no cross-tab synchronization or Google disableAutoSelect call in the current session helper. Google-side logout is a separate session and cannot be detected by Sello.

## Remaining execution

Implementation, after-fix state table, scenario a–h verdicts, notification/redirect tests, provider setup/backfill tests, two-context session tests, regression counts and screenshots will be recorded as they execute. No unexecuted case is marked PASS.

`LEGACY_DEALER_GRACE_UNTIL` will remain unset/off. No grace period or new free access is authorized.

## Item 2: dealer dashboard and separate states

The Navbar and legacy Seller Dashboard now route dealer-role accounts to the full Dealer Dashboard independently of the old verification flag. The membership-only early return was removed. Auctions and Vehicle Inspections remain visible in the sidebar with Locked labels when unavailable; their server permissions were not changed. A Dealer onboarding region displays separate verification, paid-term and service-setup states and next actions from server-derived eligibility. The membership request button now says Request Business Membership rather than Apply as a dealer.

Executed: five onboarding/configuration unit tests PASS; all ten dashboard/browser states PASS. Reproduction aggregate is now 13 PASS / 8 FAIL, with the remaining failures in the not-yet-fixed provider, pending-count and notification items. Evidence: `C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-item2.log`, screenshots/state file in `sello-auto-flow-508becd455ad` under the same Temp directory.

The reserved `LEGACY_DEALER_GRACE_UNTIL` configuration is informational and explicitly disabled, even if a date is supplied. No grace entitlement has been implemented. Existing shared eligibility remains the only permission source.

## Resumed provider checkpoint (item 3)

The reported WIP commit was not present in this checkout; the preserved working diff was reviewed and tested before further implementation. Docker is reachable and the guarded tests confirmed writable replica set partner-qa / sello_test.

Automatic deterministic profile creation now runs during approval, payment activation/renewal, reinstatement and authorized complimentary grants, and repairs eligible dashboard reads. Existing provider IDs, services and Admin restrictions remain intact. Empty profiles stay private until service setup is valid; public listing and slots use the same membership and readiness gates. Paid partner services cannot be zero-priced.

Admin now has a searchable owner picker and a paginated read-only gap report. Backfill requires explicit owners and is refused outside non-production sello_test; no production backfill was run. The read-only CLI is server/scripts/reportDealerInspectionGaps.js and accepts only the authorized local test URI.

Executed provider checkpoint: 23 tests passed, zero failed. This invocation explicitly excluded the unfinished application queue/notification tests. It includes five concurrent profile reads, five concurrent backfills, approval, activation, authorized free grant, suspension, reinstatement, cancellation, expiry, paid renewal, verification revocation, public-list/slots agreement, legacy optional-field compatibility, ten dealer dashboard states and the Admin automatic profile/picker at both 1366 and 390 px.

Evidence: C:/Users/Lenovo/AppData/Local/Temp/sello-auto-provider-verified.log. The evidence directory is printed in that log. Initial full reproduction still failed only on the unimplemented pending badge/application notifications (sello-auto-provider-lifecycle.log: 9 pass / 7 fail, including aggregate parents). A first core regression browser run crashed while overlapping the build; that run is not counted as a pass. Existing positive public fixtures now have complete hours and production-shaped exact-prefix-owned records; seed data remains excluded from the inspection directory.

Remaining: queue/badge, lifecycle and submission notifications/redirects; full regression and paired evidence; session/cache/cross-tab work. Safepay delivery and production deployment checks remain unverified. LEGACY_DEALER_GRACE_UNTIL remains off.
