import { useState } from "react";
import { inspectionApi } from "../../redux/services/inspectionApi";
import { inspectionInput } from "../../components/features/CarInspection/inspectionStyles";

export default function InspectionDealerPicker({ kind, value, onChange, readOnly }) {
  const [q, setQuery] = useState("");
  const { data = [], isFetching, isError } = inspectionApi.useInspectionOwnerSearchQuery({ kind, q, selected: value });
  return <div className="grid min-w-0 gap-2 text-sm">
    <label>Find business owner by name or email<input className={inspectionInput} type="search" value={q}
      onChange={event => setQuery(event.target.value)} disabled={readOnly} /></label>
    <label>Business owner<select className={inspectionInput} required value={value || ""} disabled={readOnly}
      onChange={event => onChange(event.target.value)}>
      <option value="">Choose an account</option>
      {value && !data.some(user => user._id === value) && <option value={value}>Current selected account</option>}
      {data.map(user => <option key={user._id} value={user._id}>{user.dealerInfo?.businessName || user.name} · {user.email}</option>)}
    </select></label>
    {isFetching && <p role="status">Searching accounts…</p>}
    {isError && <p role="alert">Account search unavailable. Please retry.</p>}
  </div>;
}
