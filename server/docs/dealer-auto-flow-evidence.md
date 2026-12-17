# Dealer automatic-flow visual evidence

Left: rebuilt main (3a917f0). Right: this branch. Both use the same guarded, after-fix test API and controlled records; these pairs compare frontend behavior and layout, not the old backend. Original before-fix backend/state evidence remains linked in the main audit report. Raw artifacts stay local and are not committed.

| Screen | Width | Paired screenshot |
| --- | --- | --- |
| newDealer | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-1366-newDealer.png) |
| legacy | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-1366-legacy.png) |
| googleDealer | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-1366-googleDealer.png) |
| applicant | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-1366-applicant.png) |
| eligible | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-1366-eligible.png) |
| admin-auto-provider | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-1366-admin-auto-provider.png) |
| applications-queue | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-1366-applications-queue.png) |
| public-inspections | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-1366-public-inspections.png) |
| admin-eligibility | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-1366-admin-eligibility.png) |
| newDealer | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-390-newDealer.png) |
| legacy | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-390-legacy.png) |
| googleDealer | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-390-googleDealer.png) |
| applicant | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-390-applicant.png) |
| eligible | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-390-eligible.png) |
| admin-auto-provider | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-390-admin-auto-provider.png) |
| applications-queue | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-390-applications-queue.png) |
| public-inspections | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-390-public-inspections.png) |
| admin-eligibility | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-390-admin-eligibility.png) |
| application submission | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-1366-application-success-redirect.png) |
| evidence submission | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-1366-evidence-success-redirect.png) |
| application submission | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-390-application-success-redirect.png) |
| evidence submission | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-2a81072d3331/paired-390-evidence-success-redirect.png) |

## Final session evidence

The final full suite passed 145/145. Latest artifacts: C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-cab013f1fcec. These supplement the priority-3 paired images above.

| Screen | Width | Screenshot |
| --- | --- | --- |
| Account switch and server-backed email | 1366 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-cab013f1fcec/auth-1366-account-switch.png) |
| Account switch and server-backed email | 390 | [Open](C:/Users/Lenovo/AppData/Local/Temp/sello-auto-flow-cab013f1fcec/auth-390-account-switch.png) |

## Final hardening browser evidence

Executed at 1366 and 390 px with actual email login and a real local replica-set database. Expired access tokens refreshed without changing server identity; Admin dry-run stayed read-only until a row and confirmation were selected, then created one private incomplete profile and one audit. Google external verification is not part of these screenshots.

| Case | Width | Evidence |
| --- | --- | --- |
| Same-account expired refresh | 1366 | [Screenshot](C:/Users/Lenovo/AppData/Local/Temp/sello-hardening-de172cca97f8/refresh-1366.png) |
| Same-account expired refresh | 390 | [Screenshot](C:/Users/Lenovo/AppData/Local/Temp/sello-hardening-de172cca97f8/refresh-390.png) |
| Confirmed Admin backfill | 1366 | [Screenshot](C:/Users/Lenovo/AppData/Local/Temp/sello-hardening-de172cca97f8/admin-backfill-1366.png) |
| Confirmed Admin backfill | 390 | [Screenshot](C:/Users/Lenovo/AppData/Local/Temp/sello-hardening-de172cca97f8/admin-backfill-390.png) |

Targeted combined run: 23/23, zero skips. C:/Users/Lenovo/AppData/Local/Temp/sello-hardening-targeted-final.log. Final full-suite gate is recorded in dealer-hardening-results.md.

Latest final gate: 161/161, zero skips. Dealer and Admin expired-refresh screenshots plus confirmed backfill screenshots at both widths: C:/Users/Lenovo/AppData/Local/Temp/sello-hardening-b11d56f44017. Results: results.json in that directory. Full log: C:/Users/Lenovo/AppData/Local/Temp/sello-hardening-final-suite.log.
