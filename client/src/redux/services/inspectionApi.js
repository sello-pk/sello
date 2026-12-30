import { api } from "./api";
import { adminApi } from "./adminApi";

export const inspectionApi = api.enhanceEndpoints({ addTagTypes: ["InspectionBookings", "InspectionProviders", "InspectionWallet"] }).injectEndpoints({
  endpoints: (builder) => ({
    inspectionOwnerSearch: builder.query({
      query: params => ({ url: "/admin/inspection-marketplace/owners", params }),
      transformResponse: response => response.data,
    }),
    inspectionProviderGaps: builder.query({
      query: params => ({ url: "/admin/inspection-marketplace/provider-gaps", params }),
      transformResponse: response => response.data, providesTags: ["InspectionProviders"],
    }),
    backfillInspectionProviders: builder.mutation({
      query: body => ({ url: "/admin/inspection-marketplace/provider-backfill", method: "POST", body }),
      transformResponse: response => response.data, invalidatesTags: ["InspectionProviders"],
    }),
    inspectionProviders: builder.query({
      query: (params) => ({ url: "/inspection-marketplace/providers", params }),
      transformResponse: (response) => response.data,
      providesTags: ["InspectionProviders"],
    }),
    inspectionSlots: builder.query({
      query: ({ provider, service }) => ({ url: `/inspection-marketplace/providers/${provider}/slots`, params: { service } }),
      transformResponse: (response) => response.data,
      providesTags: ["InspectionBookings"],
    }),
    bookInspectionVisit: builder.mutation({
      query: ({ key, ...body }) => ({ url: "/inspection-marketplace/bookings", method: "POST", headers: { "Idempotency-Key": key }, body }),
      transformResponse: (response) => response.data,
      invalidatesTags: ["InspectionBookings"],
    }),
    startInspectionCheckout: builder.mutation({
      query: (id) => ({ url: `/inspection-marketplace/bookings/${id}/checkout`, method: "POST" }),
      transformResponse: (response) => response.data,
      invalidatesTags: ["InspectionBookings"],
    }),
    setProviderCategories: builder.mutation({
      query: ({ id, approved }) => ({ url: `/admin/inspection-marketplace/providers/${id}/categories`, method: "PATCH", body: { approved } }),
      invalidatesTags: ["InspectionProviders"],
    }),
    sendInspectionReceipt: builder.mutation({
      query: ({ id, body }) => ({ url: `/inspection-marketplace/bookings/${id}/receipt`, method: "POST", body }),
      invalidatesTags: ["InspectionBookings"],
    }),
    myInspectionVisits: builder.query({
      query: () => "/inspection-marketplace/my-bookings",
      transformResponse: (response) => response.data,
      providesTags: ["InspectionBookings"],
    }),
    cancelInspectionVisit: builder.mutation({
      query: (id) => ({ url: `/inspection-marketplace/bookings/${id}/cancel`, method: "PATCH" }),
      invalidatesTags: ["InspectionBookings"],
    }),
    reportInspectionNotDelivered: builder.mutation({
      query: (id) => ({ url: `/inspection-marketplace/bookings/${id}/not-delivered`, method: "PATCH" }),
      invalidatesTags: ["InspectionBookings"],
    }),
    resolveInspectionCancellation: builder.mutation({
      query: ({ id, choice }) => ({ url: `/inspection-marketplace/bookings/${id}/resolution`, method: "POST", body: { choice } }),
      transformResponse: (response) => response.data,
      invalidatesTags: ["InspectionBookings"],
    }),
    sendInspectionComplaint: builder.mutation({
      query: ({ id, message }) => ({ url: `/inspection-marketplace/bookings/${id}/complaint`, method: "POST", body: { message } }),
      invalidatesTags: ["InspectionBookings"],
    }),
    cancelInspectionAsProvider: builder.mutation({
      query: ({ id, reason }) => ({ url: `/inspection-marketplace/provider/bookings/${id}/cancel`, method: "PATCH", body: { reason } }),
      invalidatesTags: ["InspectionBookings", "InspectionWallet"],
    }),
    inspectionSettings: builder.query({
      query: () => "/admin/inspection-marketplace/settings",
      transformResponse: (response) => response.data,
    }),
    saveInspectionSettings: builder.mutation({
      query: (body) => ({ url: "/admin/inspection-marketplace/settings", method: "PUT", body }),
      invalidatesTags: ["InspectionProviders"],
    }),
    manageInspectionBooking: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/admin/inspection-marketplace/bookings/${id}`, method: "PATCH", body }),
      invalidatesTags: ["InspectionProviders", "InspectionBookings"],
    }),
    rescheduleInspectionVisit: builder.mutation({
      query: ({ id, start }) => ({ url: `/inspection-marketplace/bookings/${id}/reschedule`, method: "PATCH", body: { start } }),
      invalidatesTags: ["InspectionBookings"],
    }),
    inspectionProviderBookings: builder.query({
      query: () => "/inspection-marketplace/provider/bookings",
      transformResponse: (response) => response.data,
      providesTags: ["InspectionBookings"],
    }),
    dealerInspectionSettings: builder.query({
      query: () => "/inspection-marketplace/provider/settings",
      transformResponse: (response) => response.data,
      providesTags: ["InspectionProviders"],
    }),
    saveDealerInspectionSettings: builder.mutation({
      query: (body) => ({ url: "/inspection-marketplace/provider/settings", method: "PUT", body }),
      transformResponse: (response) => response.data,
      invalidatesTags: ["InspectionProviders", "InspectionBookings"],
    }),
    inspectionWallet: builder.query({
      query: () => "/inspection-marketplace/provider/wallet",
      transformResponse: (response) => response.data,
      providesTags: ["InspectionWallet"],
    }),
    requestInspectionWithdrawal: builder.mutation({
      query: ({ key, ...body }) => ({ url: "/inspection-marketplace/provider/withdrawals", method: "POST", headers: { "Idempotency-Key": key }, body }),
      invalidatesTags: ["InspectionWallet"],
    }),
    adminInspectionWithdrawals: builder.query({
      query: (params) => ({ url: "/admin/inspection-marketplace/withdrawals", params }),
      transformResponse: (response) => response.data,
      providesTags: ["InspectionWallet"],
    }),
    reviewInspectionWithdrawal: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/admin/inspection-marketplace/withdrawals/${id}`, method: "PATCH", body }),
      invalidatesTags: ["InspectionWallet"],
    }),
    updateInspectionProgress: builder.mutation({
      query: ({ id, status }) => ({ url: `/inspection-marketplace/provider/bookings/${id}/progress`, method: "PATCH", body: { status } }),
      invalidatesTags: ["InspectionBookings"],
    }),
    proposeInspectionReschedule: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/inspection-marketplace/provider/bookings/${id}/propose-reschedule`, method: "PATCH", body }),
      invalidatesTags: ["InspectionBookings"],
    }),
    decideInspectionBooking: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/inspection-marketplace/provider/bookings/${id}/decision`, method: "PATCH", body }),
      invalidatesTags: ["InspectionBookings"],
    }),
    directInspectionAccess: builder.query({
      query: () => "/inspection-marketplace/direct/access",
      transformResponse: (response) => response.data,
      providesTags: ["InspectionProviders"],
    }),
    saveDirectInspection: builder.mutation({
      query: ({ id, key, ...body }) => id ? { url: `/inspection-marketplace/direct/${id}`, method: "PUT", body } : { url: "/inspection-marketplace/direct", method: "POST", headers: { "Idempotency-Key": key }, body },
      transformResponse: (response) => response.data,
      invalidatesTags: ["InspectionBookings"],
    }),
    stopDirectInspection: builder.mutation({
      query: (id) => ({ url: `/inspection-marketplace/direct/${id}`, method: "DELETE" }),
      invalidatesTags: ["InspectionBookings"],
    }),
    addInspectionPhotos: builder.mutation({
      query: ({ id, body }) => ({ url: `/inspection-marketplace/provider/bookings/${id}/report-photos`, method: "POST", body }),
      transformResponse: (response) => response.data,
    }),
    removeInspectionPhoto: builder.mutation({
      query: ({ id, photo }) => ({ url: `/inspection-marketplace/provider/bookings/${id}/report-photos/${photo}`, method: "DELETE" }),
      transformResponse: (response) => response.data,
    }),
    completeInspectionReport: builder.mutation({
      query: ({ id, body }) => ({ url: `/inspection-marketplace/provider/bookings/${id}/report`, method: "PUT", body }),
      invalidatesTags: ["InspectionBookings", "InspectionProviders", "InspectionWallet"],
    }),
    inspectionReportDraft: builder.query({
      query: (id) => `/inspection-marketplace/provider/bookings/${id}/report-draft`,
      transformResponse: (response) => response.data,
      keepUnusedDataFor: 0,
    }),
    saveInspectionReportDraft: builder.mutation({
      query: ({ id, draft }) => ({ url: `/inspection-marketplace/provider/bookings/${id}/report-draft`, method: "PUT", body: draft }),
    }),
    createInspectionPdfLink: builder.mutation({
      query: (id) => ({ url: `/inspection-marketplace/bookings/${id}/report-pdf`, method: "POST" }),
      transformResponse: (response) => response.data,
    }),
    inspectionReport: builder.query({
      query: ({ id, admin }) => admin ? `/admin/inspection-marketplace/bookings/${id}/report` : `/inspection-marketplace/bookings/${id}/report`,
      transformResponse: (response) => response.data,
      keepUnusedDataFor: 0,
    }),
    createInspectionShareLink: builder.mutation({
      query: (input) => ({ url: `/inspection-marketplace/bookings/${typeof input === "string" ? input : input.id}/share`, method: "POST",
        body: { includeIdentifiers: typeof input === "object" && input.includeIdentifiers === true,
          includePhotos: typeof input === "object" && input.includePhotos === true } }),
      transformResponse: (response) => response.data,
    }),
    revokeInspectionShareLink: builder.mutation({
      query: (id) => ({ url: `/inspection-marketplace/bookings/${id}/share`, method: "DELETE" }),
    }),
    sharedInspectionReport: builder.query({
      query: (token) => `/inspection-marketplace/inspection-share/${encodeURIComponent(token)}`,
      transformResponse: (response) => response.data,
      keepUnusedDataFor: 0,
    }),
    inspectionAdminRecords: builder.query({
      query: (params) => ({ url: "/admin/inspection-marketplace", params }),
      transformResponse: (response) => response.data,
      providesTags: ["InspectionProviders"],
    }),
    refreshInspectionRefund: builder.mutation({
      query: (id) => ({ url: `/admin/inspection-marketplace/bookings/${id}/refund-status`, method: "POST" }),
      invalidatesTags: ["InspectionProviders", "InspectionBookings"],
    }),
    requestInspectionRefund: builder.mutation({
      query: (id) => ({ url: `/admin/inspection-marketplace/bookings/${id}/refund`, method: "POST" }),
      invalidatesTags: ["InspectionProviders", "InspectionBookings"],
    }),
    reviewManualInspectionRefund: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/admin/inspection-marketplace/bookings/${id}/manual-refund`, method: "PUT", body }),
      invalidatesTags: ["InspectionProviders", "InspectionBookings"],
    }),
    saveInspectionProvider: builder.mutation({
      query: (body) => ({ url: "/admin/inspection-marketplace/providers", method: "POST", body }),
      invalidatesTags: ["InspectionProviders"],
    }),
    recordInspectionSettlement: builder.mutation({
      query: ({ id, reference }) => ({ url: `/admin/inspection-marketplace/bookings/${id}/settlement`, method: "POST", body: { reference } }),
      invalidatesTags: ["InspectionProviders"],
    }),
  }),
});

const refreshFinancialViews = async (_arg, { dispatch, queryFulfilled }) => {
  try { await queryFulfilled; } catch { return; }
  dispatch(adminApi.util.invalidateTags(["Payments", "AuditLogs"]));
};
inspectionApi.enhanceEndpoints({ endpoints: Object.fromEntries([
  "reviewInspectionWithdrawal", "refreshInspectionRefund", "requestInspectionRefund", "reviewManualInspectionRefund", "recordInspectionSettlement",
].map(name => [name, { onQueryStarted: refreshFinancialViews }])) });
