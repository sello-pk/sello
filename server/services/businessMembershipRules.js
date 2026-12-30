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

export const NO_EXPIRY_DATE = new Date("9999-12-31T00:00:00.000Z");
export const RENEWAL_WINDOW_DAYS = 7;

/** The stored term is running, whatever the documents say. */
export const hasCurrentTerm = (business, now = new Date()) => Boolean(
  business?.membership === "enabled" && business.startsAt && new Date(business.startsAt) <= now &&
  business.expiresAt && new Date(business.expiresAt) > now,
);
/** Free means the running term is exactly the one Admin granted, not a later paid renewal. */
export const isFreeTerm = (business) => Boolean(business?.complimentaryGrant?.expiresAt && business.expiresAt &&
  +new Date(business.complimentaryGrant.expiresAt) === +new Date(business.expiresAt));
export const canRenewMembership = (business, now = new Date()) => !hasCurrentTerm(business, now) ||
  (!business.noExpiry && +new Date(business.expiresAt) - +now <= RENEWAL_WINDOW_DAYS * 86400000);

/** Admin chooses days, months, an end date or No Expiry. No paid plan is involved. */
export const freeMembershipEnd = ({ noExpiry, durationDays, durationMonths, endDate } = {}, now = new Date()) => {
  if ([noExpiry === true, durationDays != null, durationMonths != null, endDate != null].filter(Boolean).length !== 1) return null;
  if (noExpiry === true) return NO_EXPIRY_DATE;
  if (durationDays != null) return Number.isInteger(durationDays) && durationDays >= 1 && durationDays <= 3650
    ? new Date(+now + durationDays * 86400000) : null;
  if (durationMonths != null) {
    if (!Number.isInteger(durationMonths) || durationMonths < 1 || durationMonths > 120) return null;
    const end = new Date(now);
    const day = end.getUTCDate();
    end.setUTCDate(1);
    end.setUTCMonth(end.getUTCMonth() + durationMonths);
    end.setUTCDate(Math.min(day, new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate()));
    return end;
  }
  // The end date is the last full day in Pakistan.
  const end = typeof endDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(endDate) ? new Date(`${endDate}T23:59:59.000+05:00`) : null;
  return end && end > now && +end - +now <= 3660 * 86400000 ? end : null;
};

// Admin decides who pays and who is free, for every kind of provider. The business
// itself must already be approved, so an unverified email does not block a grant.
export const canReceiveComplimentaryMembership = (account) => Boolean(
  ["dealer", "individual"].includes(account?.role) && account.status === "active",
);

/** What customers may read about the business. Qualifications always say who stated or checked them. */
export const providerDetailsView = (record) => ({
  yearsExperience: record?.profile?.yearsExperience ?? undefined, qualifications: record?.profile?.qualifications?.length ? record.profile.qualifications : undefined,
  qualificationsVerified: Boolean(record?.qualificationsVerified?.at), inspectionEquipment: record?.profile?.inspectionEquipment?.length ? record.profile.inspectionEquipment : undefined,
  inspectionStaff: record?.profile?.inspectionStaff ?? undefined, inspectionBays: record?.profile?.inspectionBays ?? undefined,
});
