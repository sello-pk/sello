import { api } from "./api";

const publicSiteApi = api.injectEndpoints({
  endpoints: builder => ({
    publicSiteStats: builder.query({
      query: () => "/public/stats",
      transformResponse: response => response.data,
      keepUnusedDataFor: 0,
    }),
  }),
});

export function usePublicStats() {
  const { data, isError } = publicSiteApi.usePublicSiteStatsQuery(undefined, {
    pollingInterval: 60000, refetchOnMountOrArgChange: true,
  });
  return isError ? undefined : data;
}

export const formatPublicCount = value => Number.isFinite(value)
  ? value.toLocaleString("en-PK", { maximumFractionDigits: 0 }) : null;
