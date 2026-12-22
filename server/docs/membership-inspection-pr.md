# Final membership and inspection regression restoration

Draft for review and staging only. No push, PR action, deployment, production connection, or production data change was performed in this pass.

## Branch reconciliation

The run started on clean `main` at `051e419`, equal to fetched `origin/main`. Its parent `102f4e6` already contains the final automatic paid-membership activation change. `051e419` removed the 29 repository test files at the owner's previous request.

`qa/release-candidate` remains at `f324483` and contains `7a5f56b`; the two histories diverge at `8dec836` with 19 unique commits each. The membership, fulfillment, eligibility and provisioning implementation agrees between the two histories; the route differences are comments. The release-candidate activation work (`aa3937a`, `a45668d`) is functionally represented on main by `102f4e6`. Main also has later login, Terms and UI fixes. No histories were merged and the existing release-candidate worktree was not modified.

`release/final` was created from main. Before this documentation update, its only differences from origin/main are the restored tests. There is **no new production application behavior in this PR**. Merging a test restoration cannot by itself repair a production dashboard connectivity or deployment problem.

## Changes

- Restore all 29 files in `server/tests` from exactly `051e419^`.
- Adapt only `businessMembership.integration.test.js`, `businessPaymentReconciliation.integration.test.js` and `dealerOnboarding.test.js` for the final activation contract. Other restored files are unchanged from that source.
- Verify both payment/verification orderings, concurrent signed local deliveries and recovery, renewal, paid-order recovery, unpaid and terminal states, authorized Admin-only free grants and preserved legacy activation holds.
- Correct the old unpaid-dealer assertion to accept the real current-membership-term denial reason. No application behavior was changed to satisfy a test.
- Replace the stale PR text that said no regression suite exists.

Checkpoint commits: `b01739b` restores/adapts the suite; `74be212` corrects the stale lock-reason assertion. This document's commit records the final evidence and gates.

## Activation behavior already on main

New applications retain the optional `BusinessMembership.requiresActivationApproval` field and its `false` default (`server/models/businessMembershipModel.js:52`). Payment and business verification remain separate. A verified paid order plus approved verification and enabled membership triggers the existing transactional `fulfillBusinessMembership` path (`server/services/businessMembership.js:26`). Verification approval processes waiting paid orders (`server/routes/businessMembershipRoutes.js:554`). The paid order is conditionally claimed in the same transaction as the term, provider and activation notification. Renewal extends from the later of the current end date and now.

Suspension, cancellation, unpaid state, pending verification and an existing explicit activation hold prevent fulfillment. A free-email match alone creates no term; the authorized Admin grant remains necessary. Existing `requiresActivationApproval=true` records are not migrated. Their optional **Approve paid membership activation** action remains usable individually.

The read-only local report found **17 existing held membership IDs**, listed in `qa-evidence/release-final-20261222/activation-holds.json`. The operation executed only a `find` with `_id` projection, after database and replica-set guards. This is a local count; the production count is unknown. No holds were cleared or bulk-updated.

## Executed verification

All database execution used local `sello_test` on `127.0.0.1:27151`, replica set `partner-qa`, writable primary. Recording fixtures carried a unique exact `_releaseQaRun` marker. Both runs ended with unchanged seed fingerprints and zero matching fixture records remaining.

| Recorded journey | 1366 px | 390 px | Evidence directory |
|---|---|---|---|
| Pay, then approve business verification; no second approval; signed replay does not extend twice | PASS | PASS | `qa-evidence/2026-12-22T03-39-23-501Z/A1-{width}` |
| Approve verification, then Check payment status recovery; active term persists after login | PASS | PASS | `qa-evidence/2026-12-22T03-32-24-508Z/A2-{width}` |
| Suspended, cancelled, unpaid, free email without grant, pending verification and existing activation hold stay locked; optional legacy approval works | PASS | PASS | `qa-evidence/2026-12-22T03-39-23-501Z/ALocks-{width}` |
| Provider appears in Admin without typing a dealer ID; setup completed through UI; customer books public service | PASS | PASS | `qa-evidence/2026-12-22T03-32-24-508Z/J3-{width}` |
| Free office and paid dealer booking, validation, Admin/dealer status/report, customer report/PDF, private sharing/revocation/expiry and notifications | PASS | PASS | `qa-evidence/2026-12-22T03-32-24-508Z/J5-{width}` |

Ten final recordings contain **290 read-only cross-checks with zero mismatches**. Each has video, trace and screenshots. Retained first-attempt A1/ALocks failures came from choosing a hidden duplicate status message inside a collapsed accordion; only ignored recorder selectors changed. No application patch was required. Browser actions use actual local UI and API; API/database shortcuts prepare fixtures or cross-check results only.

Controlled external boundaries: document/Cloudinary upload, Safepay sandbox transport plus locally signed webhook fixtures, and cosmetic advertising/avatar assets. No real hosted payment or delivered external webhook is claimed. Google OAuth was not exercised and was not stubbed.

Downloaded short reports have **2 pages** and **964 / 963 extracted characters** (desktop/mobile). Five-photo long reports have **8 pages** and **11,698 / 11,697 extracted characters**. All seven submitted findings appear in full. All **20 rendered pages** were individually inspected, with no clipped or overlapping text. Photos are controlled solid-color images. The short PDF's disclaimer occupies page two with unused space; this is a layout inefficiency, not truncated content, and is unchanged.

An existing separate listing-subscription card can still display Free Plan/Inactive while Business Membership is Active. It reads listing-subscription statistics, not the Business Membership term. This bounded pass does not redesign that pre-existing distinction.

## Suite, build and lint

The original main tip had no tracked test suite after `051e419`. The restored connected baseline ran **193 tests: 189 passed, 3 failed, 1 skipped**. The obsolete lock-reason assertion aborted the shared scenario and caused dependent browser eligibility failures. After adapting that assertion: **193 tests, 192 passed, 0 failed, 1 optional Terms browser check skipped**.

Final suite: **195 tests, 195 passed, 0 failed, 0 skipped**. The final invocation enables `SELLO_INCIDENT_BROWSER`, `SELLO_TEST_BUILT_CLIENT` and `SELLO_TERMS_BROWSER` and runs `node --test --test-concurrency=1` with guarded `SELLO_TEST_URI`. Enabling the Terms browser parent adds its desktop/mobile child tests, explaining the count increase if both execute.

Sandbox build: **PASS**, 4,126 modules, 1m42s, using `node scripts/build-sandbox-qa.mjs` with `NODE_OPTIONS=--max-old-space-size=4096`. Non-agent Node processes were closed first; free physical memory was 1,122 MB and free virtual memory 2,788 MB. The production HTTPS API guard was preserved.

ESLint: **114 existing errors and 46 warnings**, no new diagnostics. One current-client lint execution was performed. All tracked client source/configuration is byte-identical to origin/main (`git diff --quiet origin/main -- client`), so the diagnostics match main without inventing a second execution. This does not mean the repository is lint-clean.

Evidence index: `qa-evidence/release-final-20261222/index.html`. Logs, failed attempts, cross-checks, PDF extracts, every rendered PDF page, memory report, lint report and local activation-hold IDs are linked there. Evidence and temporary recorder helpers are excluded locally and are not committed.

## NOT VERIFIED / production gates

- Current production authenticated dealer dashboard, deployed API/client SHA, failing request/response and connectivity from the affected user's browser. An unauthenticated health response does not certify this flow. The earlier supplied deployment SHA `db4a77f` predates `102f4e6`; the currently deployed SHA was not inspected here.
- Real Safepay E/F: sandbox purchase, renewal, cancelled/failed hosted checkout, public delivered webhook and redelivery. Local signed fixtures are not gateway certification.
- Real Cloudinary storage, live Google OAuth, native share-sheet completion, real refunds/payouts.
- Production replica set, restorable backup, configuration, indexes, held-record inventory, real public catalogue and contact data.

**Staging: GO for review and controlled deployment/smoke tests**, with the local suite and sandbox build gates passed. **Production: NO-GO certification from this pass** until the affected authenticated dashboard and external/deployment gates are verified. Do not claim the production incident fixed merely because local recordings pass.

## Deployment review

Back up first and verify restoration and replica-set support. Verify the deployed SHA includes `102f4e6`; deploy matching API before client. Review production settings through the approved operations process without exposing values, keep `LEGACY_DEALER_GRACE_UNTIL` off, and do not enable live checkout without approved live credentials. Review held records read-only and clear only deliberately selected eligible paid records through the existing Admin action. Smoke-test the actual affected account, payment/verification states, both feature links, provider visibility, booking/report/PDF and share revocation. Roll back matching application versions without dropping additive fields, indexes or newer payment data. See `release-runbook.md` for the broader release procedure.

Client summary: the final automatic-activation code is already on main, and local desktop/mobile membership and inspection workflows have now been recorded successfully. Regression tests are restored. Production and real external payment/upload verification remain separate release gates.
