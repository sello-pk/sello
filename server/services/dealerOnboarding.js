// A display projection only. Feature permissions always come from the shared
// eligibility result; no role, verification, badge or membership is granted here.
export function getDealerOnboarding({ business, eligibility, provider, orders = [], now = new Date() }) {
  const verification = business?.inspectionApplication?.requestedDocuments && business.verification === "pending"
    ? "more_information_needed" : business?.verification || "not_started";
  const paidPending = orders.some(order => order.status === "paid" && order.fulfillment?.status !== "active");
  // Display the paid term independently of verification. The shared eligibility
  // result below still locks features immediately if verification is revoked.
  const free = Boolean(business?.complimentaryGrant?.expiresAt && business.expiresAt && +new Date(business.complimentaryGrant.expiresAt) === +new Date(business.expiresAt));
  const currentTerm = business?.startsAt && business?.expiresAt && new Date(business.startsAt) <= now && new Date(business.expiresAt) > now;
  let membership = "none";
  if (business?.membership === "suspended") membership = "suspended";
  else if (business?.membership === "cancelled") membership = "cancelled";
  else if (currentTerm && !business.requiresActivationApproval) membership = "active";
  else if (paidPending || (currentTerm && business.requiresActivationApproval)) membership = "pending_approval";
  else if (business?.expiresAt && new Date(business.expiresAt) <= now) membership = "expired";
  else if (orders.some(order => ["draft", "awaiting_payment", "manual_review"].includes(order.status))) membership = "pending_payment";
  const setup = !provider ? "not_started" : provider.setupComplete === false ? "setup_needed" :
    provider.services?.some(service => service.active) && provider.hours?.length ? "complete" : "setup_needed";
  const stop = ["suspended", "cancelled"].includes(membership) || ["suspended", "revoked"].includes(verification) ||
    eligibility?.blocked?.auctions || eligibility?.blocked?.inspections;
  const next = stop ? { label: "Contact support", url: "/contact" } :
    !business ? { label: "Buy membership", url: "/dealer/dashboard?tab=membership" } :
    ["not_started", "rejected", "more_information_needed"].includes(verification)
      ? { label: "Complete verification", url: "/dealer/dashboard?tab=membership" } :
    ["none", "expired", "pending_payment"].includes(membership)
      ? { label: membership === "expired" ? "Renew membership" : "Buy membership", url: "/dealer/dashboard?tab=membership" } :
    eligibility?.inspections && setup !== "complete"
      ? { label: "Complete inspection setup", url: "/dealer/dashboard?tab=inspections" } :
      { label: "Review membership", url: "/dealer/dashboard?tab=membership" };
  return { verification, membership, inspectionSetup: setup, next,
    membershipLabel: membership !== "pending_approval" ? undefined : verification !== "approved"
      ? "Pending business verification" : business.requiresActivationApproval ? "Existing activation hold" : "Activation in progress",
    freeMembership: membership === "active" && free, noExpiry: membership === "active" && Boolean(business.noExpiry),
    paymentMessage: !paidPending ? undefined : business?.membership !== "enabled"
      ? "Payment received. Contact support about your membership status."
      : business?.verification !== "approved" ? "Payment received. Admin approval is pending."
        : business.requiresActivationApproval ? "Payment received. Your membership is being activated."
          : "Payment received. Membership activation is in progress.",
    features: Object.fromEntries(["auctions", "inspections"].map(key => [key, {
      state: eligibility?.[key] ? "active" : !stop && ["pending", "more_information_needed"].includes(verification) ? "pending" : "locked",
      source: eligibility?.[key] && !eligibility.automatic && eligibility.legacy?.[key] ? "legacy" : undefined,
      reasons: eligibility?.[key] ? [] : eligibility?.reasons || ["Business Membership and approved business verification are required."],
    }])) };
}
