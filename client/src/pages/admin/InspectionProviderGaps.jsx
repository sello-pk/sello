import { useState } from "react";
import { inspectionApi } from "../../redux/services/inspectionApi";
import { inspectionSecondary } from "../../components/features/CarInspection/inspectionStyles";

export default function InspectionProviderGaps() {
  const [kind, setKind] = useState("dealer");
  const [after, setAfter] = useState("");
  const [message, setMessage] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [selected, setSelected] = useState([]);
  const { currentData: data, isFetching, isError } = inspectionApi.useInspectionProviderGapsQuery({ after: after || undefined, kind });
  const [backfill, { isLoading }] = inspectionApi.useBackfillInspectionProvidersMutation();
  return <details className="rounded-xl border border-slate-200 bg-white p-4 dark:bg-slate-900">
    <summary className="cursor-pointer font-semibold">Eligible dealers missing an inspection profile</summary>
    <label className="mt-3 block">Business type <select value={kind} className="rounded border p-2" onChange={event => { setKind(event.target.value); setAfter(""); setSelected([]); setConfirmed(false); }}><option value="dealer">Dealers</option><option value="garage">Garages</option></select></label>
    {isFetching && <p role="status">Loading read-only gap report…</p>}
    {isError && <p role="alert">Could not load the report.</p>}
    {data && <div className="mt-3 space-y-3">
      <p>{data.scanned} dealer accounts scanned; {data.missing.length} missing profiles on this page.</p>
      <ul>{data.missing.map(dealer => <li key={dealer.owner}><label className="flex items-start gap-2">
        <input type="checkbox" aria-label={`Select dealer ${dealer.owner}`} checked={selected.includes(dealer.owner)}
          onChange={event => { setConfirmed(false); setSelected(event.target.checked ? [...selected, dealer.owner] : selected.filter(id => id !== dealer.owner)); }} />
        Dealer ID: {dealer.owner}</label></li>)}</ul>
      <label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
        I reviewed these dealer IDs and confirm creation of private, incomplete provider profiles.
      </label>
      <button type="button" className={inspectionSecondary} disabled={isFetching || !confirmed || !data.backfillAllowed || !selected.length || isLoading}
        onClick={async () => { try { const result = await backfill({ owners: selected.slice(0, data.batchSize || 20), confirmation: data.confirmationRequired }).unwrap();
          setConfirmed(false); setSelected([]);
          setMessage(`${result.created} provider profiles created; ${result.existing} already present; ${result.ineligible} ineligible; ${result.failed.length} failed. Failed IDs can be retried safely.`); } catch (error) { setMessage(error?.data?.message || "Backfill failed."); } }}>
        Create selected missing profiles
      </button>
      {data.next && <button type="button" className={inspectionSecondary} disabled={isFetching || isLoading} onClick={() => { setConfirmed(false); setSelected([]); setAfter(data.next); }}>Next report page</button>}
      {after && <button type="button" className={inspectionSecondary} disabled={isFetching || isLoading} onClick={() => { setConfirmed(false); setSelected([]); setAfter(""); }}>Restart report</button>}
      {message && <p role="status">{message}</p>}
    </div>}
  </details>;
}
