export const recurringSubscriptionsEnabled = (env = process.env) =>
  String(env.ENABLE_RECURRING_SUBSCRIPTIONS || "").trim().toLowerCase() === "true";

export const canStartRecurringCheckout = ({ enabled, autoRenew }) =>
  enabled === true || autoRenew !== true;

export const missingStripeSubscriptionReference = (subscription = {}) =>
  subscription.autoRenew === true && !subscription.stripeSubscriptionId;

export async function cancelStripeSubscriptionAtPeriodEnd(stripe, subscriptionId) {
  if (!subscriptionId) {
    const error = new Error("This older recurring subscription has no stored Stripe ID. The owner must cancel it in Stripe.");
    error.code = "STRIPE_SUBSCRIPTION_ID_MISSING";
    throw error;
  }
  if (!stripe?.subscriptions?.update) {
    const error = new Error("Subscription billing is unavailable. Please contact support.");
    error.code = "STRIPE_UNAVAILABLE";
    throw error;
  }
  return stripe.subscriptions.update(subscriptionId, { cancel_at_period_end: true });
}

/** Admin cancellation persists local state only after Stripe accepts the request. */
export async function cancelAdminSubscriptionRenewal({ user, stripe, persist, audit, deactivate = true }) {
  const subscription = user?.subscription || {};
  if (!subscription.isActive && !subscription.autoRenew) {
    return { changed: false, manualCancellationRequired: false, user };
  }

  if (subscription.autoRenew) {
    if (!subscription.stripeSubscriptionId) {
      const details = { operation: "admin_subscription_cancel_manual_required", userId: String(user._id) };
      await audit?.(details);
      const error = new Error("This older recurring subscription has no stored Stripe ID. The owner must cancel it in Stripe before Admin can stop renewal.");
      error.code = "STRIPE_SUBSCRIPTION_ID_MISSING";
      error.manualCancellationRequired = true;
      throw error;
    }
    try {
      await cancelStripeSubscriptionAtPeriodEnd(stripe, subscription.stripeSubscriptionId);
    } catch (error) {
      await audit?.({ operation: "admin_subscription_cancel_failed", userId: String(user._id), errorCode: error.code || "STRIPE_ERROR" });
      throw error;
    }
  }

  const before = { isActive: Boolean(subscription.isActive), autoRenew: Boolean(subscription.autoRenew) };
  subscription.autoRenew = false;
  if (deactivate) subscription.isActive = false;
  const savedUser = await persist(user);
  await audit?.({
    operation: "admin_subscription_cancelled",
    userId: String(user._id),
    stripeCancellationScheduled: before.autoRenew,
    deactivate,
    before,
    after: { isActive: Boolean(subscription.isActive), autoRenew: false },
  });
  return { changed: true, manualCancellationRequired: false, user: savedUser || user };
}

export function applyStripeSubscriptionState(user, subscription, eventType) {
  if (eventType === "customer.subscription.deleted" || subscription.status === "canceled") {
    user.subscription.isActive = false;
    user.subscription.autoRenew = false;
  } else {
    user.subscription.autoRenew = !subscription.cancel_at_period_end;
    if (["active", "trialing"].includes(subscription.status)) user.subscription.isActive = true;
  }
  if (subscription.current_period_end) {
    user.subscription.endDate = new Date(subscription.current_period_end * 1000);
  }
  return user;
}

export function applyStripeInvoiceEvent(user, invoice, outcome) {
  if (!invoice?.id) return false;
  const transaction = user.paymentHistory.find((payment) => payment.transactionId === invoice.id);
  if (outcome !== "paid" && transaction?.status === "completed") return false;
  const amount = (outcome === "paid" ? invoice.amount_paid : invoice.amount_due || invoice.amount_remaining || 0) / 100;
  const currency = String(invoice.currency || "usd").toUpperCase();
  const wasCompleted = transaction?.status === "completed";
  if (transaction) {
    transaction.amount = amount;
    transaction.currency = currency;
    transaction.status = outcome === "paid" ? "completed" : "failed";
  } else {
    user.paymentHistory.push({ amount, currency, paymentMethod: "stripe", transactionId: invoice.id,
      purpose: "subscription", status: outcome === "paid" ? "completed" : "failed", createdAt: new Date() });
  }
  if (outcome === "paid") {
    const periodEnd = invoice.lines?.data?.map((line) => line.period?.end).find(Boolean);
    if (periodEnd) user.subscription.endDate = new Date(periodEnd * 1000);
    user.subscription.isActive = true;
    if (!wasCompleted) user.totalSpent = (user.totalSpent || 0) + amount;
  }
  return true;
}

export function stripeSubscriptionMissingIdReport(users = []) {
  return users
    .filter((user) => missingStripeSubscriptionReference(user.subscription))
    .map((user) => ({
      id: user._id,
      name: user.name,
      email: user.email,
      plan: user.subscription.plan,
      endDate: user.subscription.endDate,
    }));
}
