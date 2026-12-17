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

## Notification, queue and submission checkpoint

Business Membership now has an Admin sidebar entry with a permission-gated pending-count badge (15-second refresh). The default review queue is Pending, with an explicit All filter and literal business/name/email search. An existing approved term is not reset by a repeated application; it remains in All rather than being falsely returned to Pending. All five dealer shapes were checked against the corresponding queue.

Application and evidence/resubmission notices target Admin; review, more-information, activation/renewal, reinstatement, suspension/cancellation and complimentary grants notify the dealer. Existing transactional expiry notices remain in place. Inspection customer and partner notices now carry booking references; office notices reach Admin. The shared notification API previously ignored targetRole: a failing real-DB test proved the leak, then role visibility and read ownership were fixed.

Application/evidence submissions show a success toast and return dealers to dashboard membership status. Free booking confirms then opens My inspections; paid booking still proceeds to the gateway. Report completion returns to the appropriate inspection dashboard. The mobile Admin X now closes its menu rather than collapsing behind the overlay. Missing optional plan benefits no longer crash dealer/Admin membership views; older evidence without a path also renders safely.

Executed: expanded API reproduction 15/15; existing payment/expiry/inspection API regression 22/22 including customer/provider notice assertions; focused real submission browser suite 19/19 including both widths, application/evidence success and redirect, pending badge, Admin request-more-info, resubmission, rejection with reason, public page and private notification permissions. Logs: sello-auto-notifications-expanded.log, sello-auto-notifications-core-api.log, sello-auto-submission-ui.log in C:/Users/Lenovo/AppData/Local/Temp. Sandbox QA build passed. Lint matched main at 115 errors / 47 warnings, no added diagnostics (to be repeated at final gate).

Remaining regression finding: the public inspection page's shared auction banner still shows a local seeded auction. This is not counted as a clean public-page pass; seed exclusion in that public read path is next. Full suite and paired evidence remain pending. The Google/session item remains pending.

A documentation read inadvertently echoed the repository's local-only demo password in tool output. No database, OAuth or gateway credential was printed or written; subsequent documentation reads exclude credential lines.

## Regression checkpoint (priority 3)

Final executed command: `node --test --test-concurrency=1`, with SELLO_TEST_URI set to the authorized local sello_test replica set, SELLO_AUTO_BROWSER=true and SELLO_TEST_BUILT_CLIENT=true. **136 tests passed, 0 failed, 0 skipped**, 148.86 seconds. Baseline was 95/95. The original 21-case reproduction subset now passes; its expanded suite has **33/33** passing cases, covering the additional lifecycle, privacy, public-read and Admin/browser scenarios. Do not confuse the separate 21-test API-only/provider invocation with that original 21-case reproduction subset.

The full gate includes existing desktop/mobile registration, evidence, membership, inspection booking, report, PDF download and sharing checks. Registration's external Cloudinary upload boundary is stubbed; its real hosted upload remains a deployment check. Payment replay/recovery cases use locally signed test events and verified-payment fixtures, not a delivered gateway webhook.

Two regression defects were reproduced and fixed: public catalogue/header reads exposed marked seed data; removing an Admin inspection block did not immediately provision a newly eligible dealer. Public auction/catalogue reads now exclude known test/seed records without changing bidding, end processing or private inventory. The override route now invokes the same provisioning hook. A booking redirect remount also cleared the confirmation: the destination now reloads that specific confirmed booking from the authenticated customer's actual bookings instead of trusting client-provided report/payment state.

Both branch and clean main sandbox QA builds passed (`node scripts/build-sandbox-qa.mjs`, from their respective client directories). Final lint comparison: main **115 errors / 47 warnings**, branch **115 / 47**, **zero added diagnostics**. Credential-pattern scan of `git diff main` found no database URI credentials, private keys or live signing-key patterns; no environment file changed. This scan does not erase the earlier local-demo-password read incident documented above.

Evidence:
- Full gate: C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-full-final.log
- Expanded after-fix screenshots/state: C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-edf99444a25b
- Paired comparison run: C:/Users/Lenovo/AppData/Local/Temp/sello-auto-paired-regression.log (21/21 focused tests, with dashboard/picker cases excluded here because they were run in the full gate).
- **22 paired screenshots** at 1366 and 390 px: C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331. See [visual evidence index](dealer-auto-flow-evidence.md).
- Successful final branch build: sello-auto-regression-build.log; clean-main build: sello-auto-main-comparison-build.log (same Temp directory).
- Intentionally failing reproduction logs before their fixes: sello-auto-notice-privacy-before.log, sello-auto-public-seed-before.log, sello-auto-override-before.log. Earlier failing full runs were superseded by the final 136/136 run; only executed final results above are passes.

Main comparison differences are intentional: full dealer dashboard and separate onboarding states, explicit Locked labels, Admin membership navigation/badge, the read-only provider-gap control, and toast/redirect feedback. Navy colors remain unchanged. Before/after screenshot pairs use matched record shapes; exact record IDs and current countdown seconds differ. Main and branch screenshot previews have no socket server in this isolated harness, so the existing connecting notice may appear; this is not reported as a real-time delivery pass.

### State-sync chain after fixes

| Chain | Before | After / executed evidence |
| --- | --- | --- |
| Registration | Existing active Dealer can still be sent to a membership-only stub | Role remains Dealer; local registration/browser flow passes. Real Cloudinary boundary remains unverified |
| Dealer role | Old verification flag controls dashboard/nav | Full dealer dashboard opens independently; new, legacy, Google-shaped, applicant and eligible states tested at both widths |
| Verification request | Stored application without submission feedback | Separate business status/checklist; documents submit/resubmit privately; success feedback and dashboard return |
| Admin queue | No membership sidebar entry/count; default list unfiltered | Permission-gated sidebar/badge; Pending default; explicit All and business/name/email search; five shapes checked without resetting an approved term |
| Decision | Status saved without dealer notice | More-info/reject/approve reason and private in-app notice persist; dealer views tested |
| Notification | No Admin application notice; shared API ignores role target | Application/resubmission, review/lifecycle and inspection notices; role visibility/read authorization tested |
| Payment | Payment and verification already separate | Still separate. Local signed replay/recovery and exactly-once term tests pass; real Safepay E/F are not run |
| Membership term | Eligible state does not provision a provider | Approval, activation, renewal, reinstatement, free grant and override restoration call the shared hook; expiry/stop gates apply immediately |
| Feature eligibility | Shared API rule can disagree with dashboard gate | Dashboard reflects shared rule; explicit legacy auction allowance preserved; stopped/unpaid dealers do not gain new paid access |
| Provider | Zero profiles after repeated eligible reads | Deterministic profile, five-way creation/backfill concurrency, no duplicate created; existing provider IDs/setup preserved |
| Dashboard | Missing inspection navigation/whole sidebar | Dedicated Vehicle Inspections and Business Membership sections, separate setup/verification/term states and next steps |
| Admin inspections | No automatic provider record | Newly eligible dealer appears without typing/copying an ID; optional searchable owner picker; paginated gap report and local-only backfill |
| Public listing / slots | Missing setup connection and seed rows visible | Eligible AND complete setup required; list and slots agree through suspension/cancellation/expiry/revocation/restoration; no marked seed record in the tested inspection directory/header/catalogue lists |
| Booking / report feedback | Inline/no redirect, then new redirect lost local confirmation | Success and correct destination; confirmed booking recovered from the customer's own API records; report-ready/PDF/share checks pass |
| Session / Google logout | Only auth/User cache tags are invalidated; no cross-tab synchronization | **Completed locally in priority 4:** both API slices reset, private storage/state clears, tabs synchronize, server identity is checked in two contexts; real Google OAuth remains a staging check |

### Safety and remaining work

All writes/seeding/tests in this run used only `sello_test` on `127.0.0.1:27151`, replica set partner-qa. No production database was connected, migrated, dropped or backfilled. Read-only post-check confirmed the seeded Admin, authorized-free, customer and inspector accounts remain; six seeded dealers, nine seeded users, five memberships, three providers, four cars and three auctions remain. Completed reproduction markers were cleaned; cleanup only used owned IDs/unique run prefixes. Existing user videos were left untouched. No push, PR edit, tunnel action or production payment occurred. LEGACY_DEALER_GRACE_UNTIL stays off.

Priorities 1–4 are now verified locally. The later session checkpoint below supersedes the earlier pending-session notes. No local implementation item is waiting for another execution pass. No claim is made that Google-side logout can be detected.

Production checks still needed: actual Cloudinary registration upload; real Safepay sandbox purchase/renewal/cancellation with delivered signed webhook (E/F); production replica-set/configuration and scheduled jobs; authorized FREE_MEMBERSHIP_EMAIL; actual public service setup/prices/catalogue; deployment smoke tests and client acceptance. The existing gap report can identify older eligible dealers; this task did not authorize any production backfill, and the write endpoint refuses it outside local sello_test. Native OS sharing and production refunds are not newly verified here.

Client decisions: whether a legacy grace policy should ever be added (currently off), the single authorized production free-email account, and acceptance of provider service/pricing/setup. None was guessed or enabled in code.

Verdict after priority 4: **local implementation and regression complete; production release NOT READY** until the external deployment/payment checks pass.

## Final session checkpoint (priority 4, completed)

Sello login/logout now clears private drafts, cached profiles/history, permissions and both RTK Query slices. An identity boundary remounts account-specific contexts, forms and sockets; a storage revision synchronizes login and logout across tabs without putting credentials in event messages. Google disableAutoSelect is called when available. The signed-in email comes from the server profile and is visible on the account control/identity tooltip and mobile account menu. The old cached-user fallback was removed from the header.

Late API/refresh responses cannot overwrite a changed session. Refresh must retain the current access token's subject: a cookie/response for another account is rejected, and a normal same-account refresh still works. A socket chunk finishing after a session switch cannot reconnect using the older token. Consent and theme preferences remain; account drafts/history clear. Auth resets invoked by render-time guards are deferred out of that render.

Executed:
- **7/7 session unit tests:** anonymous identity after token removal, private storage cleanup with retained consent/theme, deferred cross-tab signal, optional Google SDK call, late-refresh race, different-account refresh rejection, and valid same-account refresh.
- **Desktop and 390 px:** two independent browser contexts, two tabs in the first context, real password authentication against the local API. A and B have different business verification states. The test verifies server user IDs before/after switching, both tabs logged out with HTTP 401, the independent context still B, both first-context tabs becoming B, old private drafts/history absent, B's status displayed rather than cached A, and signed-in email displayed. These are real Sello sessions; Google's SDK disableAutoSelect is a spy, not a live Google OAuth interaction.
- Dedicated account-isolation run: sello-auto-auth-browser.log, 21/21 focused tests. Its screenshots are in C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-92c2c8b5ae58/auth-{1366|390}-account-switch.png.
- **Final complete gate after all code changes: 145/145 passed, 0 failed, 0 skipped**, `node --test --test-concurrency=1`, with both browser suites enabled and only local sello_test. This replaces the earlier 136-test gate. The original baseline was 95; additions account for the higher count. Expanded reproduction/browser suite is now 35 cases, including the original 21-case subset; seven separate session unit tests also run in the full gate.
- Final sandbox build passed: `node scripts/build-sandbox-qa.mjs`, 4116 modules. The production VITE_API_URL HTTPS guard is untouched.

The first post-session full run had one navigation waiting for an unrelated resource's load event (three aggregate failures). The dashboard harness now waits for DOM content and explicit loaded verification/membership/setup values before asserting and taking screenshots; the final full run passed. Earlier failed logs are not passes.

Final authoritative log: C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-full-final.log. Final screenshots/state: C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-cab013f1fcec. The 22 main/branch visual comparisons remain indexed in dealer-auto-flow-evidence.md; they were captured at the priority-3 checkpoint. The final run additionally captures the account-switch screens with the session changes.

Post-run read-only confirmation: nine local seeded users and all six seeded dealers remain, including Admin, free-email, customer and inspector fixtures. Final reproduction markers were cleaned. Tracked work is checkpointed on codex/dealer-inspection-auto-flow; the user's pre-existing videos directory is untouched. No push or PR edit occurred.

### Final per-priority result

| Priority | Result | Evidence / checkpoint |
| --- | --- | --- |
| Auto-created inspection provider | PASS locally | fe39672; lifecycle/transaction/concurrency/backfill/list/slots tests plus final full suite |
| Queue, private notifications and submission redirects | PASS locally | 5b96ce1; real desktop/mobile request, documents, more-info, rejection, success and redirect tests |
| Regression and visual evidence | PASS locally | 5603ca8; 22 paired images, final full gate, sandbox build and zero added lint diagnostics |
| Session/logout and identity isolation | PASS locally | Final session commit; seven unit tests and two-context/two-tab tests at both widths |
| Real gateway delivery / production deployment | BLOCKED / NOT VERIFIED | No real Safepay E/F transaction/webhook delivery was performed; actual Cloudinary/Google OAuth and production configuration/catalogue/smoke checks still require staging |

No additional client decision is required for the completed local code. For rollout, confirm the single production FREE_MEMBERSHIP_EMAIL, retain the current off state of LEGACY_DEALER_GRACE_UNTIL unless separately approved, and approve actual provider service setup/prices. Do not reply Acknowledge to Safepay on the strength of local replay tests alone.

## Final hardening superseding the local-only backfill checkpoint

The earlier item-3 local-only write restriction is historical. The Admin API/UI now supports a reviewed production backfill with ID-only dry-run output, explicit selected owners (maximum 20) plus confirmation, a transaction and audit per created private profile, and repeat/concurrent safety. The CLI remains read-only and local-test guarded. No production apply has been run. See dealer-auto-flow-pr.md for the current contract and deployment runbook, and dealer-hardening-results.md for executed evidence. Public exclusions now use exact marker fields only, never labels or email patterns. Expired same-account refresh is preserved and mismatched cookie identity is rejected server-side.
