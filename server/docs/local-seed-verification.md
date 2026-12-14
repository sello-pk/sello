# Local seed verification

14 December 2026. Branch `codex/membership-inspection-ready`. Seed and booking functionality are ready for local manual testing. **The overall zero-browser-errors requirement is NOT satisfied**: the existing Google OAuth configuration rejects the local origins. No Google feature was disabled or mocked to hide that failure. No production application path, schema, tunnel or Safepay test was changed.

## Data source / root cause

The booking component uses `useCarCategories`, backed by `/api/categories`, reading active `Category` documents. Makes/models use `type=car`, `vehicleType=Car` and model `parentCategory` relationships. Year categories are queried independently. Listing/auction/estimator forms use the same hook/catalogue. `sello_test` had no usable vehicle reference catalogue; the native seed now supplies it without hardcoded frontend options.

## Files and safety

- `server/scripts/localSeed.js`: explicit local database/environment guard, deterministic IDs, validated model-shaped fixtures, marker-filtered upserts and unseed. No implicit application MongoDB URI fallback; no secret-file writes, mail, SMS, upload or gateway call.
- `server/package.json`: `seed:local` and `unseed:local` commands only; no dependency changes.
- `server/tests/localSeedSafety.test.js`: reject remote/wrong-name/production targets, including attempts to override a production process; stable distinct IDs.
- `server/scripts/checkLocalSeed.mjs`: explicit Docker sello_test-only browser/unseed verification, raw diagnostics, screenshots and exact-ownership marking of its newly created customer bookings.
- `server/docs/local-seed.md`: local-only credentials and commands; this verification report records evidence.

All writes in this task used only `127.0.0.1:27151/sello_test`, replica set `partner-qa`. The script additionally supports explicitly selected local `sello_dev`; that database was not used in this task. All seed-created records carry `_localSeedSource=sello_seed_local_v1` plus a stable key. Seeded IDs are deterministic. Existing unmarked reference records are reused without taking ownership. Email collisions with unmarked users abort. Cleanup never drops a database or deletes an integration-test prefix. No schema changes were needed. The API and frontend were kept running; no push or PR change was performed.

## Seed counts / local logins

| Data | Initial seed count |
| --- | ---: |
| Accounts | 9 |
| Categories | 90: 9 makes, 34 models, 32 years (1995-2026), 15 location nodes |
| Vehicle types / Car fields | 7 / 6 |
| Business plans / memberships | 3 / 5 |
| Providers | 3 |
| Services | 9: free office, 7 paid described offers, 1 legacy offer |
| Cars / auctions / auction lots | 4 / 3 / 3 |
| Existing bid / wallets / verified local token fixtures | 1 / 2 / 2 |
| Sample bookings | 3: confirmed, in progress, completed with report |

Initial seed: **141 records**. Final data: **143 records**, including two additional successful browser-created bookings. The second seed run inserted zero records. Hash comparison across all unmarked documents before/after unseed proved those documents were unchanged. The verification restored the seed afterward. The full integration suite's cleanup preserved all 143 seeded record IDs; see `C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-survival.json` and final verification output. No previous unmarked test/demo data was purged; select providers labelled `[Local]`.

The nine login emails and the single fake **local development only** password are in [local-seed.md](local-seed.md). The authorized-free placeholder has no automatic term or badge. To exercise an actual Admin free grant, the API and seed process must use the same explicitly configured FREE_MEMBERSHIP_EMAIL. Seeded active terms/funded wallets are local fixtures, not evidence of a real membership purchase or gateway transaction.

## Browser results

Commands: `node scripts/checkLocalSeed.mjs` against the running frontend/API, plus targeted retests of provider rendering and the inspector Garage Dashboard. Desktop 1366 x 900 and mobile 390 x 844. **42 unique functional checks pass after retests.** The last full browser run had 40 PASS and two failed provider-card assertions; those assertions initially matched booking articles while provider data was loading. Both were corrected to target provider headings, rerun, and passed. The raw failed output is preserved in `results.json`; successful retests are in `public-retest.json`. Earlier test-only failures (hidden legacy-panel selectors, closed mobile menu and Windows screenshot filename characters) were corrected without changing production UI behavior. Booking responses were HTTP 201 and persisted Toyota Corolla 2020 with the correct customer/provider.

The screenshot helper now keeps booking-form images separate from confirmation images, so successful submission no longer overwrites the before/after form evidence. The inspector's `/garage/dashboard` was also opened separately at both widths (`inspector-garage.png`).

| Check / steps | Width | Expected | Actual | Status | Screenshot / evidence |
| --- | --- | --- | --- | --- | --- |
| unseed-isolation | N/A | Unmarked document contents remain identical | All unmarked document hashes unchanged | PASS | [results.json](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/results.json) |
| seed-idempotency | N/A | Second run inserts zero records | {"users": 9, "categories": 90, "vehicletypes": 7, "categoryfields": 6, "businessmembershipplans": 3, "businessmemberships": 5, "inspectionproviders": 3, "cars": 4, "auctions": 3, "auctioncars": 3, "bids": 1, "wallets": 2, "tokenpayments": 2, "marketplaceinspectionbookings": 3} | PASS | [results.json](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/results.json) |
| login-admin | 1366 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [1366-login-admin.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-login-admin.png) |
| login-inspector | 1366 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [1366-login-inspector.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-login-inspector.png) |
| login-customer | 1366 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [1366-login-customer.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-login-customer.png) |
| login-free | 1366 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [1366-login-free.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-login-free.png) |
| login-dealer-a | 1366 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [1366-login-dealer-a.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-login-dealer-a.png) |
| login-dealer-b | 1366 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [1366-login-dealer-b.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-login-dealer-b.png) |
| login-dealer-c | 1366 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [1366-login-dealer-c.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-login-dealer-c.png) |
| login-dealer-d | 1366 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [1366-login-dealer-d.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-login-dealer-d.png) |
| login-dealer-e | 1366 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [1366-login-dealer-e.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-login-dealer-e.png) |
| booking-after | 1366 | Toyota -> Corolla -> 2020; valid appointment creates a booking | Booking persisted: 6b1fc4dc1e0fc7f2c965bdbb | PASS | [1366-booking-after.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-booking-after.png) |
| public-car-inspection | 1366 | Real page/login renders and shows the fixture state | Three local providers, nine rendered priced offers, eight descriptions and one legacy fallback; footer policy links present | PASS | [1366-public-car-inspection-retest.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-public-car-inspection-retest.png) |
| public-privacy-policy | 1366 | Real page/login renders and shows the fixture state | Page rendered | PASS | [1366-public-privacy-policy.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-public-privacy-policy.png) |
| public-refund-policy | 1366 | Real page/login renders and shows the fixture state | Page rendered | PASS | [1366-public-refund-policy.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-public-refund-policy.png) |
| public-service-policy | 1366 | Real page/login renders and shows the fixture state | Page rendered | PASS | [1366-public-service-policy.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-public-service-policy.png) |
| public-terms | 1366 | Real page/login renders and shows the fixture state | Page rendered | PASS | [1366-public-terms.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-public-terms.png) |
| public-listings | 1366 | Real page/login renders and shows the fixture state | Page rendered | PASS | [1366-public-listings.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-public-listings.png) |
| public-auctions | 1366 | Real page/login renders and shows the fixture state | Page rendered | PASS | [1366-public-auctions.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-public-auctions.png) |
| public-auctionscar-detail?id=f9de3092227007927ddaac71 | 1366 | Real page/login renders and shows the fixture state | Page rendered | PASS | [1366-public-auctionscar-detail-id-f9de3092227007927ddaac71.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-public-auctionscar-detail-id-f9de3092227007927ddaac71.png) |
| public-auctionscar-detail?id=8c9710ac8ce17a8e2b408fb8 | 1366 | Real page/login renders and shows the fixture state | Page rendered | PASS | [1366-public-auctionscar-detail-id-8c9710ac8ce17a8e2b408fb8.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-public-auctionscar-detail-id-8c9710ac8ce17a8e2b408fb8.png) |
| public-home | 1366 | Real page/login renders and shows the fixture state | Page rendered | PASS | [1366-public-home.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-public-home.png) |
| login-admin | 390 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [390-login-admin.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-login-admin.png) |
| login-inspector | 390 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [390-login-inspector.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-login-inspector.png) |
| login-customer | 390 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [390-login-customer.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-login-customer.png) |
| login-free | 390 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [390-login-free.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-login-free.png) |
| login-dealer-a | 390 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [390-login-dealer-a.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-login-dealer-a.png) |
| login-dealer-b | 390 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [390-login-dealer-b.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-login-dealer-b.png) |
| login-dealer-c | 390 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [390-login-dealer-c.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-login-dealer-c.png) |
| login-dealer-d | 390 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [390-login-dealer-d.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-login-dealer-d.png) |
| login-dealer-e | 390 | Real page/login renders and shows the fixture state | Browser password login and expected state confirmed | PASS | [390-login-dealer-e.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-login-dealer-e.png) |
| booking-after | 390 | Toyota -> Corolla -> 2020; valid appointment creates a booking | Booking persisted: 6b1fc5181e0fc7f2c965c63f | PASS | [390-booking-after.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-booking-after.png) |
| public-car-inspection | 390 | Real page/login renders and shows the fixture state | Three local providers, nine rendered priced offers, eight descriptions and one legacy fallback; footer policy links present | PASS | [390-public-car-inspection-retest.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-public-car-inspection-retest.png) |
| public-privacy-policy | 390 | Real page/login renders and shows the fixture state | Page rendered | PASS | [390-public-privacy-policy.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-public-privacy-policy.png) |
| public-refund-policy | 390 | Real page/login renders and shows the fixture state | Page rendered | PASS | [390-public-refund-policy.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-public-refund-policy.png) |
| public-service-policy | 390 | Real page/login renders and shows the fixture state | Page rendered | PASS | [390-public-service-policy.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-public-service-policy.png) |
| public-terms | 390 | Real page/login renders and shows the fixture state | Page rendered | PASS | [390-public-terms.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-public-terms.png) |
| public-listings | 390 | Real page/login renders and shows the fixture state | Page rendered | PASS | [390-public-listings.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-public-listings.png) |
| public-auctions | 390 | Real page/login renders and shows the fixture state | Page rendered | PASS | [390-public-auctions.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-public-auctions.png) |
| public-auctionscar-detail?id=f9de3092227007927ddaac71 | 390 | Real page/login renders and shows the fixture state | Page rendered | PASS | [390-public-auctionscar-detail-id-f9de3092227007927ddaac71.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-public-auctionscar-detail-id-f9de3092227007927ddaac71.png) |
| public-auctionscar-detail?id=8c9710ac8ce17a8e2b408fb8 | 390 | Real page/login renders and shows the fixture state | Page rendered | PASS | [390-public-auctionscar-detail-id-8c9710ac8ce17a8e2b408fb8.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-public-auctionscar-detail-id-8c9710ac8ce17a8e2b408fb8.png) |
| public-home | 390 | Real page/login renders and shows the fixture state | Page rendered | PASS | [390-public-home.png](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-public-home.png) |
| Browser error acceptance | Both | Zero unexpected console/network errors | 73 Google-related HTTP/console events; 132 expected navigation cancellations separately retained | **FAIL — local OAuth configuration** | [results.json](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/results.json) |

## Before / after booking screenshots

- [Desktop paired form screenshot](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/1366-booking-before-after.png)
- [Mobile paired form screenshot](C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-P1ialU/390-booking-before-after.png)

Before captures reproduced the actual missing catalogue by temporarily deleting only marked catalogue rows, leaving providers intact; reseeding restored options. This was a real database-state reproduction, not an API mock. After captures show Toyota / Corolla / 2020 selected. Confirmation screenshots and persisted booking references are retained separately.

## Regression

| Check | Before | Final | Evidence |
| --- | --- | --- | --- |
| Full backend suite | 87/87 | **89/89**, zero failed/skipped; +2 seed safety tests | `C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-baseline.log`; `sello-local-seed-final-suite-2.log` |
| Existing full membership/inspection browser child | Passed | Passed with seed installed | `C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-1XLRNu`; final rerun artifact path in suite log |
| Sandbox client build | Existing passing baseline | **PASS**, 4,111 modules, 36.65 s | `C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-build.log` |
| Client lint comparison | main 115 errors / 47 warnings | feature 115 / 47; **zero new diagnostics** | `C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-lint-comparison.json` |
| Unseed isolation | Existing unmarked records | Full document hashes unchanged | results.json `unseed-isolation` |
| Seed survival after integration cleanup | 143 marked records | Same 143 IDs after both full suite runs | `C:/Users/Lenovo/AppData/Local/Temp/sello-local-seed-before-suite.json`; survival verification |

The suite was rerun after strengthening the production-process guard and remained 89/89. The local frontend's Google configuration is separate from the existing integration browser child, which explicitly tests password authentication with Google unconfigured; a passing suite does not certify the currently configured Google client.

## Remaining blocker / verdict

Both `http://localhost:5173` and `http://127.0.0.1:5173` were observed to produce Google's unauthorized-origin error (see `google-origin-check.json`). An owner of that Google OAuth client must authorize the intended local JavaScript origins, or explicitly choose to leave Google unconfigured for local password-only testing. No secret should be pasted into the report/chat. The seed does not silently remove a login feature or modify production paths to bypass configuration.

**Verdict: seed and functional local flows verified; zero-browser-errors acceptance FAIL until local Google configuration is corrected.** Safepay E/F, the tunnel and production readiness are outside this seed task and were not advanced or certified.
