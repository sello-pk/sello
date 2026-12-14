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

Creates Pakistan/provinces/cities, nine makes and 34 models, years 1995 through the current year, vehicle types/Car fields, three paid membership plans, free Okara plus seven paid described services and one legacy service, three providers with daily recurring schedules covering the next 14 days, four listings, two live auctions and one ended auction, one existing bid, local funded bidder wallets, and three sample inspections. Active local membership terms are labelled fixtures, not gateway payment evidence. No gateway, tunnel, email, SMS or upload is called.

The inspection, listing, auction and estimator forms read the shared `/api/categories` catalogue through `useCarCategories`. Missing active make/model/year documents cause the empty dropdowns; no production UI hardcoding or schema migration is needed.
