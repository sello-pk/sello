export const legacyPurchaseRequiresVerifiedPayment = (plan) =>
  Number.isFinite(plan?.price) && plan.price > 0;

// Business Membership in PKR is the product on sale. The old USD packages stay
// readable for existing subscribers; new sales need an explicit server opt-in.
export const legacyUsdSalesEnabled = (env = process.env) => env.LEGACY_USD_SUBSCRIPTION_SALES_ENABLED === "true";

export const hasCurrentLegacySubscription = (subscription, now = new Date()) =>
  subscription?.isActive === true && Boolean(subscription.endDate) && new Date(subscription.endDate) > now;
