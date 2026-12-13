# Inspection UI consistency audit

The existing SELLO pages are the reference. No client-supplied design file is being compared. This work changes presentation and accessible interaction styling only. Routes, labels used by tests, API contracts, eligibility, pricing, privacy and payment behavior remain authoritative.

## Existing design system

- Tailwind primary-500 is #FFA602. Primary 50–400 provide tints and lighter accents. Darker primary aliases resolve to 500. Neutral surfaces use slate/gray, white cards and slate-900 text. Semantic success uses emerald, pending uses amber, errors use rose/red.
- Global CSS uses sans-serif. There is no custom font scale. Existing pages use text-2xl/3xl bold page headings, text-lg semibold section headings and text-sm supporting text.
- Existing containers use max-w-6xl/7xl, px-4 with wider desktop padding, gap/space-4 or 6, rounded-lg controls, rounded-xl/2xl cards, border-slate-200 and shadow-sm.
- Public marketplace primary buttons already use min-h-11, primary-500, slate-950 text, focus outlines and disabled opacity. These provide a suitable inspection-wide control reference.
- Loading.jsx supplies Spinner, Skeleton and card/table skeletons. AccordionSummary supplies the approved rotating chevron. SearchableSelect is the existing searchable selection component. AdminLayout owns Admin navigation and layout. Admin Pagination owns pagination. AuctionStatusBadge establishes compact pills and emerald completed status. Toasters use react-hot-toast.
- Business Membership establishes grouped, bordered panels, labelled native controls and inline status/alert messages. DealerDashboard owns the sidebar, route query tab and active colors.

## Screen references and gaps

| Inspection screen | Existing reference | Initial gap | Alignment |
| --- | --- | --- | --- |
| Public marketplace and booking | Public listing cards and current marketplace primary controls | Filter selects and secondary links can be under 44 px; controls have inconsistent focus treatment | Reuse marketplace control tokens and consistent touch/focus states |
| Customer booking cards | Business Membership status/payment panels | Secondary actions use varying padding; status meanings differ from Admin | Consistent controls, card treatment and semantic status styling |
| Dealer Vehicle Inspections | DealerDashboard sidebar and Business Membership panels | Booking cards are denser; several actions/inputs lack minimum targets and focus styles | Keep sidebar order/icon/tab behavior; align only inspection panels and controls |
| Dealer service setup | Admin InspectionProviderForm | Shared form already reused, but 40 px controls and smaller buttons differ from public booking | Reuse shared inspection input and button tokens |
| Admin marketplace | Admin BusinessMembershipAdmin and AdminLayout | Bespoke photo hero, amber accent selection and hover shade; inconsistent status treatment | Use existing plain Admin page header, primary selection and status semantics |
| Admin provider form | Business Membership labelled form groups | 40 px controls, weak focus, ad-hoc secondary actions | Consistent labelled controls and hierarchy |
| Report form | Business Membership evidence form | Dense square controls, no focus treatment, small draft action | Rounded labelled inputs, grouped sections, shared controls |
| Report preview | Existing profile cards and public report styling | Header brand line differs from PDF; long identifiers risk overflow | Same primary accent, card spacing and wrapping |
| PDF | Existing report preview | Dark top strip differs from preview primary strip | Primary top accent and the same existing logo, headings and disclaimer; preserve content and pagination |
| Public shared report | Profile/public card layout and report preview | Back link is undersized; loading and error states are visually disconnected | Same report family, accessible link and consistent state panels |
| Loading, empty, error states | Loading.jsx and Business Membership messages | Plain text states appear alongside styled cards | Reuse Spinner and consistent state panels without hiding messages or actions |

The current booking flow is an inline form, so no modal semantics are introduced. Native details/summary keeps existing keyboard behavior. Every original control and label is retained. Owner sharing notice, identifier default, shared-photo omission and disclaimer text remain intact.

## Verification

Baseline: `node --test` executed 52 tests, 52 passed, zero failed/skipped. Baseline log: `C:/Users/Lenovo/AppData/Local/Temp/sello-ui-baseline.log`. Final results are recorded below after execution. Database tests are restricted to sello_test on partner-qa at loopback port 27151, with run-prefixed fixture tracking and cleanup. No production backend file, model, API contract, route, payment or eligibility rule changed.

## Changes by file

| File (relative to repository root) | Presentation change |
| --- | --- |
| client/src/components/features/CarInspection/inspectionStyles.js | Shared input, primary/secondary/destructive/link/card/status tokens; existing colors and type scale |
| client/src/components/features/CarInspection/InspectionLoading.jsx | Shared state panel using existing Loading spinner |
| client/src/components/features/CarInspection/InspectionLocationMap.jsx | Shared controls, 44 px zoom targets, primary map radius, focus styling |
| client/src/components/features/CarInspection/InspectionProviderBookings.jsx | Dealer cards, controls, statuses, state panels; absent legacy payout displays Not available rather than PKR NaN |
| client/src/components/features/CarInspection/InspectionReport.jsx | Form/preview/download/share controls; focus and touch targets; primary PDF strip; unchanged report content and disclaimer |
| client/src/pages/admin/InspectionMarketplaceAdmin.jsx | Standard Admin page header, primary selection, consistent statuses, alerts and actions |
| client/src/pages/admin/InspectionProviderForm.jsx | Labelled shared fields/actions and approved AccordionSummary for map coordinates |
| client/src/pages/features/InspectionMarketplace.jsx | Shared filters/actions/loading/statuses and scoped accessible catalogue controls |
| client/src/pages/features/SharedInspectionReport.jsx | Consistent report heading, link and loading/error panels |
| client/src/components/features/profile/BusinessMembershipPanel.jsx | Legacy absent price displays Not available; omitted discount uses zero; no billing changes |
| client/src/pages/auth/Login.jsx and SignUp.jsx | Avoid mounting Google-only hooks when its optional provider is unconfigured; configured Google login remains available |
| server/tests/businessMembership.integration.test.js | Expanded screenshot/browser assertions only; sandbox frontend with password auth, console/error collection, real form report submission and booking |
| server/docs/inspection-ui-audit.md and membership-inspection-pr.md | Audit, scope, evidence and local PR description |

## Reference implementation inventory

Reference sources include `client/tailwind.config.js`, `client/src/index.css`, `components/ui/Loading.jsx`, `components/common/SearchableSelect.jsx`, `components/common/AccordionSummary.jsx`, `components/auction/AuctionStatusBadge.jsx`, `components/features/admin/Pagination.jsx`, `components/features/admin/ConfirmationModal.jsx`, `pages/dashboards/DealerDashboard.jsx`, `components/features/profile/BusinessMembershipPanel.jsx`, `pages/admin/BusinessMembershipAdmin.jsx` and `pages/profile/ProfilePage.jsx` (paths under client/src unless otherwise stated). Existing AdminLayout, navbar/footer, sidebar, tabs, pagination and toast hosts remain in control; no alternate modal/tab/sidebar system was introduced. The dealer's active sidebar entry remains in its original position and uses its existing icon.

## Intentional differences and coverage limits

- An inspection is a grouped appointment/report flow, so it keeps its existing inline sections, map and service summary rather than copying the registration page's narrow single-column layout. References establish tokens and hierarchy, not identical content or page heights.
- Admin keeps its provider list/detail layout and all refund/settlement/withdrawal controls. The decorative header image was replaced with the existing Admin plain header pattern; no feature or action was removed.
- Primary button captions follow the existing marketplace slate-950 on primary-500 pattern for contrast, even though the auth reference uses white captions.
- PDF stays A4 with print pagination and original content order. The web preview stays responsive with cards. Their logo, primary accent, typography family and section labels agree; the PDF disclaimer remains near the end of the findings/documentation content, before photograph pages as before.
- Shared report photographs remain omitted, registration/VIN default remains hidden, owner disclosure remains unchanged, and privacy/revocation API tests are retained.
- Screenshots of dealer loading/empty states use explicitly intercepted presentation responses. Successful registration, report submission, booking, report retrieval and sharing use the real local API and sello_test. These state captures are not evidence of actual server failure.
- Admin more-information/rejection/approval writes are exercised through the real Admin API, with dealer registration, uploads, resubmission and status rendering driven in the browser. Admin marketplace/provider form are captured in-browser; not every financial Admin control is clicked.
- The visual PDF review covers the downloaded one-page text reports from both widths. Multi-page/photo PDF layouts and native sharing sheets are not newly exercised.
- Registration storage substitutes only Cloudinary's external SDK upload boundary. Actual Cloudinary delivery is unverified. Google OAuth is unconfigured in this ephemeral password-auth test origin; it is not tested here.
- Anonymous booking screenshots can show the empty catalogue in this isolated database. The authenticated browser booking uses an existing saved vehicle through the normal UI. No catalogue API behavior is changed.
- Native OS PDF sharing sheets, email/WhatsApp delivery, real Safepay checkout/webhook delivery and production data are outside this local UI evidence. Safepay E/F remain BLOCKED without a real sandbox HTTPS callback host.
- Screenshot checks assert no document-level horizontal overflow at both widths. Changed controls have minimum targets and visible focus styles, with native labels/details retained. This is not a screen-reader or exhaustive WCAG certification.
- No separate client-supplied design file was compared; the existing SELLO pages are the approved reference for this request.


## Executed results

| Check | Baseline | Final | Evidence |
| --- | --- | --- | --- |
| Full backend/API/browser suite, node --test | 52 passed / 0 failed / 0 skipped | 52 passed / 0 failed / 0 skipped; 146.04 seconds | C:/Users/Lenovo/AppData/Local/Temp/sello-ui-baseline.log and sello-ui-final.log |
| Changed frontend files ESLint | Existing membership export warning predates this work | 0 errors; 1 unchanged Fast Refresh warning in BusinessMembershipPanel.jsx | Targeted npx eslint commands; the same warning also reproduced from HEAD before its change |
| Full client ESLint | Previously recorded main baseline: 115 errors / 47 warnings | 115 errors / 47 warnings, no increase; full lint remains failing | C:/Users/Lenovo/AppData/Local/Temp/sello-ui-lint.json |
| npx vite build --mode sandbox | Existing sandbox build supported | PASS, 4,111 modules, 49.90 seconds | C:/Users/Lenovo/AppData/Local/Temp/sello-ui-build.log |
| Browser runtime / network | No zero-error assertion before this work | 0 unexpected console errors, page errors or failed requests | browser-errors.json in evidence directory |
| Deliberate invalid-share responses | Not a success-path assertion | Two expected 404 console entries, one per viewport | browser-errors.json; shared-error comparisons |

The test count stays 52 because the existing browser case gained assertions and captures rather than new node:test cases. Intermediate harness failures (reference-page context, selectors and nested scrolling) were corrected. The optional OAuth setup exposed real auth-page crashes, now fixed. One concurrent build hit WebAssembly memory exhaustion; the final build and browser runs were executed sequentially and passed. Production VITE_API_URL HTTPS enforcement is unchanged.

### Screen and viewport matrix

PASS here means the named screen/state was actually rendered, compared with the named existing reference, and (for web captures) passed the document-level horizontal overflow assertion. It does not mean a pixel-identical clone, exhaustive accessibility certification or external payment verification. Inspection is on the left, reference on the right; PDF comparisons have PDF page 1 on the left and the web preview on the right.

| Screen | Expected reference | Actual | 1366 px | 390 px |
| --- | --- | --- | --- | --- |
| Public marketplace | Listing surfaces and marketplace controls | Existing public hero retained; filters/cards use common tokens | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/desktop-compare-marketplace.png) | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/mobile-compare-marketplace.png) |
| Anonymous booking | Sign-up form controls | Grouped booking sections and disabled sign-in action render | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/desktop-compare-booking.png) | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/mobile-compare-booking.png) |
| Customer booking | Sign-up form controls | Saved Toyota Corolla 2020, service, visit type and time selected | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/desktop-compare-customer-booking.png) | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/mobile-compare-customer-booking.png) |
| Booking confirmation | Business Membership summary cards | Real POST returned 201 and Booking Confirmed was shown | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/desktop-compare-booking-confirmation.png) | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/mobile-compare-booking-confirmation.png) |
| Dealer Vehicle Inspections | Dealer dashboard/sidebar | Existing active sidebar and grouped inspection/wallet panels retained | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/desktop-compare-dealer-inspections.png) | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/mobile-compare-dealer-inspections.png) |
| Dealer loading | Dealer dashboard + shared Loading | Spinner panel shown during deliberately held UI response | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/desktop-compare-dealer-loading.png) | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/mobile-compare-dealer-loading.png) |
| Dealer empty | Dealer dashboard empty cards | Dashed empty card shown for intercepted empty response | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/desktop-compare-dealer-empty.png) | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/mobile-compare-dealer-empty.png) |
| Dealer report form | Business Membership labelled form | Required inspector validation blocked empty submit; completed report PUT returned 200 | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/desktop-compare-dealer-report-form.png) | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/mobile-compare-dealer-report-form.png) |
| Dealer service setup | Business Membership form groups | Shared provider fields, sections and approved chevron render | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/desktop-compare-dealer-setup.png) | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/mobile-compare-dealer-setup.png) |
| Admin inspection marketplace | Admin Business Membership | Plain Admin header, provider cards, selection and actions align | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/desktop-compare-admin-marketplace.png) | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/mobile-compare-admin-marketplace.png) |
| Admin provider form | Admin Business Membership forms | Provider/approval/service/availability groups retain their controls | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/desktop-compare-admin-provider-form.png) | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/mobile-compare-admin-provider-form.png) |
| Customer report | Business Membership/profile cards | Report ready, accurate preview and download action shown | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/desktop-compare-customer-report.png) | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/mobile-compare-customer-report.png) |
| Public shared report | Public policy/profile shell | Anonymous bearer link renders branded report with preserved privacy defaults | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/desktop-compare-shared-report.png) | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/mobile-compare-shared-report.png) |
| Shared loading | Public policy shell + shared Loading | Consistent loading panel rendered before releasing held request | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/desktop-compare-shared-loading.png) | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/mobile-compare-shared-loading.png) |
| Shared unavailable | Public policy shell/cards | Deliberately invalid token returns existing unavailable message | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/desktop-compare-shared-error.png) | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/mobile-compare-shared-error.png) |
| PDF page 1 | Web report preview branding | Both downloaded PDFs rendered; A4 print structure and required disclaimer reviewed | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/desktop-compare-pdf.png) | [PASS](C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t/mobile-compare-pdf.png) |

### Functional execution and boundaries

- The browser registered a dealer, filled business information, uploaded evidence, saw Pending, responded to an Admin more-information request, saw rejection with its reason, resubmitted and saw Approved at both widths. Admin review writes used the actual Admin API. Storage was substituted at Cloudinary's external SDK boundary only. Registration screenshots use desktop/mobile-dealer-apply-pending.png, dealer-more-info.png, dealer-rejected.png and dealer-approved.png in the evidence directory.
- The browser selected a saved 2020 Toyota Corolla, service, onsite visit and appointment, then submitted a free Okara booking (HTTP 201), confirmed the success heading and captured its summary at both widths.
- The dealer report form blocked a missing inspector, accepted the completed findings and documentation, submitted to the real API (HTTP 200), and exposed the report action at both widths. Missing legacy payout amounts display Not available. The seeded membership reference no longer shows PKR NaN.
- Customer Report ready, report preview, real PDF download, owner notice, unchecked identifier option, share-link creation and anonymous shared rendering passed at both widths. The existing API privacy/revocation tests also passed. Downloaded PDFs are desktop-inspection.pdf and mobile-inspection.pdf in the evidence directory. Poppler rendered both one-page PDFs and their full-page images were reviewed; the unchanged disclaimer is visible. Optional text-extraction commands were unavailable, so no automated extracted-text assertion is claimed.
- Case N passed real local free/paid booking, accepted -> in progress -> completed, report retrieval and paid-order fulfillment through signed test webhook delivery. This is local API evidence, not real Safepay delivery or a browser checkout PASS.
- Public pages rendered eight described/priced offers and the legacy description fallback; all four policies, office address and phone checks passed in the browser.

Evidence directory (local temporary files, not committed): `C:/Users/Lenovo/AppData/Local/Temp/sello-playwright-dVJ31t`. Copy these artifacts before OS temporary-file cleanup if long-term retention is needed. Backend evidence test names are in tests/businessMembership.integration.test.js, especially A-D, G, H, I, J, K, L, M, N, O, Q and compatibility.

### Remaining verification

| Item | Status | Required input / reason |
| --- | --- | --- |
| Real Safepay purchase/renewal/failure, E/F | BLOCKED | Real public HTTPS sandbox callback host and registered webhook with sandbox credentials; no production endpoint was called |
| Real document storage delivery | UNVERIFIED | Approved test Cloudinary configuration/account; this run isolates that external boundary |
| Native PDF sharing sheet and email/WhatsApp delivery | UNVERIFIED | Interactive supported device/apps; link creation and anonymous rendering are tested |
| Multi-page/photo PDF visual layouts | UNVERIFIED | Only the downloaded one-page text-report fixtures were rendered in this UI pass |
| Every Admin financial button / every keyboard path | UNVERIFIED | This run exercises the listed routes/forms and API flows, not every possible action/state |
| Production dataset, backup, deployment and live catalogue | UNVERIFIED | No production access or production writes were performed |

UI verdict: ready for review with the documented coverage boundaries. Full production release remains NOT READY while external payment/delivery and existing release gates are open. No data outside sello_test was touched, no backend production code changed, and no push or remote PR modification was performed.
