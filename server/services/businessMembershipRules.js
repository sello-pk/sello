export const businessVerificationTransitions = {
  pending: ["approved", "rejected"],
  approved: ["suspended", "revoked"],
  rejected: ["pending"],
  suspended: ["approved", "revoked"],
  revoked: ["pending"],
};

export const hasActiveBusinessMembership = (business, now = new Date()) => Boolean(
  business && business.verification === "approved" && business.membership === "enabled" &&
  business.startsAt && new Date(business.startsAt) <= now &&
  business.expiresAt && new Date(business.expiresAt) > now,
);
