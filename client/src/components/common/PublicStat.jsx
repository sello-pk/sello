import { formatPublicCount, usePublicStats } from "../../redux/services/publicSiteApi";

// A missing/error response hides the claim. A genuine count of zero renders as 0.
export default function PublicStat({ metric, suffix = "", className = "", children }) {
  const stats = usePublicStats();
  const value = formatPublicCount(stats?.[metric]);
  return value === null ? null : <span className={className} data-public-stat={metric}>{children}{value}{suffix}</span>;
}
