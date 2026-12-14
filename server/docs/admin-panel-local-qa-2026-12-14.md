# Local Admin QA — 14 December 2026 (PKT)

Branch: `codex/membership-inspection-ready`. Baseline: `09557a7`.

The requested Admin dark backgrounds/sidebar now use the footer navy `#050B20`. Existing `primary-500` accent controls and semantic status/chart colors remain. The color change is scoped to Admin; the public footer was verified as `rgb(5, 11, 32)`.

Final backend regression: **93 passed, 0 failed, 0 skipped**. Baseline was **89 passed**. Four new cases comprise two eligibility unit cases and two Mongo-backed Admin audit/finance integration cases. Sandbox build: **PASS**, 4,111 modules, 1m 3s. The production HTTPS API guard was not changed.

This is evidence for the executed local workflows, not a claim that every conditional control or external payment works. **Verdict: tested local fixes verified; NOT READY for unconditional release/sign-off while J/K exclusions remain.** Real Safepay checkout/webhooks/refunds and production deployment were outside this authorized run.

## A–K execution matrix

All UI workflows below ran in real Chromium/Playwright at 1366px and 390px. Assertions inspected real API/Mongo state; successful UI workflows were not mocked.

| Check | Steps run | Expected | Actual | Result | Screenshots / evidence |
|---|---|---|---|---|---|
| A | Create, edit price/duration, disable/enable and archive a plan; submit negative price and zero duration. | Plan controls persist; invalid values rejected; existing terms retain their snapshot. | All listed UI controls passed. Dealer plan list reflects changes; original term snapshot unchanged. Real new Safepay purchase excluded. | PASS — UI/API contract | [1366px](C:/Users/Lenovo/AppData/Local/Temp/sello-adminqa-crZhZz/1366-A-plan-controls-validation-and-price-snapshot.png) / [390px](C:/Users/Lenovo/AppData/Local/Temp/sello-adminqa-crZhZz/390-A-plan-controls-validation-and-price-snapshot.png) |
| B | Search/filter/paginate 27 requests; review B, request evidence, upload/resubmit, download proof, approve; reject C with a new reason. | 25/2 pagination; messages and decisions synchronize; approval alone grants no paid access. | Passed at both widths. B remains locked without a term; C sees the rejection reason. Seeded state subsequently restored. | PASS | [1366px](C:/Users/Lenovo/AppData/Local/Temp/sello-adminqa-crZhZz/1366-B-filters-pending-and-rejection-reason.png) / [390px](C:/Users/Lenovo/AppData/Local/Temp/sello-adminqa-crZhZz/390-B-filters-pending-and-rejection-reason.png) |
| C | Apply/upload for authorized free dealer; Admin verify/approve/grant; attempt grants to A/B. | No automatic term/badge; only authorized verified email may receive an Admin grant. | Both features appear after the approved grant. A/B grant controls absent and API attempts return 403. | PASS | [1366px](C:/Users/Lenovo/AppData/Local/Temp/sello-adminqa-crZhZz/1366-C-authorized-free-grant-with-verification.png) / [390px](C:/Users/Lenovo/AppData/Local/Temp/sello-adminqa-crZhZz/390-C-authorized-free-grant-with-verification.png) |
| D | Suspend/reactivate A; extend, cancel, enable without payment, renew; arrange expiry. | Both features track status; extension uses existing end; renewal after cancellation starts a new term. | UI and dealer checks passed. Extensions/renewals used explicit verified-paid local fixtures, not gateway payments. Concurrent expiry/recovery covered by Mongo tests. | PASS — local lifecycle | [1366px](C:/Users/Lenovo/AppData/Local/Temp/sello-adminqa-crZhZz/1366-D-suspend-reactivate-extend-cancel-renew.png) / [390px](C:/Users/Lenovo/AppData/Local/Temp/sello-adminqa-crZhZz/390-D-suspend-reactivate-extend-cancel-renew.png) |
| E | Read computed reasons, legacy report/D dashboard; revoke/restore each feature on A. | Legacy access preserved; Admin blocks win; removing a block restores eligible access. | A/B/C/E views, free-dealer workflow, D legacy access and both overrides passed. | PASS | [1366px](C:/Users/Lenovo/AppData/Local/Temp/sello-adminqa-crZhZz/1366-E-eligibility-legacy-and-admin-overrides.png) / [390px](C:/Users/Lenovo/AppData/Local/Temp/sello-adminqa-crZhZz/390-E-eligibility-legacy-and-admin-overrides.png) |
| F | Create prefixed paid-awaiting-approval order for B; review/activate; inspect history, totals and export CSV by exact reference. | Paid-pending message/alert; correct amount/plan/status/reference; activation exactly once. | Passed. CSV contains exact order/reference and 500000 paisas. Synthetic verified-paid orders are explicitly test fixtures; no gateway calls. | PASS — local fixture flow | [1366px](C:/Users/Lenovo/AppData/Local/Temp/sello-admin-finish-PbTkxY/1366-F-payment-totals-and-reference-export.png) / [390px](C:/Users/Lenovo/AppData/Local/Temp/sello-admin-finish-PbTkxY/390-F-payment-totals-and-reference-export.png) |
| G | Create/edit provider and offer price/description; availability/status; booking pagination; office reschedule/start/draft/invalid and valid report; customer PDF/share/revoke. | Changes persist and public visibility follows status; invalid reports rejected; report/PDF/share accurate and revocable. | Passed both widths. Includes provider suspend/restore, negative stored mileage rejection, customer Report ready, PDF preparation/download, clipboard copy, anonymous viewing and revocation. | PASS | [1366px](C:/Users/Lenovo/AppData/Local/Temp/sello-admin-finish-gx96qz/1366-G-report-copy-and-sharing-controls.png) / [390px](C:/Users/Lenovo/AppData/Local/Temp/sello-admin-finish-gx96qz/390-G-report-copy-and-sharing-controls.png) |
| H | Inspect persisted mutations and Activity Log; verify manual refund, withdrawal and settlement audit transitions. | Actor, action, time and before/after displayed; successful actions audited. | Passed. Fixed empty Activity Log and added missing transitions. Independent refund review and one audit for five concurrent settlement requests verified against Mongo. | PASS | [1366px](C:/Users/Lenovo/AppData/Local/Temp/sello-admin-finish-PbTkxY/1366-H-activity-log-real-entries.png) / [390px](C:/Users/Lenovo/AppData/Local/Temp/sello-admin-finish-PbTkxY/390-H-activity-log-real-entries.png) |
| I | Use dealer/customer/inspector and anonymous sessions against Admin pages and read/mutation APIs. | Role denial/redirect; API 403 or anonymous 401. | All exercised membership/inspection route denials passed at both widths; additional owner/document isolation tests passed in full suite. | PASS | [1366px](C:/Users/Lenovo/AppData/Local/Temp/sello-adminqa-crZhZz/1366-I-admin-permission-denials.png) / [390px](C:/Users/Lenovo/AppData/Local/Temp/sello-adminqa-crZhZz/390-I-admin-permission-denials.png) |
| J | Compare all 23 other Admin pages with main at both widths. | No functional or visual regression; no errors. | 46 comparisons passed with 0 pixel differences before the requested theme change. Both main and feature exposed the same historical example.test avatar DNS error on Dealer Management. Zero-resource-error certification is therefore blocked. Navy theme and repaired Activity Log are intentional later differences. | BLOCKED — zero-error requirement | [46 comparisons](C:/Users/Lenovo/AppData/Local/Temp/sello-scope-UPYr0D/browser-results.json) |
| K | Exercise plan/tool/payment settings, provider row controls, report/share controls, withdrawal decisions, independent manual refunds and settlements. | Controls act or validate clearly; no silent failures. | Recorded 53 distinct control labels in the main run, with additional financial/share controls exercised later. Real Safepay refund/status outcomes, native OS share completion and sending email/WhatsApp were not executed. Conditional control coverage is not claimed exhaustive. | BLOCKED — excluded/remaining conditional outcomes | [1366px](C:/Users/Lenovo/AppData/Local/Temp/sello-admin-finish-PbTkxY/1366-K-manual-refund-and-settlement-fixtures.png) / [390px](C:/Users/Lenovo/AppData/Local/Temp/sello-admin-finish-PbTkxY/390-K-manual-refund-and-settlement-fixtures.png) |

## Fixes and checkpoints

| Commit | Fix |
|---|---|
| `936cce1` | Membership/plan/override/evidence audit before/after values; office progress/draft/report/provider/withdrawal audit coverage; valid dealer audit event. |
| `ba1de62` | Registration approval no longer creates legacy auction approval. Optional `dealerInfo.membershipEligibilityRequired` defaults false to preserve existing legacy dealers; explicit legacy flags remain honored. |
| `4882c93` | Office reschedule uses the same Admin office/provider scope as report fulfillment, rather than requiring Admin ownership of the office. |
| `414a70c` | Activity Log expected an object but received an array. Localized response adaptation and additive server pagination/filtering restore real records while preserving the API data-array contract. |
| `5230ec9` | Manual inspection refunds and settlements now retain old/new audit state; concurrent settlement replays generate one successful change/audit. |
| `5eeb53f` | Admin dark surfaces/sidebar match footer navy; primary accent tokens retained. |
| `49dbd81` | Hardened browser navigation/cold Vite warm-up, checked the real Dashboard reference heading, and retained failure diagnostics/screenshots. No assertions skipped or gateway success mocked. |

The tests exposed a new fixture collision (two completed reports for the original customer); the audit fixture now has its own owner. Intermediate runs also exposed cold browser resource/loading failures and a comparison helper incorrectly requiring a `<main>` on the dealer reference page. One diagnostic invocation from the repository root also failed a test whose child command requires the server working directory; the final suite ran from `server`. These failures are preserved in earlier logs; only the final green run is used for the regression verdict.

## Validation evidence

- Baseline full suite: `C:/Users/Lenovo/AppData/Local/Temp/sello-admin-baseline.log` — 89/89.
- Final full suite: `C:/Users/Lenovo/AppData/Local/Temp/sello-admin-final-suite-7.log` — 93/93, zero skipped. Command from `server`: `node --test`, with `SELLO_TEST_URI` explicitly selecting the Docker `sello_test` replica set.
- Final suite browser artifacts: `C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-xDb1lV/`.
- Final safety proof: `C:/Users/Lenovo/AppData/Local/Temp/sello-admin-final-safety.json` — `sello_test`, writable `partner-qa`, 143 seeded records, zero owned QA records remaining, ports 27151/4000/5173 reachable.
- Final sandbox build: `C:/Users/Lenovo/AppData/Local/Temp/sello-admin-sandbox-build.log`. Command from `client`: `npm run build:spa -- --mode sandbox`, process-only `VITE_API_URL=/api`.
- Main workflow evidence: `C:/Users/Lenovo/AppData/Local/Temp/sello-adminqa-crZhZz/results.json` and `sello-adminqa-B4ApRm/results.json` under the same Temp directory. These retain initial failures as well as passes; affected cases were re-run.
- Final financial/audit/color evidence: `C:/Users/Lenovo/AppData/Local/Temp/sello-admin-finish-PbTkxY/results.json` — 15 passed / 1 mobile provider locator failure.
- Affected provider/sharing re-test: `C:/Users/Lenovo/AppData/Local/Temp/sello-admin-finish-gx96qz/results.json` — 4/4 passed. The provider locator was corrected to match its existing filled textarea value; no provider behavior was changed to satisfy it.
- Real generated PDFs: `sello-adminqa-B4ApRm/1366-inspection-report.pdf` and `390-inspection-report.pdf`; PDF-share fallback downloads are in `sello-admin-finish-gx96qz/`.
- Navy screenshots: `C:/Users/Lenovo/AppData/Local/Temp/sello-admin-finish-PbTkxY/1366-color-dashboard.png` and `390-color-dashboard.png`, plus Membership, Inspection and Activity Log at both widths.

## Changed release files

- `server/controllers/adminController.js`: registration approval, valid audit actions, Activity Log filtering/pagination.
- `server/routes/businessMembershipRoutes.js`: sanitized before/after audit snapshots and new eligibility field projection.
- `server/routes/inspectionMarketplaceRoutes.js`: Admin office reschedule scope and mutation/financial audit history.
- `server/models/userModel.js`: optional compatibility field, default false. No field renamed or removed, no destructive migration.
- `server/services/dealerFeatureEligibility.js`: distinguish new registration verification from legacy submission access.
- `server/tests/dealerFeatureEligibility.test.js`: new-registration denial and legacy-preservation regressions.
- `server/tests/businessMembership.integration.test.js`: real-database audit/finance/concurrency coverage, isolated fixtures and reliable browser diagnostics.
- `client/src/redux/services/adminApi.js`: localized Activity Log response adapter; no unrelated API behavior changed.
- `client/src/components/features/admin/AdminLayout.jsx`, `client/src/index.css`: requested scoped navy Admin theme.
- This report. Temporary one-off browser QA scripts are excluded from release files.

## Safety and remaining limits

All database connections used `sello_test` on the existing `partner-qa` replica set at `127.0.0.1:27151`. Browser mutations of seeded records were snapshotted in memory and restored; **143 seeded records matched their original snapshots after each completed local UI run**. Extra users, plans, orders, bookings, wallet entries, notifications and audits were removed only under the exact unique run marker. No database was dropped; nothing outside `sello_test` was touched. Historical unmarked test data was preserved, including the existing bad avatar URL noted in J.

The API was restarted only on port 4000 with the authorized process-only sandbox/free-email settings. The existing frontend on 5173 was kept running. Sandbox secrets were neither printed nor written to files. No real email, SMS, bank transfer, Safepay checkout or production gateway call was made. No tunnel was started or changed. No push, PR edit, merge or deployment was performed by this run. An external checkout/merge occurred during execution; work returned to the authorized feature branch.

For a complete release verdict, separately execute the excluded gateway cases using a real sandbox captured payment and delivered webhook, and test native device sharing if that outcome is required. This report does not authorize replying “Acknowledge” to Safepay or certify production readiness.
