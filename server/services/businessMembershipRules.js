export const businessVerificationTransitions = {
  pending: ["approved", "rejected"],
  approved: ["suspended", "revoked"],
  rejected: ["pending"],
  suspended: ["approved", "revoked"],
  revoked: ["pending"],
};

export const hasActiveBusinessMembership = (business, now = new Date()) => Boolean(
  business && business.verification === "approved" && business.membership === "enabled" && !business.requiresActivationApproval &&
  business.startsAt && new Date(business.startsAt) <= now &&
  business.expiresAt && new Date(business.expiresAt) > now,
);

// Admin decides who pays and who is free, for every kind of provider. The business
// itself must already be approved, so an unverified email does not block a grant.
export const canReceiveComplimentaryMembership = (account) => Boolean(
  ["dealer", "individual"].includes(account?.role) && account.status === "active",
);
