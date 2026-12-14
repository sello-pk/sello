# Final bounded membership / inspection fix audit

14 December 2026. Branch `codex/membership-inspection-ready`; main comparison `94d54f8` in a detached worktree. Verdict: **READY FOR REVIEW AND STAGING**. This permits review/staging only, not merge or production certification. No push, remote PR edit, production payment call or production database access was performed.

## Item results

| Item / steps | Expected | Actual | Status | Evidence |
| --- | --- | --- | --- | --- |
| 1a: restore GuideCards, expand/read eight guide pages at 1366 and 390, compare main | Main layout everywhere | Source identical to main; 16 screenshots, 13 exactly identical; three image-only raster differences (max channel delta 10/255), none above threshold 30 | PASS | Guide table below; paired PNGs |
| 1b: restore non-dealer default; run production and dealer tests | Unset enforcement off, DEBUG_AUTH false; dealer rule independent | Main configuration restored exactly; production-default tests and eligibility flag tests pass | PASS | `productionDefaults.test.js`; `dealer eligibility is independent of the non-dealer auction enforcement flag` |
| 1c: restore runtime lock entries; npm ci server/client; suite/build | Only test dependencies differ | Both installs exit 0; only Playwright/core additions; suite 52/52 at this checkpoint; sandbox build passes | PASS | [sello-fix-server-ci.log](C:/Users/Lenovo/AppData/Local/Temp/sello-fix-server-ci.log), [sello-fix-client-ci.log](C:/Users/Lenovo/AppData/Local/Temp/sello-fix-client-ci.log), [sello-fix-baseline-connected.log](C:/Users/Lenovo/AppData/Local/Temp/sello-fix-baseline-connected.log), [sello-fix-1c-build.log](C:/Users/Lenovo/AppData/Local/Temp/sello-fix-1c-build.log) |
| 2: real normal, proxy, legacy, denied, ended/invalid bid tests; no-undef | Accepted 200; forbidden 403; invalid/ended 4xx; no undefined names | Actual competing bid executes proxy; wallet balance verified; all assertions pass; no-undef 0 | PASS | [sello-fix-bidding-2.log](C:/Users/Lenovo/AppData/Local/Temp/sello-fix-bidding-2.log); [sello-fix-no-undef.json](C:/Users/Lenovo/AppData/Local/Temp/sello-fix-no-undef.json); production-only hotfix `44a5f74` |
| 3: 2x2x8 truth table, override assertions, pending-application probe | Automatic both; legacy preserved before first term; terminal states/revoke deny | 32 rows pass; database pending application stays true -> true | PASS | `eligibility truth table:*`; [browser-results.json](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-T4GxW1/browser-results.json) |
| 4: call public list and slots for eight states with/without legacy and explicit revoke | Listed iff slot access permitted | 16 state combinations plus revoke checks agree; suspended provider absent and slots 404 | PASS | `provider eligibility: public listing and slots agree for every membership state`; probes below |
| 5: full suite, desktop/mobile paired regression, lint and builds | No new failures; named pre-existing exclusions retained | 87/87 tests; 108/110 feature browser rows PASS, 2 pre-existing listing-detail FAIL rows; main lint unchanged; builds pass | PASS (named exclusions) | [sello-fix-final-suite-2.log](C:/Users/Lenovo/AppData/Local/Temp/sello-fix-final-suite-2.log); [browser-results.json](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/browser-results.json); [sello-fix-lint-comparison.json](C:/Users/Lenovo/AppData/Local/Temp/sello-fix-lint-comparison.json) |
| 6: update PR description/scope/follow-ups; record limitations | Reviewable current facts, no readiness overclaim | Current file matrix, risks, truth table, screenshots, hotfix and manual gates recorded | PASS | This file; `membership-inspection-pr.md`; `membership-inspection-followups.md` |
| Safepay E/F | Real purchase, renewal, failure and delivered webhook evidence | No real HTTPS host supplied; signed local replay is not a gateway delivery | BLOCKED | Exact inputs below |

This final audit supersedes the earlier review snapshots and their old test counts/defaults. The current non-dealer default is off; the current full suite is 87/87.

## Counts, commands and failures retained

- Connected baseline: **52/52** = 35 unit + 15 API children + 1 Playwright child + 1 integration parent. Initial disconnected attempt was 35 pass / 1 fail because Docker was stopped; the Docker issue was resolved before the connected baseline.
- Final `SELLO_TEST_URI=<authorized Docker sello_test URI> node --test`: **87/87**, 0 fail, 0 skip = 68 unit + 17 API children + 1 Playwright child + 1 integration parent. The single Playwright child runs desktop and 390 px flows. It produced 50 PNGs (30 paired comparisons) and two downloaded PDFs in [browser/PDF evidence](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-l7z5md). Its two console entries are deliberately tested unavailable-share 404 states; zero unexpected browser errors.
- The first final-suite attempt had a test-source encoding error (`·` became `Â·`). Correcting that test edit restored the browser assertion; the full rerun is 87/87. The first bidding run exposed the real ledger create/options bug after the missing import was fixed; the next API run passed. No issue exceeded three attempts.
- `npm ci --prefix server` and `npm ci --prefix client` exited 0. Server lock runtime entries exactly match main; new dependencies are dev-only. Client package files remain identical to main.
- `vite build --mode sandbox` passed at the lock checkpoint. Final feature sandbox build (Google deliberately unconfigured for the authentication regression) passed: 4,111 modules / 38.66 s. Main sandbox build passed: 4,107 modules / 40.53 s. Production HTTPS guard was not weakened. Logs: [sello-fix-feature-build.log](C:/Users/Lenovo/AppData/Local/Temp/sello-fix-feature-build.log), [sello-fix-main-build.log](C:/Users/Lenovo/AppData/Local/Temp/sello-fix-main-build.log).
- Client `eslint .`: **main 115 errors / 47 warnings; feature 115 / 47; zero new or removed normalized diagnostics**. This is a passing comparison, not a clean repository lint result. Controller + engine `no-undef`: 2 undefined mongoose uses before, **0 after**. Evidence: [sello-fix-lint-comparison.json](C:/Users/Lenovo/AppData/Local/Temp/sello-fix-lint-comparison.json), [sello-fix-no-undef.json](C:/Users/Lenovo/AppData/Local/Temp/sello-fix-no-undef.json).
- Paired regression: 110 rows, two variants per row. Every ordinary Admin route was opened read-only at both widths; this does not test every financial action button. The complete row table below retains the two pre-existing public listing-review/auth 401 failures. API-served CSS/CSP was excluded as requested; app/Helmet CSP code was not changed. Vite preview was used for comparisons.

## Bugs fixed / scope decisions

- Import mongoose for auction transactions; save one ledger document with its session rather than treating the options object as a second document. The production-only hotfix `44a5f74` can be cherry-picked independently; eligibility-specific regression tests stay in the regression commit.
- Preserve independent legacy auction approvals / current verified inspection subscriptions during pending, more-info or rejected-never-approved applications.
- Deny all legacy allows after explicit suspension/cancellation, elapsed previous term or revoked verification; explicit feature revoke always wins.
- Load all dealer membership states for public provider filtering; a suspended/expired membership can no longer look absent and bypass via a subscription. Listing and slot access share the same computation.
- Revert the shared GuideCards redesign and non-dealer production default. Restore unrelated SASLprep/semver upgrades, retaining only Playwright test tooling. Each split-out has a reusable patch in `membership-inspection-followups.md`; all three patches passed read-only `git apply --check --ignore-space-change --unidiff-zero` against main.
- Tighten the compatibility probe to supply the actual fixture service ID and require 404 for a hidden provider; a missing-parameter 400 is no longer accepted as eligibility evidence. The valid-service probe was rerun successfully.
- Keep optional Google widget guards, membership/inspection PKR NaN handling, requested automatic dealer eligibility and legacy compatibility. DEBUG_AUTH already defaults false on main; no production path changes from this setting.

## Eligibility truth table

`S` means prior verified active legacy inspection subscription; `M` means prior approved manual auction capability. These are independent allows. `0` means false. Tests cover all four S/M combinations in each row, plus override assertions on every combination.

| Business state | Auctions | Inspections |
| --- | --- | --- |
| None | M | S |
| Pending, no previous active term | M | S |
| More information, no previous active term | M | S |
| Rejected, never approved | M | S |
| Approved current active term | true | true |
| Approved expired previous term | 0 | 0 |
| Admin suspended | 0 | 0 |
| Admin cancelled | 0 | 0 |
| Explicit Admin feature revoke | 0 for revoked feature | 0 for revoked feature |

An inactive/non-dealer account is not eligible by this dealer rule. The legacy subscription allow retains the existing `INSPECTION_BUSINESS_MEMBERSHIP_REQUIRED` setting; it does not create free membership, a new subscription or a badge. Payment and business verification remain separate. Complimentary terms still require the authorized email and an Admin grant through the existing service checks.

## Guide comparison (main left / feature right)

Full viewport pixels are compared with a per-channel difference threshold >30, not perceptual guessing. Every guide below has 0 pixels above that threshold. Strict RGB comparison finds 13/16 exactly identical; the Punjab guide at both widths and mobile estimator differ only within image rendering (mostly one channel step; maximum 10/255). All 225 common built image assets are byte-identical and no source/public asset differs from main. These small raster differences are reported, not represented as literal zero. See `guide-exact-pixels.json` and `guide-asset-check.json` beside the screenshots. Other page comparisons retain raw differences: live auction clocks advance between captures (confirmed in home comparison), and approved auth/eligibility/inspection behavior intentionally differs from broken/older main. The complete table does not claim every screen is byte-identical.

| Guide page | Width | Exact RGB differing pixels | Max channel delta | Pixels above 30 | Paired screenshot |
| --- | --- | --- | --- | --- | --- |
| /car-loan-calculator | 1366 | 0 | 0 | 0 | [1366-car-loan-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-car-loan-guide-compare.png) |
| /car-compare | 1366 | 0 | 0 | 0 | [1366-car-compare-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-car-compare-guide-compare.png) |
| /car-insurance | 1366 | 0 | 0 | 0 | [1366-car-insurance-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-car-insurance-guide-compare.png) |
| /fuel-prices | 1366 | 0 | 0 | 0 | [1366-fuel-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-fuel-guide-compare.png) |
| /vehicle-verification | 1366 | 0 | 0 | 0 | [1366-verification-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-verification-guide-compare.png) |
| /car-estimator | 1366 | 0 | 0 | 0 | [1366-estimator-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-estimator-guide-compare.png) |
| /auctions | 1366 | 0 | 0 | 0 | [1366-auction-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-auction-guide-compare.png) |
| /vehicle-verification/punjab | 1366 | 109228 | 10 | 0 | [1366-province-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-province-guide-compare.png) |
| /car-loan-calculator | 390 | 0 | 0 | 0 | [390-car-loan-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-car-loan-guide-compare.png) |
| /car-compare | 390 | 0 | 0 | 0 | [390-car-compare-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-car-compare-guide-compare.png) |
| /car-insurance | 390 | 0 | 0 | 0 | [390-car-insurance-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-car-insurance-guide-compare.png) |
| /fuel-prices | 390 | 0 | 0 | 0 | [390-fuel-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-fuel-guide-compare.png) |
| /vehicle-verification | 390 | 0 | 0 | 0 | [390-verification-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-verification-guide-compare.png) |
| /car-estimator | 390 | 354 | 1 | 0 | [390-estimator-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-estimator-guide-compare.png) |
| /auctions | 390 | 0 | 0 | 0 | [390-auction-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-auction-guide-compare.png) |
| /vehicle-verification/punjab | 390 | 48203 | 9 | 0 | [390-province-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-province-guide-compare.png) |

## All changed files vs main

A = feature/test/docs; B = shared implementation; C = auction consumers of requested eligibility plus bidding hotfix. **60 files: A 37 / B 16 / C 7.**

| File | Status | Class | Change | Recommendation |
| --- | --- | --- | --- | --- |
| `client/src/components/Footer.jsx` | M | B | Office address becomes a Google Maps link; address/phone values stay the same. | KEEP |
| `client/src/components/auction/AuctionBidBlock.jsx` | M | C | Dealer hasAuctionAccess reads computed auctions; non-dealer approval and verified-token checks remain. | KEEP (required eligibility integration) |
| `client/src/components/features/CarInspection/InspectionLoading.jsx` | A | A | Membership/inspection-specific implementation and UI. | KEEP |
| `client/src/components/features/CarInspection/InspectionLocationMap.jsx` | M | A | Membership/inspection-specific implementation and UI. | KEEP |
| `client/src/components/features/CarInspection/InspectionProviderBookings.jsx` | M | A | Membership/inspection-specific implementation and UI. | KEEP |
| `client/src/components/features/CarInspection/InspectionReport.jsx` | M | A | Membership/inspection-specific implementation and UI. | KEEP |
| `client/src/components/features/CarInspection/inspectionProviderDefaults.js` | A | A | Membership/inspection-specific implementation and UI. | KEEP |
| `client/src/components/features/CarInspection/inspectionStyles.js` | A | A | Membership/inspection-specific implementation and UI. | KEEP |
| `client/src/components/features/profile/BusinessMembershipPanel.jsx` | M | B | Adds accurate paid/pending-approval messages; finite-money fallback; omitted legacy discount defaults to zero. | KEEP |
| `client/src/components/sections/profile/ProfileHero.jsx` | M | B | Dealer auction CTA reads server-computed eligibility; individual capability path stays unchanged. | KEEP |
| `client/src/components/shared/RouteGuards.jsx` | M | B | Only AuctionCapabilityRoute now uses dealer auction/auctionSubmissions eligibility. | KEEP |
| `client/src/pages/admin/BusinessMembershipAdmin.jsx` | M | A | Paid-order alert, computed eligibility, access override and legacy report. | KEEP |
| `client/src/pages/admin/InspectionMarketplaceAdmin.jsx` | M | A | Membership/inspection-specific implementation and UI. | KEEP |
| `client/src/pages/admin/InspectionProviderForm.jsx` | M | A | Membership/inspection-specific implementation and UI. | KEEP |
| `client/src/pages/auth/Login.jsx` | M | B | Mounts GoogleAuthButton only when VITE_GOOGLE_CLIENT_ID is configured. | KEEP |
| `client/src/pages/auth/SignUp.jsx` | M | B | Same optional Google widget guard as Login. | KEEP |
| `client/src/pages/dashboards/DealerDashboard.jsx` | M | B | Queries computed eligibility, conditionally displays auction/inspection tools and auction submission CTA; enables inspection self-service setup. | KEEP |
| `client/src/pages/features/InspectionMarketplace.jsx` | M | A | Membership/inspection-specific implementation and UI. | KEEP |
| `client/src/pages/features/SharedInspectionReport.jsx` | A | A | Membership/inspection-specific implementation and UI. | KEEP |
| `client/src/pages/features/auctions/Actions.jsx` | M | C | Dealer auction CTA uses computed auctions rather than manual capability only. | KEEP (required eligibility integration) |
| `client/src/pages/features/auctions/BuyerTransactions.jsx` | M | C | Dealer access Boolean uses computed auctions. | KEEP (required eligibility integration) |
| `client/src/pages/features/auctions/CarDetail.jsx` | M | C | Dealer bidding UI uses computed auctions. | KEEP (required eligibility integration) |
| `client/src/pages/features/auctions/TokenPayment.jsx` | M | C | Dealer token-payment access Boolean uses computed auctions. | KEEP (required eligibility integration) |
| `client/src/redux/services/businessMembershipApi.js` | M | A | Membership/inspection-specific implementation and UI. | KEEP |
| `client/src/redux/services/inspectionApi.js` | M | A | Membership/inspection-specific implementation and UI. | KEEP |
| `client/src/routes/AppRouter.jsx` | M | B | Adds lazy SharedInspectionReport and /inspection-report/:token only. | KEEP |
| `server/.env.example` | M | A | Documents canonical FREE_MEMBERSHIP_EMAIL name; runtime legacy alias remains. | KEEP |
| `server/controllers/auctionController.js` | M | C | Submission helper becomes async computed eligibility; adds dealer check before token-payment submission. Cherry-pickable bid hotfix imports mongoose and saves ledger documents with the transaction session. | KEEP (required eligibility integration) |
| `server/controllers/safepayWebhookController.js` | M | B | Selects fulfillment.status and early-acknowledges already-fulfilled paid business_membership orders only. | KEEP |
| `server/controllers/userDomainController.js` | M | B | Auction-access owner response adds computed dealer eligibility and selects status/subscription/override fields. | KEEP |
| `server/docs/inspection-ui-audit.md` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/docs/membership-inspection-deployment.md` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/docs/membership-inspection-followups.md` | A | A | Feature audit evidence, documentation or regression harness. | KEEP |
| `server/docs/membership-inspection-pr.md` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/docs/membership-inspection-review.md` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/docs/membership-inspection-scope-audit.md` | A | A | Audit-only evidence/harness; not imported by production startup. | KEEP |
| `server/docs/production-environment-inventory.md` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/middlewares/authMiddleware.js` | M | B | Dealer branch calls computed eligibility before accepting bids; other roles retain the previous evaluator and membership gate. | KEEP |
| `server/models/businessMembershipModel.js` | M | A | Membership/inspection-specific implementation and UI. | KEEP |
| `server/models/inspectionMarketplaceModel.js` | M | A | Membership/inspection-specific implementation and UI. | KEEP |
| `server/models/paymentOrderModel.js` | M | B | Adds optional fulfillmentRetryAfter Date. | KEEP |
| `server/models/userModel.js` | M | B | Adds optional dealerFeatureBlocks.auctions and inspections booleans defaulting false. | KEEP |
| `server/package-lock.json` | M | B | Playwright and playwright-core dev-only additions; all runtime entries restored to main. | KEEP test tooling only |
| `server/package.json` | M | B | Adds Playwright as a devDependency only. | KEEP |
| `server/routes/businessMembershipRoutes.js` | M | A | Membership admin/request/approval/recovery/audit and legacy eligibility APIs. | KEEP |
| `server/routes/inspectionMarketplaceRoutes.js` | M | A | Inspection eligibility, validation, self-service settings and private sharing. | KEEP |
| `server/scripts/preflightInspectionShareIndex.js` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/scripts/scopeAuditApi.mjs` | A | A | Audit-only evidence/harness; not imported by production startup. | KEEP |
| `server/scripts/scopeAuditBrowser.mjs` | A | A | Audit-only evidence/harness; not imported by production startup. | KEEP |
| `server/server.js` | M | B | Starts membership expiry and paid-order reconciliation on connect; runs each minute; clears timer at shutdown. | KEEP |
| `server/services/auctionEngine.js` | M | C | Proxy bidding loads dealer eligibility and disables ineligible dealer proxies; non-dealer evaluator stays. | KEEP (required eligibility integration) |
| `server/services/businessMembership.js` | M | A | Atomic term fulfillment, expiry and paid-order reconciliation. | KEEP |
| `server/services/businessMembershipRules.js` | M | A | Free-email canonical name with legacy alias fallback. | KEEP |
| `server/services/dealerFeatureEligibility.js` | A | A | Shared automatic eligibility, explicit revoke/terminal-term denial, and preservation of pre-term legacy applications. | KEEP |
| `server/services/inspectionProviderEligibility.js` | M | A | Public list and slot endpoints use the same membership states and shared eligibility rule. | KEEP |
| `server/tests/businessMembership.integration.test.js` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/tests/businessMembershipRules.test.js` | M | A | Feature-specific audit/test/documentation. | KEEP |
| `server/tests/dealerFeatureEligibility.test.js` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/tests/productionDefaults.test.js` | A | A | Tests main-compatible off default, DEBUG_AUTH false, and suspended legacy membership denial. | KEEP |
| `server/tests/safepayMembershipReplay.test.js` | A | A | Feature-specific audit/test/documentation. | KEEP |

Identical to main again: `client/src/components/common/GuideCards.jsx` and `server/config/index.js`. Client package/lock files are also identical to main. Restored server runtime dependency records match main; the server package/lock files differ only by Playwright test tooling.

## Shared files: consumers, necessity and risk

| File | Change | Why | Consumers | Risk | Recommendation |
| --- | --- | --- | --- | --- | --- |
| `client/src/components/Footer.jsx` | Office address becomes a Google Maps link; address/phone values stay the same. | Public service/contact checklist. | Public-site footer across home, listings, profile and service pages. | Low: external navigation only when the link is selected. | KEEP |
| `client/src/components/features/profile/BusinessMembershipPanel.jsx` | Adds accurate paid/pending-approval messages; finite-money fallback; omitted legacy discount defaults to zero. | Expose paid-but-not-activated state and avoid PKR NaN without calling unknown amounts free. | Dealer/garage membership, Admin BusinessMembershipAdmin imports the formatter and controls; existing resale/pricing/customer tools in this panel. | Low/medium: finite numeric prices unchanged; numeric strings become Not available; known discount arithmetic remains display-only. No shared app-wide currency utility changed. | KEEP |
| `client/src/components/sections/profile/ProfileHero.jsx` | Dealer auction CTA reads server-computed eligibility; individual capability path stays unchanged. | Required automatic dealer eligibility must be visible on profile too. | All authenticated profile roles and auction-access requests. | Medium: depends on additive backend response being deployed first; dealer CTA changes intentionally. | KEEP |
| `client/src/components/shared/RouteGuards.jsx` | Only AuctionCapabilityRoute now uses dealer auction/auctionSubmissions eligibility. | Enforce the same dealer rule for watchlist navigation. | Auction watchlist; other Protected/Admin/Dealer guards in this file are unchanged. | Medium/high: older backend response hides dealer routes; verify legacy additional allows. | KEEP |
| `client/src/pages/auth/Login.jsx` | Mounts GoogleAuthButton only when VITE_GOOGLE_CLIENT_ID is configured. | Without the provider, Google hooks crash the entire password-login page. | Password login and all role redirects; configured Google flow retains its existing code. | Low: intentional fix for optional integration being absent; actual Google OAuth delivery is not tested. | KEEP |
| `client/src/pages/auth/SignUp.jsx` | Same optional Google widget guard as Login. | Keep ordinary and dealer registration reachable with Google unconfigured. | Individual signup, dealer signup entry point and inspection-return signup. | Low: configured Google branch unchanged; upload delivery remains a separate integration. | KEEP |
| `client/src/pages/dashboards/DealerDashboard.jsx` | Queries computed eligibility, conditionally displays auction/inspection tools and auction submission CTA; enables inspection self-service setup. | Client explicitly requires both features to appear automatically, with immediate state gating. | Dealer dashboard and its post-ad, listings, messages, payments, analytics and settings tabs. | Medium/high: shared shell and new polling query; backend-first rollout required. Existing ordinary tabs retain their handlers. | KEEP |
| `client/src/routes/AppRouter.jsx` | Adds lazy SharedInspectionReport and /inspection-report/:token only. | Public read-only shared inspection links. | Central route table; all existing route paths remain unchanged. | Low: additive public route. Inspect bundle/auth privacy separately; existing guards are not removed. | KEEP |
| `server/controllers/safepayWebhookController.js` | Selects fulfillment.status and early-acknowledges already-fulfilled paid business_membership orders only. | Idempotent membership webhook replay handling. | Shared Safepay dispatcher for business membership, inspection booking, featured listings and auction membership. | Medium: money path; type-specific guard leaves other fulfillers unchanged by inspection. Other product gateway E2E is not covered here. | KEEP |
| `server/controllers/userDomainController.js` | Auction-access owner response adds computed dealer eligibility and selects status/subscription/override fields. | Single backend source for profile, sidebar and auction CTAs. | Authenticated auction-access status; other profile/user controller methods are untouched. | Medium: extra indexed membership lookup; backend-first rollout; no load test. | KEEP |
| `server/middlewares/authMiddleware.js` | Dealer branch calls computed eligibility before accepting bids; other roles retain the previous evaluator and membership gate. | Backend enforcement of the client-required automatic dealer rule. | Auction bid/proxy/buy-now protected actions; general authentication stays unchanged. | High: intentional dealer access change; must preserve manual legacy paths and financial token/wallet checks. Production non-dealer default change is separate. | KEEP |
| `server/models/paymentOrderModel.js` | Adds optional fulfillmentRetryAfter Date. | Bounded retries for paid business memberships awaiting fulfillment. | All payment-order product types share the model. | Low schema risk: no removed/type/required changes; job filters business_membership only. | KEEP |
| `server/models/userModel.js` | Adds optional dealerFeatureBlocks.auctions and inspections booleans defaulting false. | Explicit Admin revocation must override automatic/legacy allows. | All user roles, profiles and auth serialize this shared model. | Low/medium: additive fields default false; older documents are retained. | KEEP |
| `server/package.json` | Adds Playwright as a devDependency only. | Reproducible browser integration tests. | Developer/CI installs; not production code when dev dependencies are omitted. | Low: Playwright needs supported Node/Chrome; no runtime imports in production entrypoints. | KEEP |
| `server/package-lock.json` | Adds Playwright/core dev-only; runtime SASLprep/semver entries restored to main. | Reproducible browser tests. | All server installs. | Low: no runtime upgrade remains; npm ci and full suite passed. | KEEP test tooling only |
| `server/server.js` | Starts membership expiry and paid-order reconciliation on connect; runs each minute; clears timer at shutdown. | Automatic expiry and recovery are explicit requirements. | Shared API startup/shutdown and database workload; existing inspection hold job remains. | Medium operational risk: one job per instance, additive DB load; atomic expiry/reconciliation tests cover duplicate execution, not production load. | KEEP |

## Auction consumers: necessity and risk

| File | Change | Consumers | Why / risk | Recommendation |
| --- | --- | --- | --- | --- |
| `client/src/components/auction/AuctionBidBlock.jsx` | Dealer hasAuctionAccess reads computed auctions; non-dealer approval and verified-token checks remain. | Inline bids on marketplace listing detail and full-auction link. | Medium/high: real-bid path; client-required eligibility integration. | KEEP: the client explicitly requires auctions to follow automatic dealer membership/verification eligibility. |
| `client/src/pages/features/auctions/Actions.jsx` | Dealer auction CTA uses computed auctions rather than manual capability only. | Public auction landing/listing and registration CTAs. | Medium: visible dealer CTA changes; anonymous content unchanged. | KEEP: the client explicitly requires auctions to follow automatic dealer membership/verification eligibility. |
| `client/src/pages/features/auctions/BuyerTransactions.jsx` | Dealer access Boolean uses computed auctions. | Auction transaction/token history and access-related actions. | Medium: must keep history visible while restricting new access. | KEEP: the client explicitly requires auctions to follow automatic dealer membership/verification eligibility. |
| `client/src/pages/features/auctions/CarDetail.jsx` | Dealer bidding UI uses computed auctions. | Auction vehicle detail, bids and wallet/token actions. | High: intentional access change; backend/token/wallet enforcement remains necessary. | KEEP: the client explicitly requires auctions to follow automatic dealer membership/verification eligibility. |
| `client/src/pages/features/auctions/TokenPayment.jsx` | Dealer token-payment access Boolean uses computed auctions. | Auction deposit/token payment page. | High: access to a separate payment UI; no fees or gateway code changed. | KEEP: the client explicitly requires auctions to follow automatic dealer membership/verification eligibility. |
| `server/controllers/auctionController.js` | Submission helper becomes async computed eligibility; adds dealer check before token-payment submission. | Auction submission/update and token deposits; bidding hotfix imports mongoose and fixes session-bound ledger saves. | High: intentionally stops ineligible dealers; normal/proxy/legacy bids tested against partner-qa; non-dealer default restored to main. | KEEP: the client explicitly requires auctions to follow automatic dealer membership/verification eligibility. |
| `server/services/auctionEngine.js` | Proxy bidding loads dealer eligibility and disables ineligible dealer proxies; non-dealer evaluator stays. | Automatic/proxy bids, auction outcomes and wallet side effects. | High: engine path; actual competing bids execute the automatic proxy and verify the resulting amount/bidder; external settlement remains unverified. | KEEP: the client explicitly requires auctions to follow automatic dealer membership/verification eligibility. |

## Paired regression rows

Expected: existing pages remain usable, backend permission gates hold, named approved feature fixes are visible. Main failures are retained as comparison evidence. Screenshots are main left / feature right.

| Page | Width | Main | Feature actual / status | Raw pixel difference | Evidence |
| --- | --- | --- | --- | --- | --- |
| login | 1366 | FAIL | PASS | 4.492% | [1366-login-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-login-compare.png) |
| sign-up | 1366 | FAIL | PASS | 5.715% | [1366-sign-up-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-sign-up-compare.png) |
| home | 1366 | PASS | PASS | 0.007% | [1366-home-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-home-compare.png) |
| listings | 1366 | PASS | PASS | 0.004% | [1366-listings-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-listings-compare.png) |
| listing-detail | 1366 | FAIL | FAIL (pre-existing excluded review/auth 401s) | 0.003% | [1366-listing-detail-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-listing-detail-compare.png) |
| auctions | 1366 | PASS | PASS | 0.077% | [1366-auctions-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-auctions-compare.png) |
| auction-detail | 1366 | PASS | PASS | 0.013% | [1366-auction-detail-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-auction-detail-compare.png) |
| password-login | 1366 | FAIL | PASS | N/A | [1366-password-login-feature.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-password-login-feature.png) |
| car-loan-guide | 1366 | PASS | PASS | 0% | [1366-car-loan-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-car-loan-guide-compare.png) |
| car-compare-guide | 1366 | PASS | PASS | 0% | [1366-car-compare-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-car-compare-guide-compare.png) |
| car-insurance-guide | 1366 | PASS | PASS | 0% | [1366-car-insurance-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-car-insurance-guide-compare.png) |
| fuel-guide | 1366 | PASS | PASS | 0% | [1366-fuel-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-fuel-guide-compare.png) |
| verification-guide | 1366 | PASS | PASS | 0% | [1366-verification-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-verification-guide-compare.png) |
| estimator-guide | 1366 | PASS | PASS | 0% | [1366-estimator-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-estimator-guide-compare.png) |
| auction-guide | 1366 | PASS | PASS | 0% | [1366-auction-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-auction-guide-compare.png) |
| province-guide | 1366 | PASS | PASS | 0% | [1366-province-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-province-guide-compare.png) |
| profile | 1366 | PASS | PASS | 0.006% | [1366-profile-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-profile-compare.png) |
| dealer-dashboard | 1366 | PASS | PASS | 0.003% | [1366-dealer-dashboard-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-dealer-dashboard-compare.png) |
| dealer-post-ad | 1366 | PASS | PASS | 0.004% | [1366-dealer-post-ad-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-dealer-post-ad-compare.png) |
| dealer-listings | 1366 | PASS | PASS | 0.056% | [1366-dealer-listings-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-dealer-listings-compare.png) |
| dealer-messages | 1366 | PASS | PASS | 0.003% | [1366-dealer-messages-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-dealer-messages-compare.png) |
| dealer-payments | 1366 | PASS | PASS | 0.009% | [1366-dealer-payments-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-dealer-payments-compare.png) |
| dealer-analytics | 1366 | PASS | PASS | 0.006% | [1366-dealer-analytics-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-dealer-analytics-compare.png) |
| dealer-settings | 1366 | PASS | PASS | 0.007% | [1366-dealer-settings-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-dealer-settings-compare.png) |
| dealer-auctions | 1366 | PASS | PASS | 0.007% | [1366-dealer-auctions-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-dealer-auctions-compare.png) |
| auction-transactions | 1366 | PASS | PASS | 0.059% | [1366-auction-transactions-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-auction-transactions-compare.png) |
| auction-token | 1366 | PASS | PASS | 0.01% | [1366-auction-token-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-auction-token-compare.png) |
| auction-watchlist | 1366 | PASS | PASS | 0.002% | [1366-auction-watchlist-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-auction-watchlist-compare.png) |
| admin-dashboard | 1366 | PASS | PASS | 0% | [1366-admin-dashboard-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-dashboard-compare.png) |
| admin-users | 1366 | PASS | PASS | 0% | [1366-admin-users-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-users-compare.png) |
| admin-listings | 1366 | PASS | PASS | 0% | [1366-admin-listings-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-listings-compare.png) |
| admin-valuations | 1366 | PASS | PASS | 0% | [1366-admin-valuations-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-valuations-compare.png) |
| admin-dealers | 1366 | PASS | PASS | 0% | [1366-admin-dealers-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-dealers-compare.png) |
| admin-categories | 1366 | PASS | PASS | 0% | [1366-admin-categories-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-categories-compare.png) |
| admin-blogs | 1366 | PASS | PASS | 0% | [1366-admin-blogs-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-blogs-compare.png) |
| admin-blogs-categories | 1366 | PASS | PASS | 0% | [1366-admin-blogs-categories-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-blogs-categories-compare.png) |
| admin-blogs-comments | 1366 | PASS | PASS | 0% | [1366-admin-blogs-comments-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-blogs-comments-compare.png) |
| admin-blogs-media | 1366 | PASS | PASS | 0% | [1366-admin-blogs-media-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-blogs-media-compare.png) |
| admin-promotions | 1366 | PASS | PASS | 0% | [1366-admin-promotions-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-promotions-compare.png) |
| admin-notifications | 1366 | PASS | PASS | 0% | [1366-admin-notifications-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-notifications-compare.png) |
| admin-payments | 1366 | PASS | PASS | 0% | [1366-admin-payments-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-payments-compare.png) |
| admin-analytics | 1366 | PASS | PASS | 0% | [1366-admin-analytics-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-analytics-compare.png) |
| admin-activity-log | 1366 | PASS | PASS | 0% | [1366-admin-activity-log-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-activity-log-compare.png) |
| admin-account-deletion-requests | 1366 | PASS | PASS | 0% | [1366-admin-account-deletion-requests-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-account-deletion-requests-compare.png) |
| admin-chat-monitoring | 1366 | PASS | PASS | 0% | [1366-admin-chat-monitoring-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-chat-monitoring-compare.png) |
| admin-support-chat | 1366 | PASS | PASS | 0% | [1366-admin-support-chat-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-support-chat-compare.png) |
| admin-customer-requests | 1366 | PASS | PASS | 0% | [1366-admin-customer-requests-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-customer-requests-compare.png) |
| admin-banners | 1366 | PASS | PASS | 0% | [1366-admin-banners-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-banners-compare.png) |
| admin-testimonials | 1366 | PASS | PASS | 0% | [1366-admin-testimonials-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-testimonials-compare.png) |
| admin-auctions | 1366 | PASS | PASS | 0% | [1366-admin-auctions-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-auctions-compare.png) |
| admin-settings | 1366 | PASS | PASS | 0% | [1366-admin-settings-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-admin-settings-compare.png) |
| bid-automatic | 1366 | FAIL | PASS HTTP 200 (UI click) | N/A | [1366-bid-automatic-feature.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-bid-automatic-feature.png) |
| bid-legacy | 1366 | FAIL | PASS HTTP 200 (UI click) | N/A | [1366-bid-legacy-feature.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-bid-legacy-feature.png) |
| bid-ineligible | 1366 | FAIL | PASS HTTP 403 (browser API bypass attempt) | N/A | [1366-bid-ineligible-feature.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-bid-ineligible-feature.png) |
| old-inspection-report | 1366 | PASS | PASS | 7.255% | [1366-old-inspection-report-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/1366-old-inspection-report-compare.png) |
| login | 390 | FAIL | PASS | 13.929% | [390-login-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-login-compare.png) |
| sign-up | 390 | FAIL | PASS | 15.089% | [390-sign-up-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-sign-up-compare.png) |
| home | 390 | PASS | PASS | 0.018% | [390-home-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-home-compare.png) |
| listings | 390 | PASS | PASS | 0% | [390-listings-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-listings-compare.png) |
| listing-detail | 390 | FAIL | FAIL (pre-existing excluded review/auth 401s) | 0.009% | [390-listing-detail-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-listing-detail-compare.png) |
| auctions | 390 | PASS | PASS | 0.053% | [390-auctions-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-auctions-compare.png) |
| auction-detail | 390 | PASS | PASS | 0.007% | [390-auction-detail-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-auction-detail-compare.png) |
| password-login | 390 | FAIL | PASS | N/A | [390-password-login-feature.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-password-login-feature.png) |
| car-loan-guide | 390 | PASS | PASS | 0% | [390-car-loan-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-car-loan-guide-compare.png) |
| car-compare-guide | 390 | PASS | PASS | 0% | [390-car-compare-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-car-compare-guide-compare.png) |
| car-insurance-guide | 390 | PASS | PASS | 0% | [390-car-insurance-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-car-insurance-guide-compare.png) |
| fuel-guide | 390 | PASS | PASS | 0% | [390-fuel-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-fuel-guide-compare.png) |
| verification-guide | 390 | PASS | PASS | 0% | [390-verification-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-verification-guide-compare.png) |
| estimator-guide | 390 | PASS | PASS | 0% | [390-estimator-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-estimator-guide-compare.png) |
| auction-guide | 390 | PASS | PASS | 0% | [390-auction-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-auction-guide-compare.png) |
| province-guide | 390 | PASS | PASS | 0% | [390-province-guide-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-province-guide-compare.png) |
| profile | 390 | PASS | PASS | 0.03% | [390-profile-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-profile-compare.png) |
| dealer-dashboard | 390 | PASS | PASS | 0.032% | [390-dealer-dashboard-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-dealer-dashboard-compare.png) |
| dealer-post-ad | 390 | PASS | PASS | 0.037% | [390-dealer-post-ad-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-dealer-post-ad-compare.png) |
| dealer-listings | 390 | PASS | PASS | 0.029% | [390-dealer-listings-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-dealer-listings-compare.png) |
| dealer-messages | 390 | PASS | PASS | 0.025% | [390-dealer-messages-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-dealer-messages-compare.png) |
| dealer-payments | 390 | PASS | PASS | 0.017% | [390-dealer-payments-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-dealer-payments-compare.png) |
| dealer-analytics | 390 | PASS | PASS | 0.008% | [390-dealer-analytics-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-dealer-analytics-compare.png) |
| dealer-settings | 390 | PASS | PASS | 0.01% | [390-dealer-settings-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-dealer-settings-compare.png) |
| dealer-auctions | 390 | PASS | PASS | 0.014% | [390-dealer-auctions-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-dealer-auctions-compare.png) |
| auction-transactions | 390 | PASS | PASS | 0.015% | [390-auction-transactions-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-auction-transactions-compare.png) |
| auction-token | 390 | PASS | PASS | 0.005% | [390-auction-token-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-auction-token-compare.png) |
| auction-watchlist | 390 | PASS | PASS | 0.03% | [390-auction-watchlist-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-auction-watchlist-compare.png) |
| admin-dashboard | 390 | PASS | PASS | 0% | [390-admin-dashboard-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-dashboard-compare.png) |
| admin-users | 390 | PASS | PASS | 0% | [390-admin-users-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-users-compare.png) |
| admin-listings | 390 | PASS | PASS | 0% | [390-admin-listings-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-listings-compare.png) |
| admin-valuations | 390 | PASS | PASS | 0% | [390-admin-valuations-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-valuations-compare.png) |
| admin-dealers | 390 | PASS | PASS | 0% | [390-admin-dealers-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-dealers-compare.png) |
| admin-categories | 390 | PASS | PASS | 0% | [390-admin-categories-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-categories-compare.png) |
| admin-blogs | 390 | PASS | PASS | 0% | [390-admin-blogs-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-blogs-compare.png) |
| admin-blogs-categories | 390 | PASS | PASS | 0% | [390-admin-blogs-categories-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-blogs-categories-compare.png) |
| admin-blogs-comments | 390 | PASS | PASS | 0% | [390-admin-blogs-comments-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-blogs-comments-compare.png) |
| admin-blogs-media | 390 | PASS | PASS | 0% | [390-admin-blogs-media-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-blogs-media-compare.png) |
| admin-promotions | 390 | PASS | PASS | 0% | [390-admin-promotions-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-promotions-compare.png) |
| admin-notifications | 390 | PASS | PASS | 0% | [390-admin-notifications-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-notifications-compare.png) |
| admin-payments | 390 | PASS | PASS | 0% | [390-admin-payments-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-payments-compare.png) |
| admin-analytics | 390 | PASS | PASS | 0% | [390-admin-analytics-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-analytics-compare.png) |
| admin-activity-log | 390 | PASS | PASS | 0% | [390-admin-activity-log-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-activity-log-compare.png) |
| admin-account-deletion-requests | 390 | PASS | PASS | 0% | [390-admin-account-deletion-requests-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-account-deletion-requests-compare.png) |
| admin-chat-monitoring | 390 | PASS | PASS | 0% | [390-admin-chat-monitoring-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-chat-monitoring-compare.png) |
| admin-support-chat | 390 | PASS | PASS | 0% | [390-admin-support-chat-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-support-chat-compare.png) |
| admin-customer-requests | 390 | PASS | PASS | 0% | [390-admin-customer-requests-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-customer-requests-compare.png) |
| admin-banners | 390 | PASS | PASS | 0% | [390-admin-banners-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-banners-compare.png) |
| admin-testimonials | 390 | PASS | PASS | 0% | [390-admin-testimonials-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-testimonials-compare.png) |
| admin-auctions | 390 | PASS | PASS | 0% | [390-admin-auctions-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-auctions-compare.png) |
| admin-settings | 390 | PASS | PASS | 0% | [390-admin-settings-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-admin-settings-compare.png) |
| bid-automatic | 390 | FAIL | PASS HTTP 200 (UI click) | N/A | [390-bid-automatic-feature.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-bid-automatic-feature.png) |
| bid-legacy | 390 | FAIL | PASS HTTP 200 (UI click) | N/A | [390-bid-legacy-feature.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-bid-legacy-feature.png) |
| bid-ineligible | 390 | FAIL | PASS HTTP 403 (browser API bypass attempt) | N/A | [390-bid-ineligible-feature.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-bid-ineligible-feature.png) |
| old-inspection-report | 390 | PASS | PASS | 21.389% | [390-old-inspection-report-compare.png](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-MfwvJo/390-old-inspection-report-compare.png) |

## Data safety, compatibility and evidence limits

All test hosts use only `127.0.0.1:27151/sello_test`, replica set `partner-qa`. The connected hello check returned isWritablePrimary true. No app real database or Atlas connection was used. Harness guards remain; fixture insertion/upserts carry unique run markers and cleanup uses exact marker filters inside sello_test. No database drop, destructive migration, broad cleanup or real email/SMS was performed. Paired-host cleanup totals are in browser-results.json. Existing data tests load old-shaped dealers, offers and inspections. This bounded pass changes no schema files; prior additive-schema audit found no removed/renamed/type-required changes. Legacy manual flags are retained. A targeted diff scan found no credentialed MongoDB URI, private key or live Stripe key pattern; no environment file or evidence artifact is committed. This is not a claim that a pattern scan can identify every possible secret.

## Remaining external / manual gates

- **Safepay E/F BLOCKED:** supply a real public HTTPS tunnel host and confirm sandbox webhook registration at `/api/billing/webhook/safepay`. In the test process configure `SAFEPAY_SANDBOX_ENABLED`, `SAFEPAY_SANDBOX_PUBLIC_KEY`, `SAFEPAY_SANDBOX_SECRET_KEY`, `SAFEPAY_SANDBOX_INTENT`, `SAFEPAY_SANDBOX_WEBHOOK_SECRET`, `SAFEPAY_SANDBOX_RETURN_URL` through secure configuration. Real sandbox purchase, renewal, cancelled/failed checkout, delivered webhook, Admin payment and exactly-one term change are NOT VERIFIED. Signed local replay/recovery tests do not replace gateway delivery.
- **Real Cloudinary upload NOT VERIFIED:** an approved staging account/session and authorized Cloudinary test destination are needed. Registration tests substitute only the external uploader boundary.
- **Production replica set, backup/index preflight and catalogue NOT VERIFIED:** authorized operations evidence is required; local eight-offer policy/browser tests do not prove the live catalogue. Review privacy/refund/service/terms, office address/phone and 8+ actual priced/described offers on staging/live before acknowledgement. No production access is required in this bounded pass.
- **Every Admin financial action UI NOT VERIFIED:** supply a staging environment with approved test roles/funds and execute the manual checklist in the PR description. Read-only rendering of 23 Admin pages is not payment/refund/payout CRUD coverage.
- Existing lint debt and public listing review 401 / API-served CSS-CSP issues remain outside this bounded pass; strict merge/release gates still need the owners’ decision.

## Client-facing summary and stop

The local fixes and automated coverage are ready for review/staging. Approved active dealers receive both features automatically; legacy applications preserve prior access; suspension/expiry and explicit revoke remove access. Normal and proxy bidding work in the test replica set. Guide styling is restored to main and unrelated runtime/config changes are split out. This is not 100% production or real gateway certification. **Do not reply Acknowledge to Safepay yet.** No push/PR edit was performed. The bounded pass ends here.
