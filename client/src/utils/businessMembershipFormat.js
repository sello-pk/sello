export const businessPrice = (paisas) => Number.isFinite(paisas)
  ? `PKR ${(paisas / 100).toLocaleString("en-PK")}` : "Not available";

export const businessInput = "mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200 disabled:opacity-50";

export const businessButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary-500 px-4 py-2.5 text-sm font-semibold text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 disabled:opacity-50";

/** One plain sentence per feature. The server decides access; this only explains it. */
export const featureStatus = (feature, data) => {
  const { business, eligibility } = data || {};
  if (eligibility?.[feature]) return { open: true, reason: "" };
  const reason = eligibility?.blocked?.[feature] ? "SELLO has paused this feature for your account. Contact support."
    : !business ? "Start with your Business Membership application."
      : ["suspended", "cancelled"].includes(business.membership) ? `Your membership is ${business.membership}. Contact support.`
        : ["suspended", "revoked"].includes(business.verification) ? `Your business documents are ${business.verification}. Contact support.`
          : business.verification !== "approved" ? (business.inspectionApplication && !business.inspectionApplication.requestedDocuments && business.verification === "pending"
            ? "Waiting for SELLO to approve your documents." : "Send your business documents for approval.")
            : !business.badge ? "Needs an active Business Membership."
              : feature === "auctions" && business.kind === "garage" ? "Needs separate SELLO approval as an auction partner. Contact support to ask for it."
                : "Contact support about access.";
  return { open: false, reason };
};
