# Subscription flow audit

This is a source-code audit only. Database, Safepay, browser, and production checks were not run in this session.

## Auction Membership

1. The client page `client/src/pages/features/auctions/AuctionMembership.jsx` loads `/auction-membership`, starts checkout through `POST /auction-membership/checkout`, and exposes Admin plan/member calls under `/admin/auction-membership/*`.
2. `server/routes/auctionMembershipRoutes.js` checks the platform payment switch on checkout, requires an approved eligible dealer, creates an idempotent `PaymentOrder`, and uses the hosted Safepay membership checkout. Admin routes use `managePayments`.
3. `server/services/auctionMembership.js` checks dealer verification, active account and approved bidder capability. Fulfillment runs only for a paid order and an eligible approved member; it extends an existing active term or starts a new one.
4. Auction Membership is reachable in Settings → Plans & Memberships through `AuctionMembershipAdmin`; unified Payments displays auction payment records. The `/admin/auction-membership` old page redirects to that Settings tab.

## Legacy listing subscriptions

1. Dealer Dashboard and Profile surfaces render `client/src/components/subscriptions/SubscriptionManagement.jsx`. The client calls `/subscriptions/plans`, `/subscriptions/my-subscription`, `/subscriptions/checkout`, `/subscriptions/cancel`, `/subscriptions/payment-history`, and `/subscriptions/verify-payment/:sessionId`. `purchaseSubscription` still exists in the client API but is not used by the current component.
2. `server/routes/billingDomainRoutes.js` exposes those legacy aliases. Paid direct purchase is rejected with `409 PAYMENT_VERIFICATION_REQUIRED`; checkout uses the payment master switch and payment verification. The user cancellation route schedules Stripe cancellation when an ID is available; old records without an ID receive the manual Stripe instruction.
3. Admin uses `/admin/subscriptions` / `SubscriptionManagementAdmin`, backed by `/billing/admin/subscriptions` and `/billing/admin/subscriptions/:userId` with `managePayments`. The unified Payments screen links to the same Admin page for legacy listing records.

## Automated coverage gaps

- Auction tests cover pure eligibility, term dates, and the gate policy. They do not exercise route permissions, hosted checkout, Safepay webhook fulfillment/refunds, or the Settings Admin UI.
- Legacy tests cover pure paid-purchase gating and active term state. Database route tests for checkout/payment history/cancellation and Admin behavior were not run in this session.
- Stripe state policy tests mock the SDK; real Stripe behavior and webhook delivery remain unverified.

## Four audited defects and their fixes

1. **Future auction term shown as active in client UI — fixed.** `client/src/utils/auctionMembershipState.js` now shares the start, expiry, approval and eligibility decision with the UI; future terms display their start date. Pure client-state tests cover future and current terms.
2. **Settings-only Admin role gets 403 in Auction Membership tab — fixed.** `managePayments` is the shared permission constant used by `client/src/constants/rbacPolicy.js` and the Admin API guards. Settings hides the tab from other roles and renders a read-only message for a direct link. Role/permission matrix tests cover the server policy and UI projection.
3. **Refund can suspend another valid Auction Membership term — fixed.** `server/services/auctionMembershipPolicy.js` rebuilds the term from paid, fulfilled orders that are not refunded or disputed. It keeps access approved when a remaining term covers the current time and sets the end to the latest remaining paid term. Pure tests cover single, overlapping, sequential, disputed and repeated adjustment cases.
4. **Admin cancellation does not cancel Stripe renewal — fixed.** `cancelAdminSubscriptionRenewal` uses the same Stripe cancel-at-period-end helper as owner cancellation. Missing Stripe IDs return a manual-cancellation instruction and are audited; Stripe errors leave local subscription state unchanged. Mocked-SDK tests cover success, no ID, failure and repeated calls.

Database-backed routes, actual Stripe/Safepay effects and browser behavior remain unverified in this session.
