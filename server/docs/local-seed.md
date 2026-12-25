# Local development seed

**LOCAL DEVELOPMENT ONLY. These accounts and passwords must never be used on a deployed site.**

Local-only password: `SelloLocalOnly!2026`

From `server`, set an explicit local URI; application `.env` is never a fallback:

```powershell
$env:SELLO_TEST_URI='mongodb://127.0.0.1:27151/sello_test?directConnection=true&replicaSet=partner-qa'
npm run seed:local
npm run unseed:local
npm run seed:local
```

Alternatively put `LOCAL_SEED_URI` in ignored `server/.env.local`. Only local `sello_test` or `sello_dev` is allowed; production, remote hosts and SRV URIs are rejected. Existing unmarked reference categories are reused read-only. Account email collisions with unmarked users abort rather than overwrite. Replicas use transactions. Every created record has `_localSeedSource=sello_seed_local_v1` and a stable `_localSeedKey`/deterministic ID. Rerunning preserves edits and creates no duplicate fixtures. Unseed deletes only this exact marker, never integration-test prefixes or user-created records. Do not manually depend on fixture IDs after unseeding.

`SELLO_TEST_URI` controls the seed/tests, not an already-running API. Its `MONGO_URI` must independently point at the same database. The existing `dev:featured-sandbox` API launcher targets a different database/port; do not use that launcher for this test. The current running frontend proxies to API port 4000; neither service is restarted by the seed.

| Account | Email | Initial state |
| --- | --- | --- |
| Admin | local-admin@example.test | Full local Admin |
| Inspector | local-inspector@example.test | Approved garage membership |
| Customer | local-customer@example.test | Three sample bookings and report |
| Free-email dealer | local-free@example.test | No term or automatic badge; Admin grant required |
| Dealer A | local-dealer-a@example.test | Approved active membership; both features |
| Dealer B | local-dealer-b@example.test | Pending verification |
| Dealer C | local-dealer-c@example.test | Rejected, unreadable-document reason |
| Dealer D | local-dealer-d@example.test | Legacy auction approval; no membership |
| Dealer E | local-dealer-e@example.test | Suspended membership; both features denied |

All use the local-only password above. If `FREE_MEMBERSHIP_EMAIL` is set in the seed process, that address replaces the free-email placeholder; the seed still grants no free term. Configure the same authorized email in the API process to exercise Admin free grants.

Open `/admin/business-membership` as Admin, `/dealer/dashboard` as a dealer, `/garage/dashboard` as the inspector, or `/car-inspection` as the customer. Choose providers beginning **[Local]**; existing unmarked data is deliberately retained. The sample office bookings are managed from Admin; the garage account manages its own provider. Reruns preserve fixture edits/passwords. Unseed/reseed to reset them or change the authorized free-email account.

Creates Pakistan/provinces/cities, nine makes and 34 models, years 1995 through the current year, vehicle types/Car fields, three paid membership plans, a priced Okara office service plus seven paid described services and one legacy service, three providers with daily recurring schedules covering the next 14 days, four listings, two live auctions and one ended auction, one existing bid, local funded bidder wallets, and three sample inspections. Active local membership terms are labelled fixtures, not gateway payment evidence. No gateway, tunnel, email, SMS or upload is called.

The inspection, listing, auction and estimator forms read the shared `/api/categories` catalogue through `useCarCategories`. Missing active make/model/year documents cause the empty dropdowns; no production UI hardcoding or schema migration is needed.

## Verification

With the API on 4000 and sandbox frontend on 5173, run `node scripts/checkLocalSeed.mjs` from `server` with the explicit Docker `SELLO_TEST_URI` above. This verification command **resets marked fixtures**, proves unseed isolation/idempotency, temporarily removes only marked catalogue records to capture the original empty state, reseeds, and tests the browser at 1366/390. It does not start/stop services or touch a tunnel/payment checkout. Browser-created demo bookings are marked for later cleanup. Normal navigation cancellations are recorded as expected; console and HTTP errors still fail verification.

Current local Google configuration rejects both `http://localhost:5173` and `http://127.0.0.1:5173` with `GSI_LOGGER: The given origin is not allowed for the given client ID`. Password login works, but the zero-browser-errors acceptance check remains FAIL until those intended origins are authorized for the configured Google OAuth client (or Google is explicitly left unconfigured for local password-only testing). This seed does not edit OAuth settings, environment files, production code or the running services to hide the error.

Full results, counts and screenshot paths: [local-seed-verification.md](local-seed-verification.md).
# Official contact setting and public data

The local seeder also creates the optional Admin setting `officialContactPhone` with the explicitly fake value `+92 300 0000000`. It carries `_localSeedSource`, is removed by the existing scoped unseed command, and never overwrites an unmarked Admin setting. Public contact settings accept this marked fixture only from `sello_test` outside production.

Admin Settings → **Official contact number** → **Save contact number** updates the public footer, contact pages and WhatsApp links. Clearing it hides phone controls without inserting a fallback. Set the genuine approved number through Admin before production deployment.

Seeded sale listings, auction events, testimonials and inspection providers are intentionally excluded from public inventory. They remain available for local Admin management tests. Reference catalogue makes/models remain useful for forms. Real approved providers/services must be added through Admin for public availability; the integration harness uses temporary production-shaped records only inside `sello_test` for positive public-directory tests.
