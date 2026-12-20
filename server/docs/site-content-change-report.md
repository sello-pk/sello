# Site content fixes — local verification

Branch: `codex/site-content-fixes`, based on `origin/main` at `3a917f0`. No push or PR changes.
Only database used for seeds, probes and integration tests: `sello_test`, local replica set `partner-qa`, `127.0.0.1:27151`.

## Results by item

| Item | Findings and changes | Verification | Result |
| --- | --- | --- | --- |
| 1 — Live statistics | Replaced manually written listing, user, sold-car, dealer and review counts with one aggregate-only `GET /api/public/stats`. Server caches for 60 seconds, coalesces reads, hides unavailable figures, and retains real zero values. Removed fabricated traffic/growth metrics. | Three count/cache tests; real MongoDB count-definition matrix; real 61-second cache-window probe; browser zero and HTTP-503 cases at both widths. | PASS |
| 2 — Official contact | Added optional Admin `officialContactPhone`, public allow-listed settings endpoint, a single client contact hook, and shared phone normalization. All official Call/WhatsApp controls use that setting. Empty/unavailable values hide phone controls and emit a warning. Local seed adds only the explicitly authorized fake contact, marked `_localSeedSource`; seeded contacts are suppressed in production. | Two settings unit tests, integration case S, phone normalization tests, and 48 real Admin/public-page browser checks at 1366/390 px, including JSON-LD updates, empty values and restoration. | BLOCKED only for blanket removal of payment identifiers; official-contact functionality passed |
| 3 — Seller contact | Replaced the disabled contact control with sign-in or real chat. Added native Call and WhatsApp links containing the listing title and actual canonical page URL. Missing contacts show a support fallback. Old individual profiles cannot reuse leftover dealer-phone fields. Public listing reads no longer validate unrelated legacy required fields while incrementing views. | Private, dealer and auction pages at both widths; native URLs, keyboard focus, 44 px target sizes, anonymous sign-in, authenticated chat without sending a message, legacy missing-phone fallback, and API projection checks. | PASS |
| 4 — Inspection directory | Public list and slots apply the same real-record, active, approved and existing shared-eligibility checks. Seed/test providers are excluded. No real available service produces a friendly message, working filter reset and support CTA. | Real database provider/slot matrix, existing membership integration cases, both-width public empty-directory checks and screenshots. | PASS |
| 5 — Auction dates | Read-side classification uses actual start/end timestamps. Live events show the real end, upcoming events the future start, ended events are separated as Past auctions, and absent live events show Coming soon with the next actual date when available. Display dates explicitly use Asia/Karachi. Removed fabricated September event metadata and generated future fallback windows. | Three display/query/time-zone tests; real API stale/upcoming/past checks; both-width tabs, Coming soon and metadata checks. Stored stale status remains unchanged. | PASS |

Results refer to executed local checks, not real production payments, deliveries or business inventory.

## Evidence

Base screenshot directory: `C:/Users/Lenovo/AppData/Local/Temp/sello-site-content-evidence/`.
For each width `1366` and `390`, before/after pairs are:

| Item | BEFORE filename | AFTER filename |
| --- | --- | --- |
| 1 | `before-{width}-item1-home.png`, `before-{width}-item1-about.png`, `before-{width}-item1-estimator.png`, `before-{width}-item1-verification.png` | Matching `after-{width}-item1-*.png` files |
| 2 | `before-{width}-item2-contact.png` | `after-{width}-item2-contact.png` |
| 3 | `before-{width}-item3-private.png`, `before-{width}-item3-dealer.png`, `before-{width}-item3-auction.png` | Matching `after-{width}-item3-*.png` files |
| 4 | `before-{width}-item4-inspection.png` | `after-{width}-item4-inspection.png` |
| 5 | `before-{width}-item5-auctions.png`, `before-{width}-item5-schedule.png` | Matching `after-{width}-item5-*.png` files |

BEFORE screenshots were captured before feature edits against the same base revision. Final AFTER captures use the correctly styled sandbox build. The earlier screenshots made with the incorrectly rooted QA build are superseded.

Additional evidence:

- `C:/Users/Lenovo/AppData/Local/Temp/sello-official-contact-evidence/results.json`: 48 Admin/public-page checks. For both widths, `configured` and `empty` screenshots cover home/footer, Contact, About, privacy, refund, service, terms and inspections. Restoration is also asserted.
- `sello-site-content-evidence/behavior-results.json`: 22 browser checks. Failure injection affects only the stats-negative UI case; app APIs and database remain real. The external Google Maps iframe is isolated, not an app API.
- `sello-site-content-evidence/{width}-item3-missing-phone.png`, `{width}-item3-chat.png`, `{width}-item1-stats-unavailable.png`, `{width}-item5-coming-soon.png`.
- `C:/Users/Lenovo/AppData/Local/Temp/sello-content-stats-cache.json`: before 3 listings/3 users, immediate cached values unchanged, after 61 seconds 4 listings/4 users.
- `C:/Users/Lenovo/AppData/Local/Temp/sello-content-stats-browser-cache.json`: both 1366/390 pages updated automatically across the actual server cache window, without a reload or mocked count response; active listings changed 0 → 1 and users 1 → 2. Both uniquely identified probe records were deleted afterward. `cache-before-{width}.png` and `cache-after-{width}.png` record the DOM result.
- `C:/Users/Lenovo/AppData/Local/Temp/sello-content-contact-api.json`: public detail contact behavior and comparison/auction payload checks.
- `C:/Users/Lenovo/AppData/Local/Temp/sello-content-inspection-data.json`: 63 stored providers, zero real qualifying providers/services, seeded-provider slot request rejected with 404.
- `C:/Users/Lenovo/AppData/Local/Temp/sello-content-auction-api.json`: read-side stale/upcoming/past classification without rewriting stored status.

## Count definitions

- **Active listings:** active, unsold, published records, explicitly approved or older records without an approval field, not deleted/auto-deleted, and not expired. Known seeds/tests excluded.
- **Registered users:** active individual/dealer accounts; admins/staff, suspended/banned/deleted accounts and known seed/test accounts excluded.
- **Cars sold:** existing published records with sold status or sold flag, excluding deleted/auto-deleted and known seed/test records. This is current stored inventory, not a historical lifetime-sales claim.
- **Verified dealers:** active real dealer accounts with Admin-approved `dealerInfo.verified`; payment state remains independent.
- **Cities:** distinct nonblank, trimmed, case-normalized cities of active published listings.
- **Reviews:** active published testimonials excluding known seed/test records. Average is absent when no published reviews exist.

## Official contact behavior and scan

Source: Admin Settings → **Official contact number** → the `settings` record with key `officialContactPhone` → `GET /api/public/site-settings` → `useOfficialContact` → `OfficialContact`/page-specific contact controls.

The Admin form has a dedicated **Save contact number** action so testing it cannot change payment, approval or registration settings. The public endpoint exposes only this single public value, uses `Cache-Control: no-store`, and never sends the settings collection. Public clients refetch on mount/focus and poll every 15 seconds; a same-app Admin save invalidates the contact query immediately.

When empty, telephone lines and direct Call/WhatsApp controls disappear from the shared footer on all public pages; Contact information and quick-help cards; office map card; About; privacy, terms, refund and service pages; Help Center/FAQs; auction trust/legal support; and token-payment support. Contact JSON-LD omits telephone/contact points. Email, contact form, policy content and support navigation remain available.

The local fake number exists only in the local seeder/tests and the marked local setting. No production fallback number was added. Deploying an empty setting therefore intentionally hides these controls until Admin supplies the real approved number.

Phone-literal scan covers runtime `client/src`, `server/controllers`, and `server/utils` JS/JSX, plus separate seed/test inspection. No hardcoded official support contact remains. Explicit exceptions:

- Two existing phone-shaped **JazzCash/EasyPaisa payment destination identifiers** remain in `TokenPayment.jsx` and `auctionController.js`. These are payment instructions, not SELLO support contact. Replacing them would change payments, which the safety rules prohibit. They were not redirected to the official phone or local fake number. A separate Admin-payment-settings decision is required if these must also be removed.
- Test-only phone inputs remain in tests; the local seeder contains the authorized fake contact. An existing action-controller comment illustrates a phone-format input. These are not production contact fallbacks.
- Unused `dummyCars` sample-phone literals were cleared; create-listing phone placeholders and the static third-party licensing-office phone were replaced with nonnumeric guidance/the official contact-page link.

Seller phone rules are unchanged: already-published listing contacts are public, chat requires sign-in, and private `User.phone` is never introduced as a public fallback. Listing cards retain published numbers because their existing quick-contact controls need them; comparison/search projections that do not need contacts do not gain them.

## Bugs found while verifying

1. Legacy listing reads used a full document save for a view increment, causing a missing required phone field to fail the read. Replaced with an atomic view-counter update.
2. Individual sellers could inherit a business-contact fallback from leftover dealer-profile fields. Restricted this fallback to dealer-role profiles and added a regression assertion.
3. Starting the QA build from the repository root prevented Tailwind from resolving client content/config. The QA script now changes cwd to the client before building. Final browser evidence was regenerated; production HTTPS checks were not loosened.
4. Auction JSON-LD contained hardcoded September dates and generated event windows. It now emits an Event only for an actual valid live/upcoming window.
5. The new contact action used an audit action unsupported by the existing enum. Contact changes now use `settings_changed`, including old/new values; unrelated setting actions were not changed.

The browser harness also waits for auction filter responses rather than asserting against the previous list during loading, and verifies the actual canonical URL after normal listing redirects.

## Gates and limitations

- Continuation baseline: **104 tests, 104 passed, 0 failed/skipped**, `sello-content-continuation-baseline.log`.
- Final full suite: **107 tests, 107 passed, 0 failed/skipped**, 144.55 seconds, in `sello-content-final-suite.log`. Three added cases are two settings unit tests plus integration case S.
- Sandbox build: passed, **4,118 modules**, `sello-content-final-local-build.log`.
- Lint comparison: main **115 errors / 47 warnings**; feature **114 errors / 47 warnings**; **zero new diagnostics**, `sello-content-lint-comparison.json`. Existing lint debt is not represented as a clean lint pass.
- Final screenshot refresh: **22/22**, HTTP 200 and zero page errors.
- Main probe cleanup: **12 owned records removed; all 144 marked seed records retained with identical per-collection counts**. The final automatic-polling probe added and removed exactly two further owned records.
- Post-cleanup checks: **8 API assertions and 8 browser runs passed**; no marked seed/test IDs in audited listings, auctions, providers or testimonials. Seeded listing detail and provider slots return 404. Real stats after cache expiry: 0 active listings, 1 real registered user, 0 sold listings, 0 verified dealers, 0 listing cities and 0 published reviews.
- Only the fake local official contact is deliberately public in development as explicitly requested. Seeded offers are excluded; legitimate reference catalogue makes/models remain available for local forms.
- Git gate: clean working tree; exactly five feature commits ahead of `origin/main`, one per item. Seller-contact checkpoints were folded into that item and the final tracked tree was asserted unchanged by consolidation. No push or PR operation.

Production needs the real official contact configured in Admin and genuine approved providers/services and scheduled auctions. No fake provider or public offer was invented to fill empty inventory. Real Safepay checkout/webhooks, real calls/messages and production deployment are outside this change and were not executed.

The normalizer is a pure shared client module also imported by the server's new setting validation: deployment must retain that source module with the server (the repository's combined client/server checkout does). No schema changes, migrations, membership/eligibility/auth changes, bidding mutations, payment-destination changes or auction end-processing changes were made.

## Changed files by item

Files appearing in more than one item have separate, scoped changes in those commits. No data-model, membership, eligibility, authentication, bidding-engine or production-build-guard file was changed.


### Item 1

- `client/src/components/auction/AuctionHeroSection.jsx`
- `client/src/components/common/PublicStat.jsx`
- `client/src/components/features/CarEstimator/CarEstimatorPage.jsx`
- `client/src/components/features/VehicleVerification/VehicleVerificationPage.jsx`
- `client/src/components/sections/about/OutStorySection.jsx`
- `client/src/components/sections/about/ReviewsAnalysis.jsx`
- `client/src/components/sections/home/CustomerReview.jsx`
- `client/src/pages/features/auctions/Actions.jsx`
- `client/src/pages/listings/CarListings.jsx`
- `client/src/redux/services/publicSiteApi.js`
- `server/controllers/contentDomainController.js`
- `server/routes/index.js`
- `server/routes/publicSiteRoutes.js`
- `server/services/publicRecordVisibility.js`
- `server/services/publicSiteStats.js`
- `server/tests/businessMembership.integration.test.js`
- `server/tests/publicSiteStats.test.js`

### Item 2

- `server/docs/local-seed.md`
- `client/scripts/build-sandbox-qa.mjs`
- `client/src/assets/assets.js`
- `client/src/components/Footer.jsx`
- `client/src/components/common/OfficialContact.jsx`
- `client/src/components/common/StructuredData.jsx`
- `client/src/components/features/DrivingLicence/drivingLicenceContent.js`
- `client/src/components/features/admin/settings/GeneralSettingsTab.jsx`
- `client/src/components/features/listings/ContactMap.jsx`
- `client/src/components/sections/contact/ContactInformation.jsx`
- `client/src/components/sections/createPost/CreatePostForm.jsx`
- `client/src/config/socialLinks.js`
- `client/src/pages/about/About.jsx`
- `client/src/pages/dashboards/DealerDashboard.jsx`
- `client/src/pages/features/auctions/TokenPayment.jsx`
- `client/src/pages/features/auctions/TrustLegal.jsx`
- `client/src/pages/help/FAQs.jsx`
- `client/src/pages/help/HelpCenter.jsx`
- `client/src/pages/ourPages/OurPrivacyPolicy.jsx`
- `client/src/pages/ourPages/ServicePolicies.jsx`
- `client/src/pages/ourPages/TermsCondition.jsx`
- `client/src/redux/services/publicSiteApi.js`
- `server/controllers/auctionController.js`
- `server/controllers/settingsController.js`
- `server/routes/publicSiteRoutes.js`
- `server/scripts/localSeed.js`
- `server/scripts/verifyPublicContact.mjs`
- `server/services/publicSiteSettings.js`
- `server/tests/businessMembership.integration.test.js`
- `server/tests/publicSiteSettings.test.js`

### Item 3

- `client/src/components/common/CarCard.jsx`
- `client/src/components/common/SellerContactActions.jsx`
- `client/src/components/sections/carDetails/Btns.jsx`
- `client/src/components/sections/carDetails/CarDetailsEtc.jsx`
- `client/src/pages/features/auctions/CarDetail.jsx`
- `client/src/utils/pakistanPhone.js`
- `server/controllers/car/compareController.js`
- `server/controllers/car/queryController.js`
- `server/controllers/recommendationsController.js`
- `server/tests/pakistanPhone.test.js`

### Item 4

- `client/src/pages/features/InspectionMarketplace.jsx`
- `server/routes/inspectionMarketplaceRoutes.js`
- `server/tests/businessMembership.integration.test.js`
- `server/tests/publicInspectionDirectory.test.js`

### Item 5

- `client/src/components/auction/AuctionHeroSection.jsx`
- `client/src/components/common/CarCard.jsx`
- `client/src/components/common/StructuredData.jsx`
- `client/src/components/sections/profile/ProfileHero.jsx`
- `client/src/hooks/useAuctionClock.js`
- `client/src/pages/dashboards/SellerDashboard.jsx`
- `client/src/pages/features/auctions/Actions.jsx`
- `client/src/pages/features/auctions/AuctionSchedule.jsx`
- `client/src/pages/features/auctions/CarDetail.jsx`
- `client/src/utils/auctionDisplay.js`
- `client/src/utils/schemas.js`
- `server/controllers/auctionController.js`
- `server/controllers/car/queryController.js`
- `server/docs/site-content-change-report.md`
- `server/services/publicAuctionView.js`
- `server/tests/auctionDisplay.test.js`

## Remaining decision and production data

The only unresolved code-scan requirement is removal of the existing JazzCash/EasyPaisa payment destination literals. Changing those instructions conflicts with the explicit safety rule not to change payments; the question asking whether to keep them as exceptions or move them to Admin payment settings remains unanswered. They are unchanged. Item 2 is therefore BLOCKED for that narrow blanket-cleanup requirement, while the official-contact feature itself passed its tests.

Production must supply a real approved official contact through Admin, genuine approved inspection providers/services, real sale inventory and actual scheduled auction events. Local zero states are intentional. The approved fake contact must not be used on a deployed site. Keep the shared phone source module with a combined client/server deployment.

Browser verification used the sandbox preview at `http://127.0.0.1:5198` proxying the existing local API on port 4000. The user's existing frontend on 5173 was not stopped or replaced. No tunnel, gateway checkout, push, PR or deployment was changed.

## Final safety and review verdict

`C:/Users/Lenovo/AppData/Local/Temp/sello-content-final-safety.json` confirms the local replica set is writable primary, all 144 marked seed records remain, both final counter-probe records are absent, the API remains reachable, and the post-expiry counters agree with direct guarded database counts. Nothing outside `sello_test` was written.

`C:/Users/Lenovo/AppData/Local/Temp/sello-content-auction-scope.json` confirms that only six auction-controller read handlers changed; bidding and end-processing function bodies and payment destination instructions are unchanged. The diff scan checked 13 configured secret values in memory and found none in the branch diff; no environment file changed. No secret values were printed.

Executed commands include `node --test` with the explicit guarded local test URI and `SELLO_TEST_BUILT_CLIENT=true`, `node client/scripts/build-sandbox-qa.mjs`, `node server/scripts/verifyPublicContact.mjs`, and the ESLint comparison against the separate unchanged main worktree. The new browser verifier refuses another host/port/database and restores the marked phone setting after edits.

Verdict: items 1, 3, 4 and 5 PASS locally. The official-contact part of item 2 also PASSes, but its blanket phone-literal cleanup remains BLOCKED on the payment-instruction decision above. These results support local code review, not a production payment/deployment certification.
