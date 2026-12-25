export const BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS = Object.freeze({
  read: "viewDealers",
  decide: "approveDealers",
  managePayments: "managePayments",
});

export const BUSINESS_MEMBERSHIP_ADMIN_ROUTES = Object.freeze({
  read: Object.freeze([
    "GET /admin/business-membership/pending-count",
    "GET /admin/business-membership",
    "GET /admin/business-membership/legacy-eligibility",
    "GET /admin/business-membership/:id/inspection-evidence/:kind",
  ]),
  decide: Object.freeze([
    "POST /admin/business-membership/:id/request-inspection-evidence",
    "PATCH /admin/business-membership/dealer-access/:owner",
    "PATCH /admin/business-membership/:id/auction-partner",
    "PATCH /admin/business-membership/:id (verification, membership, disabledTools)",
  ]),
  managePayments: Object.freeze([
    "PUT /admin/business-membership/payment-settings",
    "POST /admin/business-membership/plans",
    "DELETE /admin/business-membership/plans/:id",
    "GET /admin/business-membership",
    "POST /admin/business-membership/orders/:id/refund",
    "POST /admin/business-membership/orders/:id/refund-status",
    "POST /admin/business-membership/:id/free-membership",
    "POST /admin/business-membership/dealer-migration",
    "PATCH /admin/business-membership/:id (approveActivation)",
  ]),
});

export const hasBusinessMembershipAdminPermission = (permissions, capability) =>
  Boolean(permissions?.[BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS[capability]]);

export const businessMembershipActionCapability = (body = {}) =>
  body.approveActivation != null || body.membership != null ? "managePayments" : "decide";
