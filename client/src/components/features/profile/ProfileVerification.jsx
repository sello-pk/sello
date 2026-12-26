import { useState } from "react";
import { FaCheckCircle } from "react-icons/fa";
import { api } from "../../../redux/services/api";

export const profileVerificationApi = api.enhanceEndpoints({
  addTagTypes: ["ProfileVerification"],
}).injectEndpoints({
  endpoints: (builder) => ({
    getProfileVerification: builder.query({
      query: () => "/profile-verification",
      transformResponse: (response) => response.data,
      providesTags: ["ProfileVerification"],
    }),
    submitProfileVerification: builder.mutation({
      query: (body) => ({ url: "/profile-verification", method: "POST", body }),
      invalidatesTags: ["ProfileVerification"],
    }),
    getAdminProfileVerifications: builder.query({
      query: (params) => ({ url: "/admin/profile-verifications", params }),
      transformResponse: (response) => response.data,
      providesTags: ["ProfileVerification"],
    }),
    reviewProfileVerification: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/admin/profile-verifications/${id}`, method: "PATCH", body }),
      invalidatesTags: ["ProfileVerification", "Cars", "Car"],
    }),
  }),
});

export const verificationLabels = {
  not_requested: "Not requested", pending: "Pending review", approved: "Approved",
  rejected: "Rejected", suspended: "Suspended", revoked: "Revoked",
};

const useStatus = () => profileVerificationApi.useGetProfileVerificationQuery(undefined, {
  refetchOnMountOrArgChange: true,
  skipPollingIfUnfocused: true, pollingInterval: 30000,
});

export const ProfileVerificationBadge = () => {
  const { data } = useStatus();
  return data?.status === "approved" ? <FaCheckCircle className="shrink-0 text-xl text-blue-600" title="Identity verified by SELLO" /> : null;
};

export const ProfileVerificationSection = () => {
  const { data, isLoading, isError, refetch } = useStatus();
  const [submit, { isLoading: saving }] = profileVerificationApi.useSubmitProfileVerificationMutation();
  const [error, setError] = useState("");
  const onSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    setError("");
    try {
      await submit(new FormData(form)).unwrap();
      form.reset();
    } catch (failure) {
      setError(failure?.data?.message || "Could not submit your document.");
    }
  };
  return (
    <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
      <h3 className="text-lg font-semibold">Profile Verification</h3>
      <p className="text-sm text-gray-600">Verification is free. SELLO reviews one identity document and displays a Blue Tick after approval. The badge confirms identity review only.</p>
      {isLoading && <p role="status">Checking verification status…</p>}
      {isError && <button type="button" onClick={refetch} className="text-sm underline">Could not load verification. Retry</button>}
      {data && <p role="status" className="font-medium">{verificationLabels[data.status]}</p>}
      {data?.reason && data.status !== "approved" && <p className="break-words text-sm text-gray-700">{data.reason}</p>}
      {["not_requested", "rejected"].includes(data?.status) && (
        <form onSubmit={onSubmit} className="space-y-3 text-sm">
          <label className="block">Document type
            <select name="documentType" required className="mt-1 block w-full rounded-lg border p-2">
              <option value="">Choose one</option><option value="cnic">CNIC</option><option value="driving_licence">Driving Licence</option>
            </select>
          </label>
          <label className="block">Identity document (JPG or PNG, up to 5 MB)
            <input name="document" type="file" accept="image/jpeg,image/png" required className="mt-1 block w-full" />
          </label>
          <button type="submit" disabled={saving} className="rounded-lg bg-primary-500 px-4 py-2 font-semibold text-white disabled:opacity-50">
            {saving ? "Submitting…" : data.status === "rejected" ? "Resubmit document" : "Request free verification"}
          </button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </section>
  );
};
