import { useState } from "react";
import { inspectionApi } from "../../redux/services/inspectionApi";
import { inspectionSecondary } from "../../components/features/CarInspection/inspectionStyles";

export default function InspectionProviderGaps() {
  const [after, setAfter] = useState("");
  const [message, setMessage] = useState("");
  const { data, isFetching, isError } = inspectionApi.useInspectionProviderGapsQuery({ after: after || undefined });
  const [backfill, { isLoading }] = inspectionApi.useBackfillInspectionProvidersMutation();
  return <details className="rounded-xl border border-slate-200 bg-white p-4 dark:bg-slate-900">
    <summary className="cursor-pointer font-semibold">Eligible dealers missing an inspection profile</summary>
    {isFetching && <p role="status">Loading read-only gap report…</p>}
    {isError && <p role="alert">Could not load the report.</p>}
    {data && <div className="mt-3 space-y-3">
      <p>{data.scanned} dealer accounts scanned; {data.missing.length} missing profiles on this page.</p>
      <ul>{data.missing.map(dealer => <li key={dealer.owner}>{dealer.name} · {dealer.email}</li>)}</ul>
      <button type="button" className={inspectionSecondary} disabled={!data.backfillAllowed || !data.missing.length || isLoading}
        onClick={async () => { try { const result = await backfill(data.missing.map(dealer => dealer.owner)).unwrap();
          setMessage(`${result.created} provider profiles created.`); } catch (error) { setMessage(error?.data?.message || "Backfill failed."); } }}>
        Create missing profiles shown (local test database only)
      </button>
      {data.next && <button type="button" className={inspectionSecondary} onClick={() => setAfter(data.next)}>Next report page</button>}
      {after && <button type="button" className={inspectionSecondary} onClick={() => setAfter("")}>Restart report</button>}
      {message && <p role="status">{message}</p>}
    </div>}
  </details>;
}
