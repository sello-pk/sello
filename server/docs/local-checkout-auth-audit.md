# Local checkout and authentication fixes

Subsequent payment-confirmation follow-up: see [membership-payment-reconciliation.md](membership-payment-reconciliation.md). A later real completed sandbox order exposed the missing dashboard/reporter reconciliation path; that report supersedes the payment-verification status below for that specific purchase, without claiming delivered-webhook verification.

Branch: `codex/local-checkout-auth-fixes`, based on merged main `7e2b3da`. No push or PR edit.

## Reproduced causes and fixes

| Finding | Evidence | Fix |
| --- | --- | --- |
| Membership checkout returned 503 before contacting Safepay | `getSafepayConfig()` was null under the ordinary development environment. `.env.sandbox` contained credentials but not the enable flag or return URL. The ordinary development command loads `.env`. Only variable-presence booleans were printed. | A separate `npm run dev:local-sandbox` entry point loads sandbox credentials into the process only and supplies explicit local settings. It refuses production and validates the exact local writable replica set before starting. |
| Two API servers accepted port 4000 on different address families | Read-only process checks found a plain `server.js` supervised by nodemon on `::` and the sandbox launcher on `127.0.0.1`. This allowed localhost requests to reach different configurations. | Stopped only those API listeners and their verified API nodemon supervisor. Started one sandbox API. The launcher now refuses startup if IPv4 or IPv6 port 4000 is occupied. A second launch was executed and correctly refused without affecting the running API. |
| Admin payment enablement looked like gateway readiness | The existing response exposed only the Admin toggle. New local integration assertions failed because `checkoutAvailable` was absent. | Additive `checkoutAvailable` on dealer and Admin membership responses; no existing fields removed. Dealer payment buttons report unavailability and disable attempts while unconfigured; Admin sees a configuration notice separate from its payment toggle. Backend still rejects unavailable checkout. |
| Wrong password produced `Aborted` instead of its credential error | Real browser run `sello_checkout_live_747aaad2ecbb` received 401 with `Invalid email or password`, but rendered `Aborted`. A new inline-error assertion reproduced the problem. | The shared request layer no longer clears the in-flight credential mutation/cache for login/Google/register rejection. Protected-session failures still clear auth. Successful identity changes, logout, refresh and cross-tab isolation retain existing behavior. Login also has persistent inline feedback. |
| Google identity initialization repeated on auth navigation | Auth providers lived inside a route tree deliberately remounted on navigation; the library button initializes on each mount. | Retain the lazy provider after its first auth visit and initialize each Google identity client once, updating the current callback on remount. Preserve the official desktop button, mobile account-window flow, disabled state and auto-select off. Remove the development client-ID prefix log. |
| Admin gap-report pagination retained an actionable previous cursor while loading | First final run: 176/179 passed; one desktop leaf case timed out waiting for the next-page request, with two parent results also failed. The cursor button could still read the previous RTK `data` after the page argument changed. | Render `currentData` for the current cursor, disable actions while fetching, and verify real cursor requests with injected 300ms transport latency at both widths. No report rows or eligibility rules changed. |

Google's [JavaScript reference](https://developers.google.com/identity/gsi/web/reference/js-reference#google.accounts.id.initialize) specifies one identity initialization per page. No external identity-verification response was forged during the manual browser checks.

## Local startup

Stop the existing API and its nodemon supervisor before starting this command from `server`:

```powershell
npm run dev:local-sandbox
```

It uses only `127.0.0.1:27151/sello_test`, replica set `partner-qa`, port 4000, development mode, sandbox Safepay, and local port 5173 for returns. It reads `server/.env.sandbox` without editing it or copying secrets into another file. Required names: `SAFEPAY_SANDBOX_SECRET_KEY`, `SAFEPAY_SANDBOX_PUBLIC_KEY`, `SAFEPAY_SANDBOX_WEBHOOK_SECRET`, `SAFEPAY_SANDBOX_INTENT` (`CYBERSOURCE` or `MPGS`). Missing settings fail closed by name only. Live gateway settings, external provider credentials and legacy grace are not inherited. Outgoing email and general cron are disabled. The authorized local free email remains `local-free@example.test`; no other dealer becomes free.

The launcher prefers sandbox-specific JWT/client settings, otherwise preserves the existing process/app JWT and Google client ID. Only these two auth defaults are selected from the app .env; database and live/external service credentials are not inherited. A process-only random JWT is a last fallback if no configured secret exists. Re-login once if a previous sandbox process signed your token with a different random secret. The seeded local accounts and their local-only password are documented in `server/docs/local-seed.md`; no password is copied here. Read-only hash checks confirmed the documented password matches the active seeded Admin and dealer A/B accounts.

The already-running frontend on 5173 was kept running. No tunnel was started or changed.

## Executed checks

| Check | Actual result | Status / evidence |
| --- | --- | --- |
| Existing full baseline | 170 tests, zero failures/skips, 391.07s | PASS: `sello-checkout-baseline.log` |
| Readiness regression | Unconfigured API reports unavailable; configured sandbox reports available; missing webhook secret disables it again; no term or eligibility grant | PASS: `checkoutAvailability.integration.test.js`; initial failures in `sello-checkout-readiness-before.log` |
| Startup/policy/Google unit regressions | Development defaults, production refusal, missing settings, credentials versus session cleanup, one initialization and current callbacks | PASS: `localCheckoutSetup.test.js` |
| Actual email login, 1366/390 | Wrong password gives visible inline error; valid retry succeeds; `/users/me` matches the fixture dealer | PASS: `sello_checkout_live_f7b31f490b4b/results.json`; `wrong-login-{width}.png` |
| Actual Google SDK loading, 1366/390 | Navigate login -> sign-up -> login; one SDK request per browser context, zero duplicate-initialize warnings, zero page exceptions | PASS for rendering/lifecycle only: same results file. No Google account sign-in was completed. |
| Real Safepay sandbox checkout | App checkout response 200; hosted Safepay page visibly shows sandbox and Rs.1,000.00; real tracker persisted with PKR 100000 paisas, sandbox environment and awaiting_payment status | PASS for checkout creation only: `sello_checkout_live_a14053a9bd89/results.json`, `safepay-hosted.png` |
| Premature activation protection | Unpaid fixture has no term; Auctions and Inspections remain locked | PASS: both manual browser result files |
| Duplicate API launch | Refuses occupied port with actionable message | PASS: `sello-checkout-port-guard.log` |
| First full final suite | 176/179 passed, zero skips; one Admin pagination leaf failure plus two parent failures; preserved unchanged | FAIL: `sello-checkout-first-final-suite.log`, 506.78s |
| Affected database/browser retest after pagination fix | First attempt stopped before fixtures because Docker failed. After authorized recovery: 17/17 passed, zero failures/skips, 42.92s, both widths and delayed cursor requests | PASS: `sello-checkout-hardening-retest.log`, screenshots in `sello-hardening-280fb1373823` |
| Database-free pagination/auth/startup tests | 5/5 passed; renders actual Admin component with current, stale and refetch query states; auth/startup policies exercised | PASS: `sello-checkout-code-only.log` |
| Full suite after final pagination fix | 180/180 passed; zero failures, cancelled or skipped; 458.27s after Docker recovery | PASS: `sello-checkout-final-suite.log` |
| Sandbox build | 4119 modules, 1m37s after final UI changes | PASS: `sello-checkout-build.log` |
| Lint comparison | Main 115 errors/46 warnings; branch 115/46; zero new normalized diagnostics | PASS for parity, not clean lint: `sello-checkout-lint-comparison.json` |

All named artifacts are under `C:/Users/Lenovo/AppData/Local/Temp`. Temporary marked fixtures and generated orders/refresh tokens were removed by exact `_testRunPrefix` only. Existing seeded records were not edited; seeded password validation used hash comparison, not login. No production connection, payment endpoint or data operation occurred. No secrets, hosted checkout passport or access/refresh tokens are printed or committed.

Final safety evidence, repeated after the recovered full run: `sello-checkout-data-safety.json` shows zero checkout-marked rows left in users, memberships, plans, orders and refresh tokens; original local seed counts remain 9 users, 5 memberships, 3 providers, 4 cars and 3 auctions. Database sello_test is writable primary on partner-qa; API 4000 health is 200/Connected and frontend 5173 is 200. The old ordinary environment's database target was also checked by booleans only and was the allowed local sello_test target. Only the dedicated test database was used. Existing unrelated old test data was not deleted. The failed post-outage connection attempt inserted no fixtures.

## Recovered infrastructure outage

After the first full run, MongoDB stopped responding during the focused retest. Direct health check: `MongoServerSelectionError: connection <monitor> to 127.0.0.1:27151 timed out`. Docker's `ps` and test-container-only restart both returned HTTP 500 from `dockerDesktopLinuxEngine`; a read-only older-API check returned the same error. No database guard was relaxed and no alternative database was used.

During the outage, the API and frontend remained running: API health 200 with `database: Disconnected`; frontend 200. A running HTTP process is not a functioning database. Other project containers were running before the outage, so restarting all Docker Desktop required owner confirmation.

The owner explicitly authorized restarting Docker Desktop and continuing. Graceful shutdown became stuck; the supported `docker desktop stop --force` completed it, and Docker Desktop restarted. The other project containers restarted healthy without data access. `sello-mongo-test` was started, and the guarded hello check again confirmed database sello_test, set partner-qa, writable primary true. The existing API reconnected without another restart; health now reports Connected. The affected real-database browser suite passes 17/17 after recovery. No alternative database was used.

## Regression scope and remaining verification

The full existing suite includes membership plans, verification decisions/resubmissions, payment signature/replay and reconciliation, eligibility, legacy access, provider provisioning, Admin permissions, inspection booking/report validation/PDF/shared reports, expiry/renewal date logic, sessions, and blog pagination. Two permanent browser regressions were added to `dealerHardening.integration.test.js` for wrong-password feedback and valid retry at 1366/390. Automated signed-event tests are not evidence of a real Safepay-delivered webhook.

Real completed payment, renewal and delivered webhook remain NOT VERIFIED. No usable public callback host or completed hosted sandbox payment was supplied in this run. In accordance with the earlier instruction to pause for the owner at payment, no Pay button or payment method was submitted. The unpaid QA fixture was cleaned up; it cannot be reused for payment. A new checkout and a reachable registered sandbox webhook are needed for that final gateway exercise.

Live Google account sign-in, real Cloudinary upload, real refunds, production configuration and deployment remain NOT VERIFIED. React DevTools is a development notice; an unload permissions-policy message from inspector/third-party code is not evidence that a membership payment failed. No blanket 100%-of-the-app certification is claimed.

## Local checkpoints

- `fb30528`: safe local sandbox launcher and membership gateway-readiness feedback.
- `5d140da`: credential-error cache policy, inline login feedback, retained Google provider/client, unit and desktop/mobile regressions.
- `0c39b1f`: Admin gap-report current-cursor/loading fix and delayed-network/browser plus database-free rendering regressions. Build, lint, rendering and post-recovery database/browser checks pass.

The original checkout 503 and login/Google issues were reproduced and fixed; a real sandbox hosted checkout was reached. Final local regression gate is green (170 baseline -> 180 final); the ten added results are three readiness/API results, four startup/auth/Google unit results, two browser credential-retry cases and one rendering regression. The earlier failed run is retained, not represented as a pass. This is not a completed real payment. Production certification still requires the external verification listed above.

Final browser artifacts: `sello-hardening-579eb889401c` (login error/retry, refresh and Admin pagination/backfill at both widths), `sello-playwright-qDQYDs` (existing membership/inspection/PDF/sharing browser suite). The existing membership harness records two explicitly expected 404 console entries, one per viewport; see its `browser-errors.json`. Manual local login/Google navigation recorded zero page exceptions and zero duplicate-initialization warnings. Expected rejected-password 401 requests are intentional and remain rejected.

Final verdict: local fixes and regression verified; paid production readiness is NOT certified. Exact remaining payment input is a current reachable HTTPS host registered for the sandbox webhook, followed by owner completion of hosted purchase and renewal when paused. A request for that host was sent; no host was supplied during this run. No gateway-delivered webhook, real renewal, completed/failed hosted payment, live Google account authentication, Cloudinary upload or real refund is labeled PASS.

## Changed-file scope

| Files | Purpose |
| --- | --- |
| `server/package.json`, `server/scripts/startLocalSandbox.js`, `server/services/localSandboxEnvironment.js` | Explicit, guarded local-only sandbox command; no secret file edits or production startup changes |
| `server/routes/businessMembershipRoutes.js` | Additive readiness flag, preserving existing Admin enablement and response fields |
| `client/src/components/features/profile/BusinessMembershipPanel.jsx`, `client/src/pages/admin/BusinessMembershipAdmin.jsx` | Dealer/Admin readiness feedback; no pricing or membership eligibility changes |
| `client/src/pages/auth/Login.jsx`, `client/src/utils/authRequestPolicy.js`, `client/src/redux/services/api.js` | Credential failures reach the form; protected-session cleanup retained |
| `client/src/components/auth/GoogleAuthButton.jsx`, `client/src/utils/googleIdentityButton.js`, `client/src/routes/AppRouter.jsx` | Lazy Google provider/client lifecycle; callback freshness and existing account-selection flows |
| `client/src/pages/admin/InspectionProviderGaps.jsx` | Current-cursor results and locked pending actions |
| `server/tests/checkoutAvailability.integration.test.js`, `server/tests/localCheckoutSetup.test.js`, `server/tests/inspectionGapLoading.test.js`, `server/tests/dealerHardening.integration.test.js` | Readiness/configuration/auth/unit/rendering and real desktop/mobile regressions |
| This audit | Reproduction, actual evidence, recovery history and remaining external verification |

No schema changes, data migration, production settings changes, feature removal, paid-to-free conversion, tunnel change, remote push or PR edit.
