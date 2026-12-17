import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AdminLayout from "../../components/features/admin/AdminLayout";
import { businessMembershipApi as api } from "../../redux/services/businessMembershipApi";
import { businessButton, businessInput, businessPrice } from "../../components/features/profile/BusinessMembershipPanel";
import { API_BASE_URL } from "../../redux/config";
import { getAccessToken } from "../../utils/tokenRefresh";

const defaults = { name: "", period: "monthly", price: "", discount: "0", durationDays: "", graceDays: "0", benefits: "", active: false };
const decisions = {
  pending: ["approved", "rejected"], approved: ["suspended", "revoked"],
  rejected: ["pending"], suspended: ["approved", "revoked"], revoked: ["pending"],
};

function InspectionEvidenceVideo({ businessId }) {
  const [src, setSrc] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);
  const load = async () => {
    setMessage("");
    try {
      const token = getAccessToken();
      const response = await fetch(`${API_BASE_URL}/admin/business-membership/${businessId}/inspection-evidence/video`, {
        credentials: "include", headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!response.ok) throw new Error("Video unavailable.");
      const blob = await response.blob();
      setSrc(URL.createObjectURL(blob));
    } catch {
      setMessage("The private business video could not be loaded.");
    }
  };
  return <div className="space-y-2">
    {!src && <button type="button" className="underline" onClick={load}>Preview private business video</button>}
    {message && <p role="alert">{message}</p>}
    {src && <video className="max-h-[32rem] w-full rounded-lg bg-black" src={src} controls playsInline preload="metadata">
      Your browser cannot play this video.
    </video>}
  </div>;
}

export default function BusinessMembershipAdmin() {
  const [filters, setFilters] = useState({ page: 1, verification: "pending" });
  const [search, setSearch] = useState("");
  const [edit, setEdit] = useState(null);
  const [decision, setDecision] = useState(null);
  const [message, setMessage] = useState("");
  const { currentData: data, isFetching, error } = api.useAdminBusinessMembershipsQuery(filters, { pollingInterval: 60_000 });
  const { data: legacyDealers, isError: legacyError } = api.useAdminLegacyDealerEligibilityQuery();
  const [setFeatureBlock, { isLoading: updatingFeature }] = api.useSetDealerFeatureBlockMutation();
  const [save, { isLoading: saving }] = api.useSaveBusinessPlanMutation();
  const [archive] = api.useArchiveBusinessPlanMutation();
  const [review, { isLoading: reviewing }] = api.useReviewBusinessMembershipMutation();
  const [grantComplimentary, { isLoading: grantingComplimentary }] = api.useGrantComplimentaryBusinessMembershipMutation();
  const [requestEvidence] = api.useRequestInspectionEvidenceMutation();
  const [savePaymentSettings, { isLoading: savingPaymentSettings }] = api.useSaveBusinessPaymentSettingsMutation();
  const process = async (action, success) => {
    setMessage("");
    try { await action(); setMessage(success); }
    catch (failure) { setMessage(failure?.data?.message || "Could not apply the change."); }
  };
  const change = (key, value) => setEdit({ ...edit, [key]: value });
  const filter = (key, value) => setFilters({ ...filters, [key]: value, page: 1 });
  const featureControls = (eligibility, owner) => eligibility && owner && (
    <div className="space-y-2 text-sm">
      <p>Auctions {eligibility.auctions ? "available" : "unavailable"} · Inspection {eligibility.inspections ? "available" : "unavailable"}</p>
      {eligibility.reasons.length > 0 && <ul className="list-disc pl-5">{eligibility.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
      <div className="flex flex-wrap gap-2">
        {["auctions", "inspections"].map((feature) => (
          <button key={feature} type="button" className={businessButton} disabled={updatingFeature}
            onClick={() => {
              const blocked = !eligibility.blocked[feature];
              const reason = window.prompt(`Reason to ${blocked ? "revoke" : "restore"} ${feature} access`);
              if (reason?.trim()) process(() => setFeatureBlock({ owner, feature, blocked, reason: reason.trim() }).unwrap(), "Dealer access updated.");
            }}>{eligibility.blocked[feature] ? "Restore" : "Revoke"} {feature}</button>
        ))}
      </div>
    </div>
  );
  return (
    <AdminLayout>
      <main className="space-y-6 p-4">
        <h1 className="text-2xl font-semibold">Business Membership</h1>
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">Could not load Business Membership management.</p>}
        {isFetching && <p role="status">Loading memberships…</p>}
        <details className="rounded-lg border p-4">
          <summary className="cursor-pointer font-semibold">Dealers relying on legacy access</summary>
          {legacyError && <p role="alert">Could not load the legacy access report.</p>}
          {legacyDealers?.length === 0 && <p>No dealers currently rely on legacy access.</p>}
          {legacyDealers?.map((dealer) => <article key={dealer.id} className="space-y-2 border-t py-3">
            <h3 className="font-medium">{dealer.name} · {dealer.email}</h3>
            {featureControls(dealer.eligibility, dealer.id)}
          </article>)}
        </details>
        {data?.pendingFulfillmentCount > 0 && (
          <section className="space-y-3 rounded-lg border border-slate-300 p-4">
            <h2 className="text-lg font-semibold">Paid orders awaiting activation</h2>
            <p role="alert">{data.pendingFulfillmentCount} paid order(s) have yet to activate. Eligible orders are retried automatically. Review any outstanding approval or suspension.</p>
            <ul className="space-y-2">
              {data.pendingFulfillmentOrders.map((order) => (
                <li key={order._id}>
                  <p>{order.buyer?.name || "Dealer account unavailable"} {order.buyer?.email && `(${order.buyer.email})`} · {order.productSnapshot?.name || "Membership plan"} · {businessPrice(order.amountPaisas)}</p>
                  <p className="break-all text-sm text-slate-600">Order {order._id}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="space-y-3 rounded-lg border p-4">
          <h2 className="text-lg font-semibold">Monthly and yearly plans</h2>
          {data?.checkoutAvailable === false && <p role="alert">Safepay payment configuration is incomplete. Enabling new checkouts below will not make payments available until the server payment settings are configured.</p>}
          {data && <label className="flex items-center gap-2">
            <input type="checkbox" checked={data.checkoutEnabled} disabled={savingPaymentSettings} onChange={(event) => {
              const enabled = event.target.checked;
              process(() => savePaymentSettings({ enabled }).unwrap(), "Membership payment settings saved.");
            }} />
            Allow new Safepay checkouts
          </label>}
          <button type="button" className={businessButton} onClick={() => setEdit(defaults)}>Add plan</button>
          {data?.plans.map((plan) => (
            <div key={plan._id} className="flex flex-wrap gap-3 border-t pt-2">
              <p>{plan.name} · {plan.period} · {businessPrice(plan.pricePaisas - plan.discountPaisas)} · {plan.archivedAt ? "Archived" : plan.active ? "Available for purchase" : "Unavailable for purchase"}</p>
              {!plan.archivedAt && <>
                <button type="button" className="underline" onClick={() => setEdit({ ...plan, id: plan._id,
                  price: String(plan.pricePaisas / 100), discount: String((plan.discountPaisas || 0) / 100), benefits: (plan.benefits || []).join("\n") })}>Edit</button>
                <button type="button" className="underline" onClick={() => {
                  if (window.confirm("Archive this plan? Existing orders and membership history will be retained.")) {
                    process(() => archive(plan._id).unwrap(), "Plan archived.");
                  }
                }}>Archive</button>
              </>}
            </div>
          ))}
          {edit && <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => {
            event.preventDefault();
            const { id, name, period, price, discount, durationDays, graceDays, benefits, active } = edit;
            process(async () => {
              await save({ id, name, period, pricePaisas: Math.round(Number(price) * 100), discountPaisas: Math.round(Number(discount) * 100),
                durationDays: Number(durationDays), graceDays: Number(graceDays), benefits: benefits.split("\n").filter(Boolean), active }).unwrap();
              setEdit(null);
            }, "Plan saved.");
          }}>
            <label>Name<input required className={businessInput} value={edit.name} onChange={(event) => change("name", event.target.value)} /></label>
            <label>Period<select className={businessInput} value={edit.period} onChange={(event) => change("period", event.target.value)}><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></label>
            {Object.entries({ price: ["Price (PKR)", "0.01", "0.01"], discount: ["Discount (PKR)", "0", "0.01"],
              durationDays: ["Duration (days)", "1", "1"], graceDays: ["Grace period (days)", "0", "1"] }).map(([key, [label, min, step]]) => (
              <label key={key}>{label}<input type="number" required min={min} step={step} className={businessInput} value={edit[key]} onChange={(event) => change(key, event.target.value)} /></label>
            ))}
            <label>Benefits (one per line)<textarea className={businessInput} value={edit.benefits} onChange={(event) => change("benefits", event.target.value)} /></label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={edit.active} onChange={(event) => change("active", event.target.checked)} /> Active</label>
            <div className="flex gap-2"><button className={businessButton} disabled={saving}>Save plan</button><button type="button" onClick={() => setEdit(null)}>Cancel</button></div>
          </form>}
        </section>
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Business accounts</h2>
          <form className="flex flex-wrap gap-3" onSubmit={(event) => { event.preventDefault(); filter("search", search); }}>
            <input aria-label="Business name" placeholder="Business name" className="rounded border p-2" value={search} onChange={(event) => setSearch(event.target.value)} />
            <select aria-label="Business type" className="rounded border p-2" value={filters.kind || ""} onChange={(event) => filter("kind", event.target.value)}>
              <option value="">All business types</option><option value="dealer">Dealer</option><option value="garage">Garage</option>
            </select>
            <select aria-label="Verification status" className="rounded border p-2" value={filters.verification || "all"} onChange={(event) => filter("verification", event.target.value)}>
              <option value="all">All verification statuses</option>{Object.keys(decisions).map((key) => <option key={key}>{key}</option>)}
            </select>
            <select aria-label="Membership state" className="rounded border p-2" value={filters.membership || ""} onChange={(event) => filter("membership", event.target.value)}>
              <option value="">All membership states</option>{["enabled", "expired", "suspended", "cancelled"].map((key) => <option key={key}>{key}</option>)}
            </select>
            <select aria-label="Membership plan" className="rounded border p-2" value={filters.planId || ""} onChange={(event) => filter("planId", event.target.value)}>
              <option value="">All plans</option>{data?.plans.map((plan) => <option key={plan._id} value={plan._id}>{plan.name}</option>)}
            </select>
            <button className={businessButton}>Search</button>
          </form>
          {data?.records.length === 0 && <p>No matching businesses.</p>}
          {data?.records.map((business) => (
            <article key={business.id} className="space-y-2 rounded-lg border p-4">
              <h3 className="font-semibold">{business.name} · {business.kind}</h3>
              <p>{business.owner?.email} · Verification {business.verification} · Membership {business.membership}</p>
              {featureControls(business.eligibility, business.owner?._id)}
              {business.profile && <p>{[business.profile.city, business.profile.address, business.profile.contact].filter(Boolean).join(" · ")}</p>}
              {business.kind === "dealer" && !business.owner?.dealerInfo?.verified && <Link className="underline" to="/admin/dealers">
                Review dealer registration
              </Link>}
              {business.badge && business.owner?._id && <Link className="underline"
                to={`/admin/inspection-marketplace?${new URLSearchParams({ owner: business.owner._id, kind: business.kind })}`}>
                Set up inspection provider
              </Link>}
              {business.inspectionApplication && <details>
                <summary>Private inspection evidence</summary>
                <p>{(business.inspectionApplication.path || "Submitted").toUpperCase()} · {business.inspectionApplication.representative}</p>
                <div className="flex flex-wrap gap-3">
                  {(business.inspectionApplication.documentKinds || ["proof", ...(business.inspectionApplication.path === "unregistered" ? ["video"] : []), "support"]).map((kind) => (
                    <button type="button" className="underline" key={kind} onClick={() => process(async () => {
                      const token = getAccessToken();
                      const response = await fetch(`${API_BASE_URL}/admin/business-membership/${business.id}/inspection-evidence/${kind}`, {
                        credentials: "include", headers: token ? { Authorization: `Bearer ${token}` } : {},
                      });
                      if (!response.ok) throw new Error("Evidence unavailable.");
                      const blob = await response.blob();
                      const url = URL.createObjectURL(blob);
                      const link = document.createElement("a");
                      link.href = url;
                      link.download = `inspection-${kind}.${blob.type.split("/")[1]}`;
                      link.click();
                      setTimeout(() => URL.revokeObjectURL(url), 1000);
                    }, "Private evidence downloaded.")}>Download {kind}</button>
                  ))}
                </div>
                {business.inspectionApplication.path === "unregistered" && <InspectionEvidenceVideo businessId={business.id} />}
                {business.verification === "pending" && <form onSubmit={(event) => {
                  event.preventDefault();
                  const reason = new FormData(event.currentTarget).get("reason");
                  process(() => requestEvidence({ id: business.id, reason }).unwrap(), "Document request recorded.");
                }}>
                  <label>Additional evidence needed<input name="reason" required maxLength={500} className={businessInput} /></label>
                  <button className="underline">Request documents</button>
                </form>}
              </details>}
              {business.startsAt && <p>{new Date(business.startsAt).toLocaleDateString()} to {new Date(business.expiresAt).toLocaleDateString()}</p>}
              {business.complimentaryUntil && <p>Complimentary term through {new Date(business.complimentaryUntil).toLocaleDateString()}</p>}
              <details>
                <summary>Membership tool access</summary>
                <form key={business.disabledTools.join(",")} className="space-y-2" onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  process(() => review({ id: business.id, disabledTools: form.getAll("disabledTools"), reason: form.get("reason") }).unwrap(),
                    "Membership tool access saved.");
                }}>
                  {Object.entries({ overview: "Inventory performance", resale: "Resale estimate", pricing: "Market pricing", customers: "Customer records" }).map(([tool, label]) =>
                    <label className="flex items-center gap-2" key={tool}>
                      <input type="checkbox" name="disabledTools" value={tool} defaultChecked={business.disabledTools.includes(tool)} /> Block {label}
                    </label>)}
                  <label>Reason<input name="reason" required maxLength={500} className={businessInput} /></label>
                  <button className={businessButton} disabled={reviewing}>Save tool access</button>
                </form>
              </details>
              {business.canGrantComplimentary && <form className="space-y-2" onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                process(() => grantComplimentary({ id: business.id, planId: form.get("planId"), reason: form.get("reason") }).unwrap(),
                  "Complimentary dealer term granted.");
              }}>
                <label>Complimentary term plan<select name="planId" required defaultValue="" className={businessInput}>
                  <option value="" disabled>Choose a plan</option>
                  {data.plans.filter((plan) => plan.active && !plan.archivedAt).map((plan) =>
                    <option key={plan._id} value={plan._id}>{plan.name} · {plan.durationDays} days</option>)}
                </select></label>
                <label>Grant reason<input name="reason" required maxLength={500} className={businessInput} /></label>
                <button className={businessButton} disabled={grantingComplimentary}>Grant complimentary term</button>
              </form>}
              <div className="flex flex-wrap gap-3">
                {business.verification === "approved" && business.membership === "enabled" &&
                  business.orders.some((order) => order.status === "paid" && !order.fulfillment?.status) &&
                  <button type="button" className="underline" onClick={() => setDecision({ id: business.id, approveActivation: true, reason: "" })}>
                    Approve paid membership activation
                  </button>}
                {(decisions[business.verification] || []).map((value) => <button type="button" className="underline" key={value} onClick={() => setDecision({ id: business.id, verification: value, reason: "" })}>Verification → {value}</button>)}
                {["enabled", "suspended", "cancelled"].filter((value) => value !== business.membership).map((value) => <button type="button" className="underline" key={value} onClick={() => setDecision({ id: business.id, membership: value, reason: "" })}>Membership → {value}</button>)}
              </div>
              {decision?.id === business.id && <form className="space-y-2" onSubmit={(event) => {
                event.preventDefault();
                process(async () => { await review(decision).unwrap(); setDecision(null); }, "Decision recorded.");
              }}>
                <label>Decision reason<input required maxLength={500} className={businessInput} value={decision.reason} onChange={(event) => setDecision({ ...decision, reason: event.target.value })} /></label>
                <button className={businessButton} disabled={reviewing}>Confirm {decision.approveActivation ? "activation" : decision.verification || decision.membership}</button>
              </form>}
              <details><summary>Payments and decision history</summary>
                {business.orders.map((order) => <p className="break-all" key={order._id}>{order.productSnapshot.name} · {businessPrice(order.amountPaisas)} · {order.status} · {order.safepayTracker || order._id}</p>)}
                {business.history.map((entry) => <p key={entry._id}>{entry.action} · {new Date(entry.at).toLocaleString()} · {entry.reason} {entry.actor && `· ${entry.actor}`}</p>)}
              </details>
            </article>
          ))}
          {!!data?.total && <div className="flex gap-3">
            <button type="button" disabled={filters.page === 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous</button>
            <span>Page {filters.page}</span>
            <button type="button" disabled={filters.page * 25 >= data.total} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next</button>
          </div>}
        </section>
      </main>
    </AdminLayout>
  );
}
