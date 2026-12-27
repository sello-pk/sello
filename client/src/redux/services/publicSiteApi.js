import { api } from "./api";
import { useEffect } from "react";
import { normalizePakistanPhone } from "../../utils/pakistanPhone.js";

export const publicSiteApi = api.enhanceEndpoints({ addTagTypes: ["PublicSiteSettings"] }).injectEndpoints({
  endpoints: builder => ({
    publicSiteSettings: builder.query({
      query: () => "/public/site-settings",
      transformResponse: response => response.data,
      providesTags: ["PublicSiteSettings"],
      keepUnusedDataFor: 0,
    }),
    publicSiteStats: builder.query({
      query: () => "/public/stats",
      transformResponse: response => response.data,
      keepUnusedDataFor: 0,
    }),
  }),
});

let warned = false;
export function useOfficialContact() {
  const { data, isError, isLoading } = publicSiteApi.usePublicSiteSettingsQuery(undefined, {
    skipPollingIfUnfocused: true, pollingInterval: 60000, refetchOnMountOrArgChange: true, refetchOnFocus: true,
  });
  const phone = isError ? null : normalizePakistanPhone(data?.officialContactPhone);
  useEffect(() => {
    if (phone) warned = false;
    else if (!isLoading && !warned) {
      warned = true;
      console.warn("SELLO official contact is not configured or unavailable. Phone and WhatsApp controls are hidden; configure officialContactPhone in Admin Settings.");
    }
  }, [phone, isLoading]);
  return { phone, email: data?.contactEmail || "info@sello.pk", tel: phone ? `tel:${phone}` : null,
    whatsapp: phone ? `https://wa.me/${phone.slice(1)}` : null };
}

export function usePublicStats() {
  const { data, isError } = publicSiteApi.usePublicSiteStatsQuery(undefined, {
    skipPollingIfUnfocused: true, pollingInterval: 60000, refetchOnMountOrArgChange: true, refetchOnFocus: true,
  });
  return isError ? undefined : data;
}

export const formatPublicCount = value => Number.isFinite(value)
  ? value.toLocaleString("en-PK", { maximumFractionDigits: 0 }) : null;
