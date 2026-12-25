import test from "node:test";
import assert from "node:assert/strict";
import {
  recurringSubscriptionsEnabled,
  canStartRecurringCheckout,
  missingStripeSubscriptionReference,
  cancelStripeSubscriptionAtPeriodEnd,
  applyStripeSubscriptionState,
  applyStripeInvoiceEvent,
  stripeSubscriptionMissingIdReport,
} from "../services/recurringSubscriptionPolicy.js";

test("recurring checkout is disabled by default and explicitly rejects renewals while disabled", () => {
  assert.equal(recurringSubscriptionsEnabled({}), false);
  assert.equal(recurringSubscriptionsEnabled({ ENABLE_RECURRING_SUBSCRIPTIONS: "false" }), false);
  assert.equal(recurringSubscriptionsEnabled({ ENABLE_RECURRING_SUBSCRIPTIONS: "true" }), true);
  assert.equal(canStartRecurringCheckout({ enabled: false, autoRenew: true }), false);
  assert.equal(canStartRecurringCheckout({ enabled: false, autoRenew: false }), true);
  assert.equal(canStartRecurringCheckout({ enabled: true, autoRenew: true }), true);
});

test("cancellation calls only mocked Stripe and schedules cancellation at period end", async () => {
  const calls = [];
  const mockStripe = { subscriptions: { update: async (...args) => calls.push(args) } };
  await cancelStripeSubscriptionAtPeriodEnd(mockStripe, "sub_test_123");
  assert.deepEqual(calls, [["sub_test_123", { cancel_at_period_end: true }]]);
  await assert.rejects(cancelStripeSubscriptionAtPeriodEnd(mockStripe, null), { code: "STRIPE_SUBSCRIPTION_ID_MISSING" });
});

test("older recurring subscription report is read-only and omits Stripe IDs", () => {
  assert.equal(missingStripeSubscriptionReference({ autoRenew: true }), true);
  assert.equal(missingStripeSubscriptionReference({ autoRenew: false }), false);
  const rows = stripeSubscriptionMissingIdReport([
    { _id: "1", name: "Old", email: "old@example.test", subscription: { autoRenew: true, plan: "basic", stripeSubscriptionId: null } },
    { _id: "2", name: "Stored", email: "stored@example.test", subscription: { autoRenew: true, stripeSubscriptionId: "sub_secret_value" } },
  ]);
  assert.deepEqual(rows, [{ id: "1", name: "Old", email: "old@example.test", plan: "basic", endDate: undefined }]);
});

test("subscription events keep Stripe cancellation state synchronized and are idempotent", () => {
  const user = { subscription: { isActive: true, autoRenew: true }, paymentHistory: [], totalSpent: 0 };
  applyStripeSubscriptionState(user, { status: "active", cancel_at_period_end: true, current_period_end: 2000000000 }, "customer.subscription.updated");
  assert.equal(user.subscription.autoRenew, false);
  assert.equal(user.subscription.endDate.toISOString(), "2033-05-18T03:33:20.000Z");
  applyStripeSubscriptionState(user, { status: "canceled", current_period_end: 2000000000 }, "customer.subscription.deleted");
  applyStripeSubscriptionState(user, { status: "canceled", current_period_end: 2000000000 }, "customer.subscription.deleted");
  assert.equal(user.subscription.isActive, false);
  assert.equal(user.subscription.autoRenew, false);
});

test("invoice failure, success and duplicate delivery update one ledger entry", () => {
  const user = { subscription: { isActive: true, autoRenew: true }, paymentHistory: [], totalSpent: 0 };
  const invoice = { id: "in_test_1", amount_due: 2500, amount_paid: 2500, currency: "usd", lines: { data: [{ period: { end: 2000000000 } }] } };
  assert.equal(applyStripeInvoiceEvent(user, invoice, "failed"), true);
  assert.equal(applyStripeInvoiceEvent(user, invoice, "failed"), true);
  assert.equal(user.paymentHistory.length, 1);
  assert.equal(user.paymentHistory[0].status, "failed");
  assert.equal(applyStripeInvoiceEvent(user, invoice, "paid"), true);
  assert.equal(applyStripeInvoiceEvent(user, invoice, "paid"), true);
  assert.equal(user.paymentHistory.length, 1);
  assert.equal(user.paymentHistory[0].status, "completed");
  assert.equal(user.totalSpent, 25);
});
