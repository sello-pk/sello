# Admin inspection usability — 15 December 2026

## Changes

- Bookings are the default workspace, above the provider catalogue. Separate navigation opens Providers, Office desk and Withdrawals; the existing controls remain available.
- The inbox displays customer name/email, vehicle, PKT appointment time, status and amount in expandable rows. Payment/report/refund/payout details open inside each row. Expired holds explain that a new appointment is needed.
- Search runs on the server across customer name/email, contact, vehicle, service and full booking ID. Search is literal, Admin-only and bounded. Incoming bookings sort by creation time, not the scheduled appointment date. Default callers still receive 25 rows; the inbox requests 10.
- Providers use eight compact rows per page, with details or editing opened on demand. Office desk uses optional compact rows, a status filter and eight rows per page. Dealer presentation retains the existing expanded view.
- The inbox has refresh, loading/error/empty states and polling while visible. Mobile search uses the full row. Admin navy `#050B20`, primary accents, permissions, prices, paid checkout and status transitions are retained.
- No schemas, production settings, public pages or payment gateway behavior changed. No records were deleted to make the UI look cleaner.

## Verification

The initial full baseline reported 94 tests: 92 pass and 2 fail (the browser subtest and its aggregate parent). The failure evidence shows Windows/Chrome `ERR_INSUFFICIENT_RESOURCES`; a subsequent process launch failed with paging-file error 1455. The baseline was not green and is not reported as passing.

All non-browser tests then passed: 94/94 after adding the inbox regression. A missing required address in the first new test fixture was corrected. The interrupted run's 195 records were cleaned only by its exact `_qaRunPrefix` inside `sello_test`.

A normal parallel sandbox build exhausted Windows memory during minification. A serial-worker sandbox build passed (4,111 modules). The first compiled-client browser run completed the workflow checks at both widths but failed the final console-error assertion because the configured Google client ID rejected the ephemeral test origin. These failures were retained rather than suppressed.

`client/scripts/build-sandbox-qa.mjs` uses sandbox mode, one minifier worker and the same blank Google ID as the existing password-auth test harness. It changes only the QA build invocation, not shared Vite settings or the production HTTPS guard. `SELLO_TEST_BUILT_CLIENT=true` lets the existing real API/database/browser suite use those compiled assets instead of thousands of development module requests.

Final commands and results are recorded below after execution:

```powershell
# From client
node scripts/build-sandbox-qa.mjs
# From server; dedicated process environment
$env:SELLO_TEST_URI='mongodb://127.0.0.1:27151/sello_test?directConnection=true&replicaSet=partner-qa'
$env:SELLO_TEST_BUILT_CLIENT='true'
node --test
```

Final verification: **95/95 tests passed, zero failures/skips**, 191.208 seconds. The full run used the final responsive layout, sandbox QA build and real `sello_test` replica set. The increase from the 94-test baseline is the new inbox API regression. The sandbox QA build passed with 4,111 modules in 1m39s. All three changed client JavaScript files have zero ESLint errors/warnings.

Final suite log: `C:/Users/Lenovo/AppData/Local/Temp/sello-admin-ux-verified-suite.log`. Final screenshot directory: `C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-oDczF0/`, including `desktop-admin-inbox-overview.png`, `mobile-admin-inbox-overview.png`, both `*-admin-inbox.png` and `*-admin-compact-providers.png`. The recorded browser diagnostics contain zero unexpected errors; expected negative share-link requests remain recorded.

Final safety probe: `C:/Users/Lenovo/AppData/Local/Temp/sello-admin-ux-safety.json` confirms 143 seeded records, zero remaining QA-marked records, the existing customer booking found by the live Admin email search, its expired state preserved, and the frontend reachable. Only the local API was restarted to load the new route. Its database was verified as `sello_test` on writable `partner-qa`; sandbox payment values stayed in process memory. Nothing outside `sello_test` was touched.

The added API test verifies customer search, literal regex characters, ID lookup, default compatibility, creation-time ordering, 10-row pagination over 27 isolated bookings, restricted customer projection and dealer denial. The extended Playwright run exercises the default inbox, search, expand/collapse, booking pagination, clear filters, provider pagination/details, provider-to-booking navigation, Office desk/status/expansion, Withdrawals and provider editing at 1366px and 390px. The existing suite additionally exercises registration, membership, inspection booking/report/PDF/sharing and permissions.

Evidence logs are in `C:/Users/Lenovo/AppData/Local/Temp/`: `sello-admin-ux-baseline.log`, `sello-admin-ux-api.log`, `sello-admin-ux-build.log`, `sello-admin-ux-build-serial.log`, `sello-admin-ux-built-suite.log`, `sello-admin-ux-qa-build.log`. Screenshots for the first compiled workflow run are under `sello-playwright-Ak7uef/`; final screenshot paths will be recorded with the final suite result.

Real Safepay delivery, real external uploads/refunds and native sharing are not certified by this UI pass. No checkout, tunnel, push or remote PR operation was performed.
