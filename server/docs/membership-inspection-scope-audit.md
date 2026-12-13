# Membership and inspection branch scope audit

This pass audits existing changes; it does not approve or perform any production behavior changes or reverts. The direct scope-audit request takes precedence over the attached broader completion instructions. No changes have been reverted, split, pushed or applied to the remote PR.

## Basis and safety

- Source baseline: main at 94d54f8; feature product snapshot 670089a on codex/membership-inspection-ready. Initial working tree was clean.
- main was checked out detached in C:/Users/Lenovo/.codex/worktrees/scope-main/sello and linked to the chat. The working feature branch was not switched. The reference source worktree remains unchanged; ignored node_modules junctions reuse installed dependencies.
- Docker sello-mongo-test is running; 127.0.0.1:27151, database sello_test, setName partner-qa, isWritablePrimary true were queried. SELLO_TEST_URI was not inherited (false); the harness uses the explicitly authorized local URI instead.
- All inserted fixtures and indirect writes are marked with a unique _scopeAuditPrefix. Cleanup uses only that exact prefix and only sello_test. No dropDatabase, migration or production database connection is used. External messages and gateway checkout are disabled in audit hosts.
- main and feature client package locks are identical. Backend comparison hosts reuse the installed feature dependencies; exact old/new runtime dependency isolation is NOT claimed. That is one reason to split unrelated lockfile upgrades.

## Changed-file classification

Initial git diff main --name-status: 58 files (A:33, B:18, C:7). This pass adds three A-class audit-only files, making 61 files (A:36, B:18, C:7) once the audit is committed. A = core feature/test/docs; B = shared implementation; C = auction-specific consumers outside the membership/inspection modules. C does not automatically mean unrelated: every C change here integrates the explicitly requested auction eligibility rule.

| File | Git status | Class | What changed | Recommendation |
| --- | --- | --- | --- | --- |
| `client/src/components/Footer.jsx` | M | B | Office address becomes a Google Maps link; address/phone values stay the same. | KEEP |
| `client/src/components/auction/AuctionBidBlock.jsx` | M | C | Dealer hasAuctionAccess reads computed auctions; non-dealer approval and verified-token checks remain. | KEEP (required eligibility integration) |
| `client/src/components/common/GuideCards.jsx` | M | B | Changes aspect ratio, desktop image-column widths and cover to contain; adds blurred duplicate image/background. | SPLIT INTO A SEPARATE PR |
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
| `server/config/index.js` | M | B | Changes unset AUCTION_ACCESS_ENFORCEMENT from off to hard in production. DEBUG_AUTH was already false when unset on main. | SPLIT INTO A SEPARATE PR |
| `server/controllers/auctionController.js` | M | C | Submission helper becomes async computed eligibility; adds dealer check before token-payment submission. | KEEP (required eligibility integration) |
| `server/controllers/safepayWebhookController.js` | M | B | Selects fulfillment.status and early-acknowledges already-fulfilled paid business_membership orders only. | KEEP |
| `server/controllers/userDomainController.js` | M | B | Auction-access owner response adds computed dealer eligibility and selects status/subscription/override fields. | KEEP |
| `server/docs/inspection-ui-audit.md` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/docs/membership-inspection-deployment.md` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/docs/membership-inspection-pr.md` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/docs/membership-inspection-review.md` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/docs/production-environment-inventory.md` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/middlewares/authMiddleware.js` | M | B | Dealer branch calls computed eligibility before accepting bids; other roles retain the previous evaluator and membership gate. | KEEP |
| `server/models/businessMembershipModel.js` | M | A | Membership/inspection-specific implementation and UI. | KEEP |
| `server/models/inspectionMarketplaceModel.js` | M | A | Membership/inspection-specific implementation and UI. | KEEP |
| `server/models/paymentOrderModel.js` | M | B | Adds optional fulfillmentRetryAfter Date. | KEEP |
| `server/models/userModel.js` | M | B | Adds optional dealerFeatureBlocks.auctions and inspections booleans defaulting false. | KEEP |
| `server/package-lock.json` | M | B | Adds Playwright/core; also upgrades @mongodb-js/saslprep 1.4.6 to 1.6.5 and semver 7.7.4 to deduplicated 7.8.6. | KEEP Playwright additions; SPLIT runtime-upgrade hunks into a separate PR |
| `server/package.json` | M | B | Adds Playwright as a devDependency only. | KEEP |
| `server/routes/businessMembershipRoutes.js` | M | A | Membership admin/request/approval/recovery/audit and legacy eligibility APIs. | KEEP |
| `server/routes/inspectionMarketplaceRoutes.js` | M | A | Inspection eligibility, validation, self-service settings and private sharing. | KEEP |
| `server/scripts/preflightInspectionShareIndex.js` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/server.js` | M | B | Starts membership expiry and paid-order reconciliation on connect; runs each minute; clears timer at shutdown. | KEEP |
| `server/services/auctionEngine.js` | M | C | Proxy bidding loads dealer eligibility and disables ineligible dealer proxies; non-dealer evaluator stays. | KEEP (required eligibility integration) |
| `server/services/businessMembership.js` | M | A | Atomic term fulfillment, expiry and paid-order reconciliation. | KEEP |
| `server/services/businessMembershipRules.js` | M | A | Free-email canonical name with legacy alias fallback. | KEEP |
| `server/services/dealerFeatureEligibility.js` | A | A | Shared authoritative dealer automatic/legacy/override rules. | KEEP |
| `server/services/inspectionProviderEligibility.js` | M | A | Automatic and legacy inspection provider selection; see dedicated compatibility findings. | KEEP |
| `server/tests/businessMembership.integration.test.js` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/tests/businessMembershipRules.test.js` | M | A | Feature-specific audit/test/documentation. | KEEP |
| `server/tests/dealerFeatureEligibility.test.js` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/tests/productionDefaults.test.js` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/tests/safepayMembershipReplay.test.js` | A | A | Feature-specific audit/test/documentation. | KEEP |
| `server/scripts/scopeAuditApi.mjs` | A (audit only) | A | Audit-only evidence/harness; not imported by production startup. | KEEP |
| `server/scripts/scopeAuditBrowser.mjs` | A (audit only) | A | Audit-only evidence/harness; not imported by production startup. | KEEP |
| `server/docs/membership-inspection-scope-audit.md` | A (audit only) | A | Audit-only evidence/harness; not imported by production startup. | KEEP |

## Every shared file: necessity, consumers and risk

| Class B file | What changed | Why / necessity | Other users | Risk | Recommendation |
| --- | --- | --- | --- | --- | --- |
| `client/src/components/Footer.jsx` | Office address becomes a Google Maps link; address/phone values stay the same. | Public service/contact checklist. | Public-site footer across home, listings, profile and service pages. | Low: external navigation only when the link is selected. | KEEP |
| `client/src/components/common/GuideCards.jsx` | Changes aspect ratio, desktop image-column widths and cover to contain; adds blurred duplicate image/background. | No membership/inspection requirement needs this shared layout change. | Car Compare, insurance, financing, fuel, estimator, vehicle verification/province guides and auction guides. | Medium: visible layout/cropping change across unrelated pages; extra image DOM. | SPLIT INTO A SEPARATE PR |
| `client/src/components/features/profile/BusinessMembershipPanel.jsx` | Adds accurate paid/pending-approval messages; finite-money fallback; omitted legacy discount defaults to zero. | Expose paid-but-not-activated state and avoid PKR NaN without calling unknown amounts free. | Dealer/garage membership, Admin BusinessMembershipAdmin imports the formatter and controls; existing resale/pricing/customer tools in this panel. | Low/medium: finite numeric prices unchanged; numeric strings become Not available; known discount arithmetic remains display-only. No shared app-wide currency utility changed. | KEEP |
| `client/src/components/sections/profile/ProfileHero.jsx` | Dealer auction CTA reads server-computed eligibility; individual capability path stays unchanged. | Required automatic dealer eligibility must be visible on profile too. | All authenticated profile roles and auction-access requests. | Medium: depends on additive backend response being deployed first; dealer CTA changes intentionally. | KEEP |
| `client/src/components/shared/RouteGuards.jsx` | Only AuctionCapabilityRoute now uses dealer auction/auctionSubmissions eligibility. | Enforce the same dealer rule for watchlist navigation. | Auction watchlist; other Protected/Admin/Dealer guards in this file are unchanged. | Medium/high: older backend response hides dealer routes; verify legacy additional allows. | KEEP |
| `client/src/pages/auth/Login.jsx` | Mounts GoogleAuthButton only when VITE_GOOGLE_CLIENT_ID is configured. | Without the provider, Google hooks crash the entire password-login page. | Password login and all role redirects; configured Google flow retains its existing code. | Low: intentional fix for optional integration being absent; actual Google OAuth delivery is not tested. | KEEP |
| `client/src/pages/auth/SignUp.jsx` | Same optional Google widget guard as Login. | Keep ordinary and dealer registration reachable with Google unconfigured. | Individual signup, dealer signup entry point and inspection-return signup. | Low: configured Google branch unchanged; upload delivery remains a separate integration. | KEEP |
| `client/src/pages/dashboards/DealerDashboard.jsx` | Queries computed eligibility, conditionally displays auction/inspection tools and auction submission CTA; enables inspection self-service setup. | Client explicitly requires both features to appear automatically, with immediate state gating. | Dealer dashboard and its post-ad, listings, messages, payments, analytics and settings tabs. | Medium/high: shared shell and new polling query; backend-first rollout required. Existing ordinary tabs retain their handlers. | KEEP |
| `client/src/routes/AppRouter.jsx` | Adds lazy SharedInspectionReport and /inspection-report/:token only. | Public read-only shared inspection links. | Central route table; all existing route paths remain unchanged. | Low: additive public route. Inspect bundle/auth privacy separately; existing guards are not removed. | KEEP |
| `server/config/index.js` | Changes unset AUCTION_ACCESS_ENFORCEMENT from off to hard in production. DEBUG_AUTH was already false when unset on main. | This goes beyond the dealer-only requirement: new dealer middleware enforces eligibility regardless of this flag. | All non-dealer auction bid/proxy access, legacy grace behavior and deployment configuration. | High: existing non-dealer bidders without explicit approval lose access when production has no flag. Executed policy matrix proves this. | SPLIT INTO A SEPARATE PR |
| `server/controllers/safepayWebhookController.js` | Selects fulfillment.status and early-acknowledges already-fulfilled paid business_membership orders only. | Idempotent membership webhook replay handling. | Shared Safepay dispatcher for business membership, inspection booking, featured listings and auction membership. | Medium: money path; type-specific guard leaves other fulfillers unchanged by inspection. Other product gateway E2E is not covered here. | KEEP |
| `server/controllers/userDomainController.js` | Auction-access owner response adds computed dealer eligibility and selects status/subscription/override fields. | Single backend source for profile, sidebar and auction CTAs. | Authenticated auction-access status; other profile/user controller methods are untouched. | Medium: extra indexed membership lookup; backend-first rollout; no load test. | KEEP |
| `server/middlewares/authMiddleware.js` | Dealer branch calls computed eligibility before accepting bids; other roles retain the previous evaluator and membership gate. | Backend enforcement of the client-required automatic dealer rule. | Auction bid/proxy/buy-now protected actions; general authentication stays unchanged. | High: intentional dealer access change; must preserve manual legacy paths and financial token/wallet checks. Production non-dealer default change is separate. | KEEP |
| `server/models/paymentOrderModel.js` | Adds optional fulfillmentRetryAfter Date. | Bounded retries for paid business memberships awaiting fulfillment. | All payment-order product types share the model. | Low schema risk: no removed/type/required changes; job filters business_membership only. | KEEP |
| `server/models/userModel.js` | Adds optional dealerFeatureBlocks.auctions and inspections booleans defaulting false. | Explicit Admin revocation must override automatic/legacy allows. | All user roles, profiles and auth serialize this shared model. | Low/medium: additive fields default false; older documents are retained. | KEEP |
| `server/package.json` | Adds Playwright as a devDependency only. | Reproducible browser integration tests. | Developer/CI installs; not production code when dev dependencies are omitted. | Low: Playwright needs supported Node/Chrome; no runtime imports in production entrypoints. | KEEP |
| `server/package-lock.json` | Adds Playwright/core; also upgrades @mongodb-js/saslprep 1.4.6 to 1.6.5 and semver 7.7.4 to deduplicated 7.8.6. | Playwright is needed; runtime dependency drift is not required by this feature. | MongoDB/Atlas authentication and jsonwebtoken dependency resolution in all server features. | Medium/high: runtime dependency changes are not isolated by this shared-dependency comparison harness. | KEEP Playwright additions; SPLIT runtime-upgrade hunks into a separate PR |
| `server/server.js` | Starts membership expiry and paid-order reconciliation on connect; runs each minute; clears timer at shutdown. | Automatic expiry and recovery are explicit requirements. | Shared API startup/shutdown and database workload; existing inspection hold job remains. | Medium operational risk: one job per instance, additive DB load; atomic expiry/reconciliation tests cover duplicate execution, not production load. | KEEP |

## Every other-feature file: client-required integration

| Class C file | What changed | Other pages / functionality | Why needed and risk | Recommendation |
| --- | --- | --- | --- | --- |
| `client/src/components/auction/AuctionBidBlock.jsx` | Dealer hasAuctionAccess reads computed auctions; non-dealer approval and verified-token checks remain. | Inline bids on marketplace listing detail and full-auction link. | Medium/high: real-bid path; client-required eligibility integration. | KEEP: the client explicitly requires auctions to follow automatic dealer membership/verification eligibility. |
| `client/src/pages/features/auctions/Actions.jsx` | Dealer auction CTA uses computed auctions rather than manual capability only. | Public auction landing/listing and registration CTAs. | Medium: visible dealer CTA changes; anonymous content unchanged. | KEEP: the client explicitly requires auctions to follow automatic dealer membership/verification eligibility. |
| `client/src/pages/features/auctions/BuyerTransactions.jsx` | Dealer access Boolean uses computed auctions. | Auction transaction/token history and access-related actions. | Medium: must keep history visible while restricting new access. | KEEP: the client explicitly requires auctions to follow automatic dealer membership/verification eligibility. |
| `client/src/pages/features/auctions/CarDetail.jsx` | Dealer bidding UI uses computed auctions. | Auction vehicle detail, bids and wallet/token actions. | High: intentional access change; backend/token/wallet enforcement remains necessary. | KEEP: the client explicitly requires auctions to follow automatic dealer membership/verification eligibility. |
| `client/src/pages/features/auctions/TokenPayment.jsx` | Dealer token-payment access Boolean uses computed auctions. | Auction deposit/token payment page. | High: access to a separate payment UI; no fees or gateway code changed. | KEEP: the client explicitly requires auctions to follow automatic dealer membership/verification eligibility. |
| `server/controllers/auctionController.js` | Submission helper becomes async computed eligibility; adds dealer check before token-payment submission. | Auction submission/update and token deposits; other auction controller logic unchanged. | High: intentionally stops ineligible dealers; existing non-dealer behavior should remain. | KEEP: the client explicitly requires auctions to follow automatic dealer membership/verification eligibility. |
| `server/services/auctionEngine.js` | Proxy bidding loads dealer eligibility and disables ineligible dealer proxies; non-dealer evaluator stays. | Automatic/proxy bids, auction outcomes and wallet side effects. | High: engine path; no live proxy-bid scenario is covered by current 52-test suite. | KEEP: the client explicitly requires auctions to follow automatic dealer membership/verification eligibility. |

## Shared UI and formatting boundaries

The inspection restyling creates feature-local InspectionLoading, inspectionStyles and inspectionProviderDefaults and reuses them only inside inspection public/dealer/Admin screens. Existing Loading.jsx, AccordionSummary.jsx, SearchableSelect.jsx, AdminLayout, the global theme/CSS, API base and general currency utilities have no diff from main. The unrelated shared GuideCards layout is the exception and should be split out. No icon/font library was added.

The Google guards affect optional unconfigured integrations only. They are harmless shared bug fixes to KEEP; configured Google widgets retain their previous branch. Actual Google OAuth delivery is not tested. The businessPrice finite-number guard is consumed by membership/Admin and existing business tools; it is not an app-wide currency formatter change. Valid numeric prices stay unchanged; unknown values display Not available. The discount fallback changes legacy absent-discount display from NaN to the known undiscounted price and does not change an order or payment.

## Production access policy: executed comparison

With NODE_ENV=production, no env files loaded, and AUCTION_ACCESS_ENFORCEMENT/DEBUG_AUTH unset:

| Checkout | Effective access mode | Unapproved individual allowed | Approved legacy dealer allowed | DEBUG_AUTH |
| --- | --- | --- | --- | --- |
| main | off | true | true | false |
| feature | hard | false | true | false |

Explicit off/soft/hard modes produce the same evaluator outcomes on both branches. This was executed for all eight variant/mode combinations; evidence is C:/Users/Lenovo/AppData/Local/Temp/sello-scope-policy.jsonl. New dealer middleware independently enforces computed eligibility, so changing the global production default is not necessary to enforce the dealer-only rule. Recommend SPLIT that config hunk rather than silently changing non-dealer bidding policy.

AUCTION_PAID_MEMBERSHIP_REQUIRED still defaults false when unset. Explicit true applies the separate legacy Auction Membership gate, while an automatic eligible Business Membership bypasses that separate purchase by design. INSPECTION_BUSINESS_MEMBERSHIP_REQUIRED defaults to permitting the legacy verified/current-subscription path; true removes that legacy path. DEBUG_AUTH default false is unchanged from main. FREE_MEMBERSHIP_EMAIL uses COMPLIMENTARY_DEALER_EMAIL only when the canonical variable is absent/nullish; an explicitly empty canonical value disables free grants rather than falling back. These are deployment decisions and should be explicit in the PR/runbook.

## Schema and older data

A fresh schema-path comparison loaded both checkouts independently without opening a database connection. It found zero removed paths, zero changed existing types/required flags and eleven added optional paths: two dealer overrides, membership expiry marker, service description, six reportShare fields and payment retry timestamp. Evidence: C:/Users/Lenovo/AppData/Local/Temp/sello-scope-schema-comparison.json and the per-branch schema files. No schema field was renamed or removed. The new unique sparse share-token index still requires deployment-data preflight; test results cannot establish production index safety.

Functional compatibility and browser results follow. KEEP in the file classification means the change belongs in this feature PR; it does not certify correctness or authorize merging. Core failures below still need an approved follow-up fix.

## Confirmed findings and merge decisions

| Finding | Introduced by branch? | Actual evidence | Recommendation / current action |
| --- | --- | --- | --- |
| Shared GuideCards restyle changes unrelated public pages | Yes | Compare/insurance/fuel/verification guides differ visibly at both widths; mobile image area/layout differs by roughly 21-28% of captured pixels | SPLIT the GuideCards commit/hunk. No revert performed. |
| Global production auction default changes non-dealers | Yes | Policy matrix: unapproved individual changes allowed=true to false when flag is unset; explicit modes agree | SPLIT server/config/index.js default-policy hunk unless separately approved. Dealer enforcement is already independent. |
| Runtime dependency upgrades bundled with test tooling | Yes | Lockfile upgrades MongoDB SASL preparation and JWT semver dependency in addition to Playwright | KEEP Playwright; SPLIT unrelated runtime-upgrade hunks. Atlas authentication/dependency compatibility is unverified. |
| Legacy inspection access disappears merely on pending application | Yes | Fresh fixture: inspections=true before application; POST application=200, verification=pending; inspections=false afterward. No Admin revoke occurred | FAIL backward compatibility. Requires an approved core fix: preserve pre-existing grants until explicit restriction, with clear policy for suspended/revoked records. |
| Public provider selection disagrees with authoritative eligibility | Yes, incomplete integration | Feature says suspended legacy dealer inspections=false but publicly lists provider; slots=404. Pending legacy application likewise remains listed with slots=404. main slots=200 | FAIL consistency. Provider list must evaluate actual non-active membership records rather than treating filtered-out records as absent. No behavior changed in this audit. |
| Actual positive bids return HTTP 500 | No: reproduced on main | Both automatic/legacy eligible bid attempts reach `mongoose.startSession()` but mongoose is never imported/defined in auctionController.js:880. Reproduced at both widths. | Critical pre-existing bug; actual bid placement is FAIL. Keep required eligibility integration, but fix the missing import in an explicitly authorized bug-fix pass before claiming working auctions. |
| Anonymous listing reviews return 401 and trigger failed refresh | No: main and feature | Listing title/specs render; `/api/reviews/user/:owner` and `/api/auth/refresh-token` return 401 on both | Existing non-inspection defect. Whole-page request-health check FAIL; listing schema/content compatibility itself still works. No auth boundary weakened. |
| API-served built frontend blocks CSS preload onload with CSP | No: main and feature | Initial built-app host produced script-src-attr 'none' errors and unstyled lazy routes. Recorded in interrupted-run artifacts. | Separate existing deployment issue. Styled comparison uses ordinary Vite preview with API/socket proxies, without changing application headers. No claim of a clean single-service production deployment. |
| Google-unconfigured auth crash | Fixed by branch | main cannot render login/signup; feature renders both and password login returns 200 then /dealer/dashboard at both widths | KEEP the two widget guards. Actual Google OAuth remains unverified. |
| PKR NaN display | Fixed by branch | Membership integration browser assertions pass; finite-number/absent-discount handling remains UI-only | KEEP; no order amounts or payment terms changed. |

The legacy-subscription fix has a valid security intent for an explicitly suspended membership, but `!membership` is broader: any new pending membership also erases a legacy inspection allow. Separately, the public owner query loads only active approved membership records, so a suspended/pending record is accidentally treated as absent during legacy fallback. The existing pure-function suspension test does not cover that real query/data path.

## Regression execution

Both applications were built separately from their own source trees. For the styled comparison, sandbox builds were served through Vite preview with local API/socket proxies. Google was explicitly unconfigured in the feature comparison build and absent from the main sandbox configuration. No production HTTPS guard was weakened. main's auth failure is the expected baseline defect, not a failure to run main.

The first API-served comparison was abandoned because CSP prevented a reliable style comparison, and its fixtures were deleted by prefix. An initial fixture omitted the old required coordinates field and was corrected; that is not reported as a product regression. One programmatic build invocation failed because --input-type=module leaked into a CommonJS minifier worker; the CommonJS invocation passed. These were audit setup fixes only, not application changes.

104 scenarios were executed (52 at each width). Raw functional/read-render results: main 90 PASS / 14 FAIL; feature 98 PASS / 6 FAIL. Separate scope/layout checks reject eight unrelated guide snapshots despite their successful rendering. These counts are not node:test counts, and functional PASS does not mean every form or CRUD button was exercised.

- All 23 non-membership/non-inspection Admin pages loaded at both widths; all 46 paired snapshots were pixel-identical in the captured views.
- Ordinary dealer dashboard, post-ad, listings, messages, payments, analytics and settings tabs loaded on both builds at both widths. Watchlist, token page, transactions, profile, home and auction pages were also exercised.
- Tiny image differences on otherwise unchanged public/dealer pages are primarily the live countdown and dynamic data timing; pixel percentages are recorded rather than claiming exact identity for those frames. No root horizontal overflow was observed in any successful captured page.
- Positive automatic/legacy bidding is FAIL (HTTP 500 on both). Ineligible dealer rejection is PASS on feature (403); main proceeds far enough to hit the same 500. UI-click versus authenticated browser bypass attempt is recorded for each case.
- Admin operations were read-only page/navigation checks. This audit does not certify all other-feature create/edit/delete buttons or all user roles. Authenticated comparison contexts use the real API password login; password-login-through-the-form is additionally tested at both widths.

Paired images put main on the LEFT and feature on the RIGHT. Evidence is local, not committed: `C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI`. Each table row links its actual screenshots. See browser-results.json for diagnostics and per-variant status.

| Page / scenario | Viewport | Expected | Actual | Audit status | Evidence |
| --- | --- | --- | --- | --- | --- |
| login | 1366 px | Usable with Google unconfigured | main FAIL; feature PASS; main baseline crash; feature form/password flow works; pixel delta 4.488% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-login-compare.png) |
| sign-up | 1366 px | Usable with Google unconfigured | main FAIL; feature PASS; main baseline crash; feature form/password flow works; pixel delta 5.708% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-sign-up-compare.png) |
| home | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.004% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-home-compare.png) |
| listings | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.007% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-listings-compare.png) |
| listing-detail | 1366 px | Page/API loads; no unrelated layout or behavior change | main FAIL; feature FAIL; legacy car content renders, but reviews/refresh return 401 on both; pixel delta 0.057% | FAIL | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-listing-detail-compare.png) |
| auctions | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.009% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-auctions-compare.png) |
| auction-detail | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.012% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-auction-detail-compare.png) |
| password-login | 1366 px | Usable with Google unconfigured | main FAIL; feature PASS; main baseline crash; feature form/password flow works | PASS | [main](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-password-login-main.png) / [feature](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-password-login-feature.png) |
| car-loan-guide | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.173% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-car-loan-guide-compare.png) |
| car-compare-guide | 1366 px | No unrelated GuideCards image-layout change | main PASS; feature PASS; unapproved shared image layout/cropping differs; pixel delta 16.353% | FAIL | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-car-compare-guide-compare.png) |
| car-insurance-guide | 1366 px | No unrelated GuideCards image-layout change | main PASS; feature PASS; unapproved shared image layout/cropping differs; pixel delta 16.056% | FAIL | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-car-insurance-guide-compare.png) |
| fuel-guide | 1366 px | No unrelated GuideCards image-layout change | main PASS; feature PASS; unapproved shared image layout/cropping differs; pixel delta 16.665% | FAIL | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-fuel-guide-compare.png) |
| verification-guide | 1366 px | No unrelated GuideCards image-layout change | main PASS; feature PASS; unapproved shared image layout/cropping differs; pixel delta 11.232% | FAIL | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-verification-guide-compare.png) |
| profile | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.011% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-profile-compare.png) |
| dealer-dashboard | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.003% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-dealer-dashboard-compare.png) |
| dealer-post-ad | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.004% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-dealer-post-ad-compare.png) |
| dealer-listings | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.006% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-dealer-listings-compare.png) |
| dealer-messages | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.009% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-dealer-messages-compare.png) |
| dealer-payments | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.011% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-dealer-payments-compare.png) |
| dealer-analytics | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.009% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-dealer-analytics-compare.png) |
| dealer-settings | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.004% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-dealer-settings-compare.png) |
| dealer-auctions | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.003% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-dealer-auctions-compare.png) |
| auction-transactions | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.057% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-auction-transactions-compare.png) |
| auction-token | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.008% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-auction-token-compare.png) |
| auction-watchlist | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.007% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-auction-watchlist-compare.png) |
| admin-dashboard | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-dashboard-compare.png) |
| admin-users | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-users-compare.png) |
| admin-listings | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-listings-compare.png) |
| admin-valuations | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-valuations-compare.png) |
| admin-dealers | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-dealers-compare.png) |
| admin-categories | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-categories-compare.png) |
| admin-blogs | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-blogs-compare.png) |
| admin-blogs-categories | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-blogs-categories-compare.png) |
| admin-blogs-comments | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-blogs-comments-compare.png) |
| admin-blogs-media | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-blogs-media-compare.png) |
| admin-promotions | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-promotions-compare.png) |
| admin-notifications | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-notifications-compare.png) |
| admin-payments | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-payments-compare.png) |
| admin-analytics | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-analytics-compare.png) |
| admin-activity-log | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-activity-log-compare.png) |
| admin-account-deletion-requests | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-account-deletion-requests-compare.png) |
| admin-chat-monitoring | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-chat-monitoring-compare.png) |
| admin-support-chat | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-support-chat-compare.png) |
| admin-customer-requests | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-customer-requests-compare.png) |
| admin-banners | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-banners-compare.png) |
| admin-testimonials | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-testimonials-compare.png) |
| admin-auctions | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-auctions-compare.png) |
| admin-settings | 1366 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-admin-settings-compare.png) |
| bid-automatic | 1366 px | Eligible dealer: real bid accepted, HTTP 200 | main HTTP 500 (browser API bypass attempt); feature HTTP 500 (UI click); missing mongoose import on both | FAIL | [main](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-bid-automatic-main.png) / [feature](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-bid-automatic-feature.png) |
| bid-legacy | 1366 px | Eligible dealer: real bid accepted, HTTP 200 | main HTTP 500 (UI click); feature HTTP 500 (UI click); missing mongoose import on both | FAIL | [main](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-bid-legacy-main.png) / [feature](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-bid-legacy-feature.png) |
| bid-ineligible | 1366 px | Ineligible dealer: API 403 | main HTTP 500 (browser API bypass attempt); feature HTTP 403 (browser API bypass attempt) | PASS | [main](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-bid-ineligible-main.png) / [feature](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-bid-ineligible-feature.png) |
| old-inspection-report | 1366 px | Older completed inspection renders without new optional fields | main PASS; feature PASS; report content renders; new core inspection UI intentionally differs; pixel delta 7.071% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/1366-old-inspection-report-compare.png) |
| login | 390 px | Usable with Google unconfigured | main FAIL; feature PASS; main baseline crash; feature form/password flow works; pixel delta 13.92% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-login-compare.png) |
| sign-up | 390 px | Usable with Google unconfigured | main FAIL; feature PASS; main baseline crash; feature form/password flow works; pixel delta 15.08% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-sign-up-compare.png) |
| home | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.008% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-home-compare.png) |
| listings | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-listings-compare.png) |
| listing-detail | 390 px | Page/API loads; no unrelated layout or behavior change | main FAIL; feature FAIL; legacy car content renders, but reviews/refresh return 401 on both; pixel delta 0.012% | FAIL | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-listing-detail-compare.png) |
| auctions | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.041% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-auctions-compare.png) |
| auction-detail | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.009% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-auction-detail-compare.png) |
| password-login | 390 px | Usable with Google unconfigured | main FAIL; feature PASS; main baseline crash; feature form/password flow works | PASS | [main](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-password-login-main.png) / [feature](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-password-login-feature.png) |
| car-loan-guide | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-car-loan-guide-compare.png) |
| car-compare-guide | 390 px | No unrelated GuideCards image-layout change | main PASS; feature PASS; unapproved shared image layout/cropping differs; pixel delta 23.169% | FAIL | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-car-compare-guide-compare.png) |
| car-insurance-guide | 390 px | No unrelated GuideCards image-layout change | main PASS; feature PASS; unapproved shared image layout/cropping differs; pixel delta 25.772% | FAIL | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-car-insurance-guide-compare.png) |
| fuel-guide | 390 px | No unrelated GuideCards image-layout change | main PASS; feature PASS; unapproved shared image layout/cropping differs; pixel delta 27.951% | FAIL | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-fuel-guide-compare.png) |
| verification-guide | 390 px | No unrelated GuideCards image-layout change | main PASS; feature PASS; unapproved shared image layout/cropping differs; pixel delta 21.459% | FAIL | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-verification-guide-compare.png) |
| profile | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.022% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-profile-compare.png) |
| dealer-dashboard | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.014% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-dealer-dashboard-compare.png) |
| dealer-post-ad | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.015% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-dealer-post-ad-compare.png) |
| dealer-listings | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.024% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-dealer-listings-compare.png) |
| dealer-messages | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.028% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-dealer-messages-compare.png) |
| dealer-payments | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.029% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-dealer-payments-compare.png) |
| dealer-analytics | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.141% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-dealer-analytics-compare.png) |
| dealer-settings | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.036% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-dealer-settings-compare.png) |
| dealer-auctions | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.008% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-dealer-auctions-compare.png) |
| auction-transactions | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.01% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-auction-transactions-compare.png) |
| auction-token | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.013% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-auction-token-compare.png) |
| auction-watchlist | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0.01% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-auction-watchlist-compare.png) |
| admin-dashboard | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-dashboard-compare.png) |
| admin-users | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-users-compare.png) |
| admin-listings | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-listings-compare.png) |
| admin-valuations | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-valuations-compare.png) |
| admin-dealers | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-dealers-compare.png) |
| admin-categories | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-categories-compare.png) |
| admin-blogs | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-blogs-compare.png) |
| admin-blogs-categories | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-blogs-categories-compare.png) |
| admin-blogs-comments | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-blogs-comments-compare.png) |
| admin-blogs-media | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-blogs-media-compare.png) |
| admin-promotions | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-promotions-compare.png) |
| admin-notifications | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-notifications-compare.png) |
| admin-payments | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-payments-compare.png) |
| admin-analytics | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-analytics-compare.png) |
| admin-activity-log | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-activity-log-compare.png) |
| admin-account-deletion-requests | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-account-deletion-requests-compare.png) |
| admin-chat-monitoring | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-chat-monitoring-compare.png) |
| admin-support-chat | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-support-chat-compare.png) |
| admin-customer-requests | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-customer-requests-compare.png) |
| admin-banners | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-banners-compare.png) |
| admin-testimonials | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-testimonials-compare.png) |
| admin-auctions | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-auctions-compare.png) |
| admin-settings | 390 px | Page/API loads; no unrelated layout or behavior change | main PASS; feature PASS; pixel delta 0% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-admin-settings-compare.png) |
| bid-automatic | 390 px | Eligible dealer: real bid accepted, HTTP 200 | main HTTP 500 (browser API bypass attempt); feature HTTP 500 (UI click); missing mongoose import on both | FAIL | [main](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-bid-automatic-main.png) / [feature](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-bid-automatic-feature.png) |
| bid-legacy | 390 px | Eligible dealer: real bid accepted, HTTP 200 | main HTTP 500 (UI click); feature HTTP 500 (UI click); missing mongoose import on both | FAIL | [main](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-bid-legacy-main.png) / [feature](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-bid-legacy-feature.png) |
| bid-ineligible | 390 px | Ineligible dealer: API 403 | main HTTP 500 (browser API bypass attempt); feature HTTP 403 (browser API bypass attempt) | PASS | [main](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-bid-ineligible-main.png) / [feature](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-bid-ineligible-feature.png) |
| old-inspection-report | 390 px | Older completed inspection renders without new optional fields | main PASS; feature PASS; report content renders; new core inspection UI intentionally differs; pixel delta 21.376% | PASS | [comparison](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-nu26KI/390-old-inspection-report-compare.png) |

## Older-data and access evidence

| Case | Expected | Actual | Result | Evidence |
| --- | --- | --- | --- | --- |
| Approved legacy auction capabilities | Prior manual access retained | Eligibility auctions=true; Bid Now available at both widths. Transaction itself fails for separate existing import bug | PASS access retention only; FAIL actual bids | legacy-eligibility probe, bid-legacy screenshots/API logs |
| Current verified legacy inspection subscription, no Business Membership | Prior inspection access retained | inspections=true and public legacy provider listed | PASS for this state | browser-results.json probes in both audit directories |
| Same legacy dealer submits new pending application | No automatic revocation of prior grant | true -> false immediately, without Admin revoke | FAIL | sello-scope-gXFDLf/browser-results.json: legacy-paid-inspection-after-new-pending-application |
| Suspended membership with stale subscription | Public list and slot access agree on ineligibility | Feature lists provider but slot endpoint returns 404 | FAIL | sello-scope-gXFDLf: suspended-legacy-slot-access |
| Older listings without new optional fields | Original car fields still render | 2020 Toyota Corolla, specs and description render at both widths on both branches; unrelated review requests fail on both | PASS content/schema compatibility; whole-page request health FAIL | listing-detail comparisons |
| Older services without description | Existing duration/price fallback renders | Existing O and browser assertions pass for legacy service fallback | PASS in existing suite | businessMembership.integration.test.js: O and Playwright case; baseline/final suite logs |
| Older completed inspection without reportShare or vehicle mileage | Read/report rendering remains usable | Report ready and Satisfactory render on both builds, both widths | PASS read compatibility | old-inspection-report comparisons |
| Existing schema paths | No rename/removal/new required fields | 0 removed; 0 changed existing types/required flags; 11 optional additions | PASS static schema check | sello-scope-schema-comparison.json |

Focused real-DB probes ran separately with fresh fixtures and returned a failing audit exit as expected for the two reproduced compatibility failures. Evidence directory: `C:/Users/Lenovo/AppData/Local/Temp/sello-scope-gXFDLf`. That run deleted 38 prefix-marked records. The browser run deleted 77. Interrupted setup runs also cleaned their own prefixes (18 and 45 records respectively). Existing records with other markers were not deleted.

## Verification counts

| Check | Before | After / reference | Result and evidence |
| --- | --- | --- | --- |
| Feature full node --test | 52 passed, 0 failed, 0 skipped | 52 passed, 0 failed, 0 skipped | Existing suite PASS; sello-scope-baseline.log and sello-scope-final-tests.log |
| main node --test | 17 existing tests | 17 passed, 0 failed, 0 skipped | PASS; sello-scope-main-tests.log |
| Feature test breakdown | 35 unit + 15 API + 1 browser + 1 integration parent = 52 | Same breakdown and counts | Browser case runs both 1366 and 390; it is one node:test case, not a separate test count per screenshot |
| Separate non-inspection browser audit | Not present in existing suite | 104 scenarios; main 90 functional PASS / 14 FAIL, feature 98 functional PASS / 6 FAIL | Audit NOT green; unrelated guide layout adds eight scope FAILs; browser-results.json contains every result |
| Focused legacy/provider probes | Not covered by existing suite | 2 reproduced compatibility/consistency failures | FAIL; probe-only command exits 1; sello-scope-gXFDLf/browser-results.json |
| Feature sandbox build | PASS, 4,111 modules, 56.50 s | PASS, 4,111 modules, 1m 20s | sello-scope-feature-build-before.log and sello-scope-feature-build-after.log |
| main sandbox build | Separate source worktree | PASS, 4,107 modules, 47.43 s | sello-scope-main-build.log |
| Google-unconfigured comparison build | Dedicated harness override only | PASS, 4,111 modules, 1m 12s | sello-scope-feature-comparison-build.log; normal final sandbox build restored afterward |
| Client lint | main 115 errors / 47 warnings | feature 115 errors / 47 warnings; exit 1 on both | Full lint FAIL on both; no added diagnostics in normalized multiset comparison; lint JSON/comparison files |
| Schema comparison | main definitions | 0 removed, 0 changed existing type/required paths, 11 optional additions | PASS static check; sello-scope-schema-comparison.json |
| Secret/artifact scope scan | Existing branch diff | 0 tracked env/artifact changes; 0 credentialed MongoDB/live-secret/private-key patterns | Pattern scan is limited, not a security certification; sello-scope-secret-scan.json |

Logs named above are under C:/Users/Lenovo/AppData/Local/Temp. Lint diagnostic comparison ignores line offsets introduced by added lines, while comparing file/rule/severity/message and multiplicity. Both branches still fail full lint with the pre-existing issues.

The existing node suite does not exercise a complete successful bid transaction, so its green result cannot override the real HTTP 500 above. Audit-only scripts are explicitly invoked and are not silently counted as part of node --test. Running scopeAuditBrowser.mjs with known failing scenarios returns a failing audit status; --probe-only is a short reproducer of the compatibility findings.

The reference worktree remains clean. server/.env.test is ignored and no ignored server environment files were copied. client/.env is already tracked on main, contains frontend configuration, and is unchanged in this diff; it was not introduced by this feature. No secret values were printed. No fixture/screenshot/log artifacts were added to Git.

## Verdict and required decisions

NOT READY to merge as a scoped, non-disruptive change.

1. Approve splitting GuideCards, the global production auction-default hunk and unrelated runtime lockfile upgrades. Nothing is reverted yet.
2. Authorize correction and focused retesting of the legacy pending-application loss and public-provider eligibility mismatch.
3. Resolve the missing mongoose import in a separately approved bug-fix pass; demonstrate actual successful automatic and legacy bids before auction readiness is claimed.
4. Track the pre-existing anonymous-review request failures and the API-served CSS/CSP deployment issue separately. They are not attributed to this branch, and were not silently fixed.
5. Retain the Google-unconfigured guards, display-only NaN handling, additive feature route/fields and client-required auction eligibility integrations.

No real Safepay gateway delivery was tested in this scope audit. This report is not permission to reply Acknowledge to Safepay or to merge/deploy. No push, remote PR update, production data access, schema migration or application behavior change was performed. Only audit helpers/documentation were added in this pass.
