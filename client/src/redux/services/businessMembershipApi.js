import { api } from "./api";
import { adminApi } from "./adminApi";

const unwrap = (response) => response.data;
export const businessMembershipApi = api.enhanceEndpoints({ addTagTypes: ["BusinessMembership"] }).injectEndpoints({
  endpoints: (builder) => ({
    businessOverview: builder.query({ query: () => "/business-membership/tools/overview", transformResponse: unwrap, providesTags: ["BusinessMembership"] }),
    businessPricing: builder.query({
      query: (listing) => ({ url: "/business-membership/tools/pricing", params: listing ? { listing } : undefined }),
      transformResponse: unwrap, providesTags: ["BusinessMembership"],
    }),
    businessCustomers: builder.query({ query: () => "/business-membership/tools/customers", transformResponse: unwrap, providesTags: ["BusinessMembership"] }),
    saveBusinessCustomer: builder.mutation({ query: (body) => ({ url: "/business-membership/tools/customers", method: "POST", body }), invalidatesTags: ["BusinessMembership"] }),
    businessPlans: builder.query({ query: () => "/business-membership/plans", transformResponse: unwrap, providesTags: ["BusinessMembership"] }),
    myBusinessMembership: builder.query({ query: () => "/business-membership/me", transformResponse: unwrap, providesTags: ["BusinessMembership"] }),
    publicBusinessMembership: builder.query({ query: (id) => `/businesses/${id}`, transformResponse: unwrap, providesTags: ["BusinessMembership"] }),
    publicBusinessBadge: builder.query({ query: (owner) => `/business-membership/public-badge/${owner}`, transformResponse: unwrap, providesTags: ["BusinessMembership"] }),
    applyBusinessMembership: builder.mutation({ query: (body) => ({ url: "/business-membership/application", method: "POST", body }), invalidatesTags: ["BusinessMembership"] }),
    submitInspectionEvidence: builder.mutation({
      query: (body) => ({ url: "/business-membership/inspection-evidence", method: "PUT", body }),
      invalidatesTags: ["BusinessMembership"],
    }),
    myDocumentRenewals: builder.query({ query: () => "/business-membership/documents", transformResponse: unwrap, providesTags: ["BusinessMembership"] }),
    sendDocumentRenewal: builder.mutation({ query: (body) => ({ url: "/business-membership/documents", method: "POST", body }), invalidatesTags: ["BusinessMembership"] }),
    adminExpiringDocuments: builder.query({ query: () => "/admin/business-membership/documents/expiring", transformResponse: unwrap, providesTags: ["BusinessMembership"] }),
    adminDocumentRenewals: builder.query({ query: (id) => `/admin/business-membership/${id}/documents`, transformResponse: unwrap, providesTags: ["BusinessMembership"] }),
    setDocumentExpiry: builder.mutation({ query: ({ id, kind, expiresOn }) => ({ url: `/admin/business-membership/${id}/documents/${kind}`, method: "PATCH", body: { expiresOn } }), invalidatesTags: ["BusinessMembership"] }),
    reviewDocumentRenewal: builder.mutation({ query: ({ id, ...body }) => ({ url: `/admin/business-membership/document-renewals/${id}`, method: "PATCH", body }), invalidatesTags: ["BusinessMembership"] }),
    verifyQualifications: builder.mutation({ query: ({ id, verified }) => ({ url: `/admin/business-membership/${id}/qualifications`, method: "PATCH", body: { verified } }), invalidatesTags: ["BusinessMembership"] }),
    requestInspectionEvidence: builder.mutation({
      query: ({ id, reason }) => ({ url: `/admin/business-membership/${id}/request-inspection-evidence`, method: "POST", body: { reason } }),
      invalidatesTags: ["BusinessMembership"],
    }),
    updateBusinessProfile: builder.mutation({ query: (body) => ({ url: "/business-membership/profile", method: "PATCH", body }), invalidatesTags: ["BusinessMembership"] }),
    uploadGarageMedia: builder.mutation({ query: (body) => ({ url: "/business-membership/garage-media", method: "PUT", body }), invalidatesTags: ["BusinessMembership"] }),
    businessCheckout: builder.mutation({
      query: ({ planId, orderId, key, promoCode }) => ({ url: "/business-membership/checkout", method: "POST", headers: { "Idempotency-Key": key }, body: { planId, orderId, ...(promoCode && { promoCode }) } }),
      transformResponse: unwrap,
    }),
    sendMembershipReceipt: builder.mutation({
      query: ({ key, body }) => ({ url: "/business-membership/receipt", method: "POST", headers: { "Idempotency-Key": key }, body }),
      transformResponse: unwrap, invalidatesTags: ["BusinessMembership"],
    }),
    refreshBusinessPayment: builder.mutation({
      query: id => ({ url: `/business-membership/orders/${id}/refresh`, method: "POST" }),
      transformResponse: unwrap, invalidatesTags: ["BusinessMembership"],
    }),
    businessResale: builder.mutation({
      query: (body) => ({ url: "/business-membership/tools/resale", method: "POST", body }),
      transformResponse: unwrap,
    }),
    adminBusinessPendingCount: builder.query({ query: () => "/admin/business-membership/pending-count", transformResponse: unwrap, providesTags: ["BusinessMembership"] }),
    adminBusinessMemberships: builder.query({ query: (params) => ({ url: "/admin/business-membership", params }), transformResponse: unwrap, providesTags: ["BusinessMembership"] }),
    adminLegacyDealerEligibility: builder.query({ query: () => "/admin/business-membership/legacy-eligibility", transformResponse: unwrap, providesTags: ["BusinessMembership"] }),
    setDealerFeatureBlock: builder.mutation({
      query: ({ owner, ...body }) => ({ url: `/admin/business-membership/dealer-access/${owner}`, method: "PATCH", body }),
      invalidatesTags: ["BusinessMembership"],
    }),
    saveBusinessPaymentSettings: builder.mutation({
      query: (body) => ({ url: "/admin/business-membership/payment-settings", method: "PUT", body }),
      invalidatesTags: ["BusinessMembership"],
    }),
    saveBusinessPlan: builder.mutation({ query: (body) => ({ url: "/admin/business-membership/plans", method: "POST", body }), invalidatesTags: ["BusinessMembership"] }),
    archiveBusinessPlan: builder.mutation({ query: (id) => ({ url: `/admin/business-membership/plans/${id}`, method: "DELETE" }), invalidatesTags: ["BusinessMembership"] }),
    refundBusinessPayment: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/admin/business-membership/orders/${id}/refund`, method: "POST", body }),
      transformResponse: unwrap,
      invalidatesTags: ["BusinessMembership"],
    }),
    checkBusinessRefund: builder.mutation({
      query: (id) => ({ url: `/admin/business-membership/orders/${id}/refund-status`, method: "POST" }),
      transformResponse: unwrap, invalidatesTags: ["BusinessMembership"],
    }),
    reviewBusinessMembership: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/admin/business-membership/${id}`, method: "PATCH", body }),
      invalidatesTags: ["BusinessMembership"],
    }),
    grantFreeMembership: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/admin/business-membership/${id}/free-membership`, method: "POST", body }),
      invalidatesTags: ["BusinessMembership"],
    }),
    setAuctionPartner: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/admin/business-membership/${id}/auction-partner`, method: "PATCH", body }),
      invalidatesTags: ["BusinessMembership"],
    }),
    dealerMigration: builder.query({ query: () => "/admin/business-membership/dealer-migration", transformResponse: unwrap, providesTags: ["BusinessMembership"] }),
    runDealerMigration: builder.mutation({
      query: (body) => ({ url: "/admin/business-membership/dealer-migration", method: "POST", body }),
      transformResponse: unwrap, invalidatesTags: ["BusinessMembership"],
    }),
    dealerDashboard: builder.query({
      query: () => "/business-membership/dashboard", transformResponse: unwrap,
      providesTags: ["BusinessMembership", "Cars", "Auction", "CarChat"],
    }),
    dealerListingsExport: builder.query({ query: () => "/business-membership/dashboard/listings", transformResponse: unwrap }),
  }),
});

// The two existing RTK slices share records, not caches. Invalidate both after
// successful changes so directory, membership, provider and financial views agree.
const refreshManagement = async (_arg, { dispatch, queryFulfilled }) => {
  try { await queryFulfilled; } catch { return; }
  dispatch(adminApi.util.invalidateTags(["Dealers", "Users", "Payments", "Subscriptions", "AuditLogs"]));
  dispatch(api.util.invalidateTags(["User", "Auction", "InspectionProviders", "InspectionBookings"]));
};
businessMembershipApi.enhanceEndpoints({ endpoints: Object.fromEntries([
  "applyBusinessMembership", "submitInspectionEvidence", "requestInspectionEvidence", "updateBusinessProfile",
  "reviewBusinessMembership", "grantFreeMembership", "setAuctionPartner", "runDealerMigration", "setDealerFeatureBlock", "refreshBusinessPayment", "refundBusinessPayment", "checkBusinessRefund",
].map(name => [name, { onQueryStarted: refreshManagement }])) });
