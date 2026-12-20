# Completed sandbox payment still showing Resume payment

Follow-up to `local-checkout-auth-audit.md`, on `codex/local-checkout-auth-fixes`. Only local `sello_test` / `partner-qa` at 127.0.0.1:27151 was used. No push, PR edit, production connection, tunnel change or new payment was made.

## Actual diagnosis and correction

The reported PKR 5,000 order was `awaiting_payment` locally. Its saved sandbox tracker, checked through Safepay's authenticated reporter API, returned `TRACKER_ENDED`, payment mode, sandbox environment and a PKR 500000-paisa quote matching the order exactly. This was a real gateway read, not a fabricated webhook or a trusted browser return URL.

The existing completed-payment path depended on webhook delivery. Dashboard reads did not recover a completed tracker, and the checkout helper reconciled only cancellation/expiry. The frontend therefore continued rendering Resume payment for a payment Safepay had completed.

The running API's new recovery job corrected the actual order to `paid`, with `payment.verificationSource=safepay_tracker` and a server verification timestamp. Business verification remains pending, explicit activation approval remains required, and no membership term was granted. The actual account also has explicit legacy auction bidder/dealer approvals, explaining Auction Active independently of the new membership. These permissions were preserved.

Actual order evidence, with no credentials or customer personal details: `C:/Users/Lenovo/AppData/Local/Temp/sello-actual-payment-recovery.json`. This private local evidence file is not committed.

## Implementation

- `server/services/businessPaymentReconciliation.js`: verify saved reference, environment, payment mode, currency and amount against the authenticated reporter result; settle completed payments atomically with recipient/Admin receipt notifications; reuse existing transactional fulfillment and paid-order retry. Invalid/mismatched/unavailable reporter responses cannot activate anything.
- Dashboard reads check owner-scoped outstanding payments. Explicit authenticated `POST /api/business-membership/orders/:id/refresh` supports Check payment status. Another dealer/anonymous caller cannot check the order. Checkout rechecks the old order and refuses repayment once received.
- Server startup/one-minute job checks bounded batches of ten with an atomic per-order one-minute lease. Least-recently-checked ordering prevents old unfinished checkouts starving new orders. Normal background scans exclude only the existing exact internal fixture markers; explicit owner-scoped checks still work in QA. No names/email/title heuristics.
- Optional `payment.verificationSource` and `payment.nextStatusCheckAt` fields are backward compatible. No renamed/removed field, required migration or index operation.
- The dealer gets Check payment status and a warning not to pay again before checking. Paid orders disappear from Resume and display the existing `Payment received. Admin approval is pending.` state while approval remains outstanding.
- Admin plan availability now says Available/Unavailable for purchase. It describes the product, not the dealer's term. Legacy feature access gets an explanatory label; computed permissions are unchanged.
- Local sandbox startup preserves the existing app JWT and Google client ID when no sandbox-specific auth values are supplied. Only those two auth defaults are selected from the app configuration; its database, live gateway, email/SMS/upload credentials are not inherited. No secret file was edited or secret value printed. This avoids unnecessarily rotating sessions or dropping an already configured Google client during local payment testing.

## What the owner should do for the reported account

Refresh `/dealer/dashboard?tab=membership`. The PKR 5,000 payment is received; do not pay again. In `/admin/business-membership`, review the business documents/verification. After verification is approved, use Approve paid membership activation if explicit activation approval remains required. These Admin decisions were not performed on the real reported account. Once approved and active, automatic eligibility/provider provisioning remains responsible for access; no dealer-ID assignment is needed. Service setup must still be completed before a provider is publicly listed.

## Executed verification

Baseline was the immediately preceding 180/180 green suite on unchanged source (the intervening commit was audit documentation). New tests use marked, isolated replica-set fixtures and a controlled SDK reporter transport; they do not claim a real delivered webhook.

| Check | Actual result | Evidence |
| --- | --- | --- |
| Actual reported sandbox order | Reporter says completed; saved amount/reference match; local order recovered to paid; verification/activation still pending, no term | `sello-actual-payment-recovery.json` |
| Dashboard confirmation | Paid response and pending-approval message; no verification badge or feature grant | `businessPaymentReconciliation.integration.test.js` |
| Concurrent renewal and late signed event | Five refreshes extend from the existing end date once; later signed-webhook replay does not extend again | Same integration test; controlled reporter/signature boundary |
| Explicit activation approval | Verified payment alone leaves the term absent until Admin approves; repeat checks do not extend again | Same integration test |
| Invalid reporter response | Wrong amount/currency/reference/environment/mode or reporter failure never marks paid | Same integration test |
| Two schedulers / cancellation | One claimed reporter call across two instances; cancelled checkout remains unpaid | Same integration test |
| Batch fairness | Twelve outstanding orders are all reached across bounded batches, not only the oldest ten | `sello-payment-reconcile-api-final.log`: 8/8 passed, zero skips |
| Permission denial | Anonymous 401 and dealer-to-other-order 404 | Same integration test |
| Browser 1366 / 390 | Start with Resume; status check shows payment received; Resume disappears; Admin verification plus explicit activation enables both features once | `sello-payment-reconcile-browser.log`: 10/10 before fairness-only addition; `sello_payment_sync_c03bbec2fdd9` screenshots/results |
| Actual reported dealer UI, 1366 / 390 | Paid/pending-approval message, zero Resume or new-purchase buttons, legacy auction explanation; actual order present in Admin awaiting-activation API list | `sello-reported-payment-ui/results.json` and `paid-awaiting-approval-{width}.png`; short-lived local read-only QA session, not a Google/login test |
| Sandbox build | 4119 modules, 2m7s | `sello-payment-reconcile-build.log` |
| Lint | 115 inherited errors / 46 warnings, zero new diagnostics | `sello-payment-reconcile-lint-comparison.json` |
| First full recovery suite | 190/190, zero failures/skips before the additional fairness case | `sello-payment-reconcile-first-full.log`, 536.42s |
| Final full suite | 191/191, zero failures, cancelled or skipped | `sello-payment-reconcile-full.log`, 404.59s |
| Preserved local auth configuration | 4/4 startup/auth/Google lifecycle unit tests pass, including preserving existing JWT and client ID; actual authenticated read-only account UI passes | `sello-payment-auth-startup.log` |

All artifact names above live under `C:/Users/Lenovo/AppData/Local/Temp`. Before/paid-pending/active/Admin screenshots are named by viewport. The real reported account's payment was corrected only through server-verified gateway reconciliation. Its verification, approval requirements and legacy permissions were not edited. Test records are removed by their exact `_testRunPrefix`; unrelated existing records and seeded records are retained.

Final full-run payment UI artifacts: `sello_payment_sync_2112c28313aa`; existing auth/Admin regression screenshots: `sello-hardening-877ccfc65239`. The actual account screenshots mask identity fields and are not committed. Final safety report `sello-payment-reconcile-safety.json` confirms no new payment fixtures remain, seed counts unchanged (9 users/5 memberships/3 providers/4 cars/3 auctions), the reported order still paid with both approvals outstanding and no term granted, API 4000 Connected, frontend 5173 reachable. No files containing environment secrets changed. Lint has no new diagnostics (the existing 115 errors/46 warnings remain).

## Limits

The actual purchase is now provider-confirmed and recorded, but this is not evidence that Safepay delivered a webhook. Real webhook delivery/redelivery, a real second renewal payment, live refunds and live Google/Cloudinary remain unverified. Controlled signed-event tests are listed separately. No statement that every possible payment path or the production deployment is 100% verified is made.

Code checkpoints: `5879a92` (recovery, UI and initial regressions), `4ebd7ea` (fair batches), `f777774` (preserve existing local auth settings). No remote action.
