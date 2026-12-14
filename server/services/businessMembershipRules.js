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

export const canReceiveComplimentaryDealerMembership = (
  account,
  authorizedEmail = process.env.FREE_MEMBERSHIP_EMAIL ?? process.env.COMPLIMENTARY_DEALER_EMAIL,
) => {
  const email = authorizedEmail?.trim().toLowerCase();
  return Boolean(email && account?.role === "dealer" && account.status === "active" &&
    account.isEmailVerified === true && account.email?.trim().toLowerCase() === email);
};
