const chip = (state, label, tone = "neutral") => ({ state, label, tone });

const verificationLabels = {
  not_started: ["Not applied", "neutral"],
  pending: ["Pending review", "warning"],
  more_information_needed: ["More information needed", "warning"],
  approved: ["Approved", "success"],
  rejected: ["Rejected", "danger"],
  suspended: ["Suspended", "danger"],
  revoked: ["Revoked", "danger"],
};

const membershipLabels = {
  none: ["No membership", "neutral"],
  pending_payment: ["Payment pending", "warning"],
  pending_approval: ["Activation hold", "warning"],
  active: ["Active", "success"],
  expired: ["Expired", "danger"],
  suspended: ["Suspended", "danger"],
  cancelled: ["Cancelled", "neutral"],
};

const paymentLabels = {
  none: ["No payment", "neutral"],
  draft: ["Checkout started", "warning"],
  awaiting_payment: ["Awaiting payment", "warning"],
  manual_review: ["Under payment review", "warning"],
  paid: ["Paid", "success"],
  completed: ["Paid", "success"],
  failed: ["Payment failed", "danger"],
  expired: ["Payment expired", "danger"],
  cancelled: ["Payment cancelled", "neutral"],
  refunded: ["Refunded", "neutral"],
  disputed: ["Disputed", "danger"],
};

/** Pure display projection for the Dealer Management list and detail screens. */
export function getDealerManagementSummary({
  kind = "dealer",
  accountStatus = "active",
  verification = "not_started",
  membership = "none",
  payment = "none",
  requiresActivationApproval = false,
  access = {},
} = {}) {
  const verificationState = verification === "pending" && access.requestedDocuments
    ? "more_information_needed" : verification;
  const verificationDefinition = verificationLabels[verificationState] || verificationLabels.not_started;
  const membershipDefinition = membershipLabels[membership] || membershipLabels.none;
  const paymentDefinition = paymentLabels[payment] || paymentLabels.none;
  const accessBlocked = Boolean(access.auctionsBlocked || access.inspectionsBlocked);
  const auctionAccess = access.auctions === true && !access.auctionsBlocked;
  const inspectionAccess = access.inspections === true && !access.inspectionsBlocked;
  const accessState = accountStatus === "suspended" ? "account_suspended" : accountStatus === "inactive" ? "account_inactive" : accessBlocked ? "restricted" :
    kind === "garage" ? (inspectionAccess ? "inspection_only" : "unavailable") :
      auctionAccess && inspectionAccess ? "available" : auctionAccess || inspectionAccess ? "partial" : "unavailable";
  const accessChip = accessState === "account_suspended"
    ? chip(accessState, "Account suspended", "danger")
    : accessState === "account_inactive"
      ? chip(accessState, "Account inactive", "warning")
    : accessState === "restricted"
      ? chip(accessState, "Access restricted", "warning")
      : accessState === "inspection_only"
        ? chip(accessState, "Inspection access", "success")
        : accessState === "partial"
          ? chip(accessState, "Partial access", "warning")
          : accessState === "unavailable"
            ? chip(accessState, "No service access", "neutral")
            : chip(accessState, "Access available", "success");

  let nextStep = "No action needed — membership and available access are active.";
  if (accountStatus !== "active") nextStep = "Reactivate the account before restoring access.";
  else if (verificationState === "pending") nextStep = "Review the submitted business documents.";
  else if (verificationState === "more_information_needed") nextStep = "Review the requested documents when the business resubmits.";
  else if (verificationState === "not_started") nextStep = "Ask the business to submit its verification application.";
  else if (verificationState === "rejected") nextStep = "Ask the business to correct its application and resubmit.";
  else if (["suspended", "revoked"].includes(verificationState)) nextStep = "Resolve the verification hold before restoring services.";
  else if (["draft", "awaiting_payment", "manual_review"].includes(payment)) nextStep = "Review the pending payment in Payments.";
  else if (["failed", "expired", "cancelled", "disputed"].includes(payment)) nextStep = "Resolve the payment issue before granting paid access.";
  else if (payment === "paid" && requiresActivationApproval) nextStep = "Payment received. The membership starts after the documents are approved.";
  else if (["none", "expired"].includes(membership)) nextStep = membership === "expired"
    ? "Ask the business to renew, or grant a free membership."
    : "Ask the business to buy the membership, or grant a free one.";
  else if (["suspended", "cancelled"].includes(membership)) nextStep = "Review the membership state before restoring service.";
  else if (accessBlocked) nextStep = "Review the feature access override in Dealer Management.";
  else if (accessState === "partial") nextStep = "Review service eligibility and access in Dealer Management.";
  else if (!auctionAccess && !inspectionAccess) nextStep = "Review service eligibility and access in Dealer Management.";

  return {
    verification: chip(verificationState, ...verificationDefinition),
    membership: chip(membership, ...membershipDefinition),
    payment: chip(payment, ...(paymentLabels[payment] || paymentLabels.none)),
    access: accessChip,
    nextStep,
  };
}

export const DEALER_MANAGEMENT_SUMMARY_STATES = Object.freeze({
  verification: Object.freeze(Object.keys(verificationLabels)),
  membership: Object.freeze(Object.keys(membershipLabels)),
  payment: Object.freeze(Object.keys(paymentLabels)),
  access: Object.freeze(["account_suspended", "account_inactive", "restricted", "inspection_only", "partial", "unavailable", "available"]),
  nextStepMessages: Object.freeze([
    "Reactivate the account before restoring access.",
    "Review the submitted business documents.",
    "Review the requested documents when the business resubmits.",
    "Ask the business to submit its verification application.",
    "Ask the business to correct its application and resubmit.",
    "Resolve the verification hold before restoring services.",
    "Review the pending payment in Payments.",
    "Resolve the payment issue before granting paid access.",
    "Payment received. The membership starts after the documents are approved.",
    "Ask the business to renew, or grant a free membership.",
    "Ask the business to buy the membership, or grant a free one.",
    "Review the membership state before restoring service.",
    "Review the feature access override in Dealer Management.",
    "Review service eligibility and access in Dealer Management.",
    "No action needed — membership and available access are active.",
  ]),
});
