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

## Proven defects left for a separately approved fix

1. **Future auction term shown as active in client UI.** `client/src/pages/features/auctions/AuctionMembership.jsx:33` checks eligibility, approval and `expiresAt`, but omits `startsAt <= now`. Server eligibility in `server/services/auctionMembership.js:10` checks both bounds. A future-start term can therefore appear active in the UI before the server gate allows it.
2. **Settings-only Admin role gets 403 in Auction Membership tab.** `client/src/pages/admin/Settings.jsx` renders `AuctionMembershipAdmin` inside Settings, but `server/routes/auctionMembershipRoutes.js:74`, `:80`, and `:91` guard its read/plan/member actions with `managePayments`. A role allowed to manage Settings without `managePayments` can open the tab but cannot use those APIs.
3. **Refund can suspend another valid Auction Membership term.** `server/services/auctionMembership.js:42-43` suspends the owner’s membership when one active fulfillment is refunded/disputed. It does not check whether another non-refunded paid term still covers the current period.
4. **Admin cancellation does not cancel Stripe renewal.** `server/controllers/billingDomainController.js:501-515` sets local `autoRenew` false and/or replaces local subscription state, but does not call Stripe. The Admin action is wired from `client/src/redux/services/adminApi.js:1049`. A recurring Stripe subscription can continue billing after an Admin local suspension.

These findings are documented for follow-up and were not changed as part of this patch beyond the explicitly requested recurring cancellation behavior for the owner-facing endpoint.
