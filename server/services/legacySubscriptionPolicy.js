export const legacyPurchaseRequiresVerifiedPayment = (plan) =>
  Number.isFinite(plan?.price) && plan.price > 0;

export const hasCurrentLegacySubscription = (subscription, now = new Date()) =>
  subscription?.isActive === true && Boolean(subscription.endDate) && new Date(subscription.endDate) > now;
