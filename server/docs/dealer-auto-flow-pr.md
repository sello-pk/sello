# Dealer eligibility, inspection provisioning and session safety

Active dealers previously encountered a membership-only dashboard and eligible, approved businesses could have no inspection provider record. Membership requests lacked consistent feedback, and account caches could retain a previous identity. This branch connects those states: eligible dealers get a private inspection profile automatically, Admin receives a review queue/count, submitters see feedback, and account changes clear private state.

Membership remains paid. Only the configured authorized email can receive an Admin-granted free term. Verification and payment remain separate. Shared server eligibility and explicit legacy allowances remain authoritative; Admin blocks win. No badge is granted by profile provisioning. LEGACY_DEALER_GRACE_UNTIL remains off and grants nothing.

## State synchronization

| Step | Before | After |
| --- | --- | --- |
| Registration / Dealer role | Old verification flag hid the full dashboard | Dealer role opens the dashboard; verification, membership and setup are separate checklist states |
| Application / evidence | Saved without clear feedback or Admin notice | Pending queue/count, Admin in-app notice, success feedback and dashboard redirect |
| Admin decision | Status could lack dealer feedback | Approve/reject/more-info reason appears to dealer with a private notification |
| Payment / term | Payment and verification separate; eligible profile might be absent | Still separate; transactional fulfillment provisions a private skeleton and sends activation/renewal notice |
| Eligibility | Shared server permission and UI onboarding disagreed | Both Auctions and Inspections reflect shared server eligibility; expiry/suspension/revocation lock access; explicit legacy allows preserved |
| Provider | Required manual owner-ID assignment | Lifecycle/dashboard hooks create deterministically; production Admin dry-run and confirmed backfill repair older gaps |
| Public discovery / slots | Could disagree about service readiness | Both require current eligibility and complete service setup; incomplete profiles stay private |
| Notifications | Broadcast read ignored targetRole | Recipient and role are enforced on reads and read actions |
| Session | Previous account caches and delayed requests could survive | Cache reset, tab synchronization, stale-response guards, same-account refresh and mismatched-cookie rejection |

## Backfill contract and safety

GET /api/admin/inspection-marketplace/provider-gaps is read-only, Admin-authorized and paginated. Each page contains scanned/missing counts and IDs only, without names or contact details. POST /api/admin/inspection-marketplace/provider-backfill requires explicit owners (1â€“20 IDs) and confirmation=CREATE_MISSING_INSPECTION_PROFILES. The UI requires row selection and a separate confirmation checkbox.

Each created provider and its ID-only audit commit in one per-dealer MongoDB transaction. Audit failure rolls back creation. Repeated/concurrent requests reuse the existing profile; ineligible accounts receive no profile. No verification, membership, badge or price changes. Profiles start pending, setupComplete=false, with empty services/hours. Existing IDs and completed/legacy profile data are preserved.

Public exclusions use only these exact internal fields: _localSeedSource, _localSeedKey, _qaRunPrefix, _scopeAuditPrefix, _adminQaPrefix, _testRunPrefix. Names, titles, addresses and email domains do not determine seed status. Unmarked historical QA records need explicit reviewed tagging; never guess from text.

## File classification against main

A = core feature, tests and documentation. B = shared code used elsewhere. C = other feature surface; changes are bounded below. KEEP all listed changes together because the regression suite covers their interaction.

| Class | File | Purpose / shared impact |
| --- | --- | --- |
| B | `client/src/components/Navbar.jsx` | Dealer-role routing and signed-in email; all account menus use this component. |
| A | `client/src/components/features/CarInspection/InspectionReport.jsx` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| B | `client/src/components/features/admin/AdminLayout.jsx` | Permission-gated membership navigation and pending badge; all Admin pages share the shell. |
| A | `client/src/components/features/profile/BusinessMembershipPanel.jsx` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| A | `client/src/components/features/profile/DealerOnboarding.jsx` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| B | `client/src/components/shared/AuthSessionBoundary.jsx` | Remount account state and synchronize cross-tab identity changes. |
| B | `client/src/contexts/SocketContext.jsx` | Reject a late socket connection when the signed-in token changed. |
| B | `client/src/main.jsx` | Register resets for all RTK API slices and mount session boundary. |
| A | `client/src/pages/admin/BusinessMembershipAdmin.jsx` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| A | `client/src/pages/admin/InspectionDealerPicker.jsx` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| A | `client/src/pages/admin/InspectionMarketplaceAdmin.jsx` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| A | `client/src/pages/admin/InspectionProviderForm.jsx` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| A | `client/src/pages/admin/InspectionProviderGaps.jsx` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| B | `client/src/pages/auth/Login.jsx` | Associate remember-me control with its visible label; email/Google login uses shared session helper. |
| A | `client/src/pages/dashboards/DealerDashboard.jsx` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| C | `client/src/pages/dashboards/SellerDashboard.jsx` | Dealer-role visitors go to Dealer Dashboard; individual seller flow remains. |
| A | `client/src/pages/features/InspectionMarketplace.jsx` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| B | `client/src/redux/services/adminApi.js` | Ignore stale account responses and refresh results after identity changes. |
| B | `client/src/redux/services/api.js` | Ignore stale account responses/refresh results; used throughout the app. |
| A | `client/src/redux/services/businessMembershipApi.js` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| A | `client/src/redux/services/inspectionApi.js` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| B | `client/src/utils/authCacheInvalidate.js` | Reset account API caches, rather than only invalidating profile tags. |
| B | `client/src/utils/authSessionEvents.js` | Non-credential revision events, account storage cleanup and optional Google auto-selection reset. |
| B | `client/src/utils/tokenManager.js` | Unified login/logout; preserve expired subject while the server attempts refresh. |
| B | `client/src/utils/tokenRefresh.js` | Bind refresh to signed-in subject; reject late or mismatched responses. |
| A | `server/config/legacyDealerGrace.js` | Reserved informational setting; disabled, grants no access. |
| B | `server/controllers/adminController.js` | Existing verification response calls shared provisioning only after eligibility checks. |
| C | `server/controllers/auctionController.js` | Public list and live-header lookup use exact marker exclusions; bidding/end processing unchanged. |
| B | `server/controllers/authController.js` | Bind optional access bearer to refresh-cookie owner before rotation; retain cookie-only clients and return Admin redirect metadata on email login. |
| C | `server/controllers/car/queryController.js` | Public catalogue uses exact marker exclusions; private inventory unchanged. |
| B | `server/controllers/userDomainController.js` | Enforce direct-recipient/targetRole audiences on notification reads and read actions. |
| A | `server/docs/dealer-auto-flow-evidence.md` | Implementation, evidence, safety or deployment documentation. |
| A | `server/docs/dealer-auto-flow-pr.md` | Implementation, evidence, safety or deployment documentation. |
| A | `server/docs/dealer-hardening-results.md` | Implementation, evidence, safety or deployment documentation. |
| A | `server/docs/dealer-inspection-auto-flow.md` | Implementation, evidence, safety or deployment documentation. |
| B | `server/models/auditLogModel.js` | New backfill audits may omit email; other audit operations retain the existing email requirement. |
| A | `server/models/inspectionMarketplaceModel.js` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| A | `server/routes/businessMembershipRoutes.js` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| A | `server/routes/inspectionMarketplaceRoutes.js` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| A | `server/scripts/reportDealerInspectionGaps.js` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| A | `server/services/businessMembership.js` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| A | `server/services/businessMembershipEvents.js` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| A | `server/services/dealerInspectionBackfill.js` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| A | `server/services/dealerInspectionProvisioning.js` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| A | `server/services/dealerOnboarding.js` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| A | `server/services/inspectionNotifications.js` | Dealer onboarding, membership lifecycle/review, inspection setup/provisioning, or related in-app feedback. |
| B | `server/services/publicRecordVisibility.js` | Exact internal marker exclusions shared by public catalogue, auction/header and inspection reads. |
| A | `server/tests/authSessionIsolation.test.js` | Guarded unit/integration/browser regression coverage; local sello_test only for database writes. |
| A | `server/tests/businessMembership.integration.test.js` | Guarded unit/integration/browser regression coverage; local sello_test only for database writes. |
| A | `server/tests/dealerAutoFlow.integration.test.js` | Guarded unit/integration/browser regression coverage; local sello_test only for database writes. |
| A | `server/tests/dealerHardening.integration.test.js` | Guarded unit/integration/browser regression coverage; local sello_test only for database writes. |
| A | `server/tests/dealerInspectionProvisioning.test.js` | Guarded unit/integration/browser regression coverage; local sello_test only for database writes. |
| A | `server/tests/dealerOnboarding.test.js` | Guarded unit/integration/browser regression coverage; local sello_test only for database writes. |

## Risks and compatibility

- Production backfill and paid fulfillment need a replica set or mongos. A standalone refuses backfill before writing; an audit failure leaves no partial provider. Do not deploy on a standalone.
- Changes are additive: no schema field renamed/removed, no required data migration. New setup/provisioning fields have compatible defaults; older-shaped records are regression-tested. Existing explicit legacy flags remain; no new legacy entitlement or grace is granted.
- Shared auth changes affect every authenticated page. Email login now returns status/adminRole/roleId consistently so valid Admin accounts reach their dashboard. Expired signed access tokens are retained provisionally for refresh; the API verifies identity and permissions. Refresh rejects a signed subject for a different cookie owner without consuming that legitimate cookie. Cookie-only clients still work. This does not detect logout from Google's own website.
- All API caches are reset on identity change. Role-targeted notices reach that role only. Existing broadcast read state remains global as before; per-recipient broadcast receipts are outside this change.
- Exact marker filtering intentionally stops hiding legitimate businesses with words such as test, local or demo. Unknown old test records cannot safely be classified by their text.
- Deploy API before frontend because the new backfill DTO includes confirmation/batch metadata. The operational backfill is separate from deployment and must be reviewed before applying.

## Tests and evidence

Baseline for this final hardening pass: 145/145, zero skips. Final full suite: 161/161, zero failures or skips; sandbox build passes (4,116 modules). Client lint matches main exactly: 115 errors / 47 warnings, zero added diagnostics. The final counts, commands, screenshots and diagnostic comparison are recorded in [dealer-hardening-results.md](dealer-hardening-results.md). Tests boot an ephemeral API and use only local sello_test on partner-qa at 127.0.0.1:27151. Prefix-owned fixtures are cleaned by exact IDs/owners; seeded records remain. No production database was accessed.

Targeted coverage includes production-mode read-only dry run, Admin denial/confirmation/batch limits, five simultaneous backfills, repeated runs, forced audit rollback, private incomplete profiles, exact marker/legitimate title cases, expired same-account refresh, mismatched/invalid access identity, email/remember-me/logout, notification audiences, and desktop/mobile browser checks. Google credential-verification is stubbed only at the external verification boundary, and does not certify live OAuth. Existing full-suite coverage includes dealer application/evidence, Admin decisions, lifecycle, signed payment replay/recovery, report validation/PDF/share, permissions and account switching.

## NOT VERIFIED

- Real Safepay sandbox E/F: delivered public webhook, hosted purchase/renewal/cancellation, real gateway retry and reconciliation. No real HTTPS host supplied for this task. Signed local tests do not certify delivery.
- Real Cloudinary upload/storage credentials and live private document delivery. Browser tests use the controlled upload boundary.
- Live Google OAuth consent/credential verification, production client IDs, origins and cookies. No claim of detecting Google-side logout.
- Production replica set, backups, index preflight, environment configuration and deployment smoke test.
- Production catalogue/official contact values, external native-share UI, live refunds and client approval of inspection design remain deployment/business checks, not local test guarantees.

## Deployment runbook

1. Backup first: take a verified database snapshot and record deployed API/client versions plus configuration names securely. Confirm restore access; do not put credentials in the PR or logs.
2. Verify production MongoDB supports transactions (hello returns setName, or mongos). Review index preflight and legacy eligibility reports from the existing deployment runbook. Confirm FREE_MEMBERSHIP_EMAIL is the authorized address, DEBUG_AUTH is off, LEGACY_DEALER_GRACE_UNTIL is unset/off, production HTTPS API URL guard remains enabled, and payment mode is explicitly configured. Do not enable live payments as part of this PR.
3. Deploy the backward-compatible API first, then frontend. Confirm health, worker startup, authentication, ordinary pages and existing data rendering before running backfill. Sandbox build is for local QA; production must use approved public HTTPS settings.
4. As Admin, open Inspection Marketplace and expand Eligible dealers missing an inspection profile. Paginate the read-only report. Review dealer IDs against the Admin eligibility view; confirm no membership/verification decision is being bypassed.
5. Select reviewed IDs only, check the explicit confirmation, then apply no more than 20 at a time. Inspect created/existing/ineligible/failed counts and the ID-only audit records. Failed IDs can be reviewed/retried; repeated or concurrent batches are idempotent. Never use direct broad database writes or a destructive migration.
6. Smoke test: paid and approved dealer sees both features without manual owner assignment; incomplete provider is private; valid configured service appears and slots agree; suspend/reinstate changes access immediately. Submit/review/resubmit an application, inspect notifications and redirects. Complete a test inspection, download PDF, create/revoke a private share link. Test ordinary-user/Admin permission denials and logout/account switching. Separately execute the NOT VERIFIED external checks on staging.
7. Rollback: stop applying batches, revert deployment to known API/client versions together and monitor. Preserve valid providers, paid orders, membership terms, audit entries and reports; additive fields do not require removal. Do not delete profiles or restore a database wholesale over new payments. A restore needs a reviewed, time-scoped recovery plan with payment reconciliation.

## Manual review checklist (staging / production)

- [ ] Production replica-set/index/configuration and backup checks completed.
- [ ] Dry-run IDs reviewed before any confirmed production backfill.
- [ ] Existing legacy dealer and older listing/inspection records smoke-tested.
- [ ] Real upload, live Google OAuth and sandbox Safepay E/F verified on staging.
- [ ] Public catalogue/contact data and client inspection design approved.
- [ ] Rollback versions and monitoring assigned.

## Client-facing summary

Paid, verified dealers automatically receive Auctions and Vehicle Inspections access and a private service profile. The dashboard shows verification, membership and setup separately. Admin review, notifications and submission feedback are connected, and switching accounts clears the previous account's state. Local regression evidence is provided; external payment, upload, OAuth and production checks must pass before a release is certified.
