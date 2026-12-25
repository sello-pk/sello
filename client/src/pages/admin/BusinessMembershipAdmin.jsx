import { FiUsers, FiCreditCard, FiShield } from "react-icons/fi";
import AccordionSummary from "../../components/common/AccordionSummary";
import { inspectionSecondary } from "../../components/features/CarInspection/inspectionStyles";
import { Fragment, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import AdminLayout from "../../components/features/admin/AdminLayout";
import { businessMembershipApi as api } from "../../redux/services/businessMembershipApi";
import { businessInput, businessPrice } from "../../utils/businessMembershipFormat";
import { API_BASE_URL } from "../../redux/config";
import { getAccessToken } from "../../utils/tokenRefresh";
import { useGetMeQuery } from "../../redux/services/api";
import { hasRolePermission } from "../../utils/roleAccess";

const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 dark:border-slate-700 dark:bg-slate-900";
const businessButton = "inline-flex min-h-11 items-center justify-center rounded-lg bg-[#050B20] px-4 py-2 text-sm font-semibold text-white hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 disabled:opacity-50";
const defaults = { name: "", period: "monthly", price: "", discount: "0", durationDays: "", graceDays: "0", benefits: "", active: true };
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
    {!src && <button type="button" className={inspectionSecondary} onClick={load}>Preview private business video</button>}
    {message && <p role="alert">{message}</p>}
    {src && <video className="max-h-[32rem] w-full rounded-lg bg-black" src={src} controls playsInline preload="metadata">
      Your browser cannot play this video.
    </video>}
  </div>;
}

export default function BusinessMembershipAdmin({ embedded = false, area = "all", owner = "" }) {
  const verificationArea = area === "verification";
  const membershipArea = area === "memberships";
  const { data: currentUser } = useGetMeQuery(undefined, { skip: !localStorage.getItem("token") });
  const canReadVerification = hasRolePermission(currentUser, "viewDealers");
  const canDecideVerification = hasRolePermission(currentUser, "approveDealers");
  const canManagePayments = hasRolePermission(currentUser, "managePayments");
  const Layout = embedded ? Fragment : AdminLayout;
  const [filters, setFilters] = useState({ page: 1, verification: !owner && (verificationArea || area === "all") ? "pending" : "all", ...(owner && { owner }) });
  const [search, setSearch] = useState("");
  const [section, setSection] = useState(area === "plans" ? "plans" : "applications");
  const [edit, setEdit] = useState(null);
  const [planSearch, setPlanSearch] = useState("");
  const planEditor = useRef(null);
  const editing = Boolean(edit);
  const editingPlanId = edit?.id;
  useEffect(() => { if (editing) planEditor.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [editing, editingPlanId]);
  const [decision, setDecision] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const feedbackElement = useRef(null);
  useEffect(() => {
    if (!feedback) return;
    feedbackElement.current?.scrollIntoView({ block: "center" });
    feedbackElement.current?.focus({ preventScroll: true });
  }, [feedback]);
  const { currentData: data, isFetching, error } = api.useAdminBusinessMembershipsQuery(filters, { pollingInterval: 60_000, skip: !canReadVerification });
  const { data: legacyDealers, isError: legacyError } = api.useAdminLegacyDealerEligibilityQuery(undefined, { skip: !canReadVerification });
  const [setFeatureBlock, { isLoading: updatingFeature }] = api.useSetDealerFeatureBlockMutation();
  const [save, { isLoading: saving }] = api.useSaveBusinessPlanMutation();
  const [archive] = api.useArchiveBusinessPlanMutation();
  const [review, { isLoading: reviewing }] = api.useReviewBusinessMembershipMutation();
  const [grantComplimentary, { isLoading: grantingComplimentary }] = api.useGrantComplimentaryBusinessMembershipMutation();
  const [requestEvidence] = api.useRequestInspectionEvidenceMutation();
  const process = async (action, success, businessId) => {
    setFeedback(null);
    try { await action(); setFeedback({ text: success, type: "status" }); }
    catch (failure) {
      setFeedback({ text: failure?.data?.message || failure?.message || "Could not apply the change.", type: "alert", businessId });
    }
  };
  const change = (key, value) => setEdit({ ...edit, [key]: value });
  const filter = (key, value) => setFilters({ ...filters, [key]: value, page: 1 });
  const featureControls = (eligibility, owner, kind = "dealer") => eligibility && owner && (
    <details className="group/accordion rounded-lg border border-slate-200 px-3 py-2.5 dark:border-slate-700">
      <AccordionSummary>Feature eligibility and overrides</AccordionSummary>
      <div className="space-y-3 pt-3 text-sm">
      <p>Auctions {eligibility.auctions ? "available" : "unavailable"} · Inspection {eligibility.inspections ? "available" : "unavailable"}</p>
      {eligibility.reasons.length > 0 && <ul className="list-disc pl-5">{eligibility.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
      <div className="flex flex-wrap gap-2">
        {canDecideVerification && <>
        {(kind === "garage" ? ["inspections"] : ["auctions", "inspections"]).map((feature) => (
          <button key={feature} type="button" className={businessButton} disabled={updatingFeature}
            onClick={() => {
              const blocked = !eligibility.blocked[feature];
              const reason = window.prompt(`Reason to ${blocked ? "revoke" : "restore"} ${feature} access`);
              if (reason?.trim()) process(() => setFeatureBlock({ owner, feature, blocked, reason: reason.trim() }).unwrap(), "Dealer access updated.");
            }}>{eligibility.blocked[feature] ? "Restore" : "Revoke"} {feature}</button>
        ))}
        </>}
      </div>
      </div>
    </details>
  );
  return (
    <Layout>
      <main className="mx-auto min-w-0 max-w-7xl space-y-5 px-4 py-5 text-slate-900 sm:px-6 sm:py-8 dark:text-slate-100">
        <header><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{verificationArea ? "Business verification & access" : area === "plans" ? "Business membership plans" : "Business memberships"}</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{verificationArea ? "Review dealer and garage documents, record decisions and manage feature access." : "Manage membership terms and plans. Verification is managed in Dealer Management; transactions are in Payments."}</p></header>
        {!canReadVerification && verificationArea && <p role="status" className={panel}>Your role can approve dealer applications, but needs the <strong>viewDealers</strong> permission to read business verification records.</p>}
        {(verificationArea || area === "all") && canReadVerification && <nav aria-label="Membership sections" className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 dark:border-slate-700 dark:bg-slate-900">
          {[["applications", "Applications", <FiUsers aria-hidden key="applications" />], ...(!verificationArea && canManagePayments ? [["plans", "Plans", <FiCreditCard aria-hidden key="plans" />]] : []), ["legacy", "Legacy access", <FiShield aria-hidden key="legacy" />]].map(([id, label, icon]) =>
            <button key={id} type="button" aria-current={section === id ? "page" : undefined} onClick={() => setSection(id)}
              className={`inline-flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold sm:min-h-11 sm:flex-row sm:gap-2 sm:px-3 sm:text-sm focus-visible:outline-2 focus-visible:outline-primary-500 ${section === id ? "bg-[#050B20] text-white ring-1 ring-inset ring-primary-500" : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800"}`}>{icon}{label}</button>)}
        </nav>}
        {feedback && !feedback.businessId && <p ref={feedbackElement} tabIndex={-1} role={feedback.type} className={panel + " text-sm"}>{feedback.text}</p>}
        {error && <p role="alert">Could not load Business Membership management.</p>}
        {isFetching && <p role="status">Loading memberships…</p>}
        {section === "legacy" && canReadVerification && <details className={panel + " group/accordion"}>
          <AccordionSummary>Dealers relying on legacy access</AccordionSummary>
          {legacyError && <p role="alert">Could not load the legacy access report.</p>}
          {legacyDealers?.length === 0 && <p>No dealers currently rely on legacy access.</p>}
          {legacyDealers?.map((dealer) => <article key={dealer.id} className="space-y-2 border-t py-3">
            <h3 className="font-medium">{dealer.name} · {dealer.email}</h3>
            {featureControls(dealer.eligibility, dealer.id)}
          </article>)}
        </details>}
        {canManagePayments && data?.pendingFulfillmentCount > 0 && <Link className="block rounded-lg border p-3 text-sm underline" to="/admin/payments?needsActivation=true">{data.pendingFulfillmentCount} paid orders awaiting activation — review in Payments</Link>}
        {section === "plans" && canManagePayments && <section className={panel + " space-y-4 [&_label]:text-sm [&_label]:font-medium"}>
          <h2 className="text-lg font-semibold">Monthly and yearly plans</h2>
          {data?.checkoutAvailable === false && <p role="alert">Checkout is unavailable. Review payment configuration and the platform payment setting in Payments.</p>}
          <button type="button" className={businessButton} disabled={saving || isFetching} onClick={() => setEdit(defaults)}>Add plan</button>
          {edit && <form ref={planEditor} className="grid gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-2 dark:bg-slate-800" onSubmit={(event) => {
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
            <div className="flex gap-2"><button className={businessButton} disabled={saving}>Save plan</button><button type="button" className={inspectionSecondary} onClick={() => setEdit(null)}>Cancel</button></div>
          </form>}
          <input type="search" aria-label="Find membership plans" placeholder="Find a plan by name" className={businessInput} value={planSearch} onChange={event => setPlanSearch(event.target.value)} />
          {data?.plans.filter(plan => plan.name.toLowerCase().includes(planSearch.toLowerCase())).map((plan) => (
            <div key={plan._id} className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
              <div className="min-w-0 flex-1 space-y-1 break-words text-sm">
                <p className="font-medium">{plan.name} · {plan.period} · {businessPrice(plan.pricePaisas - plan.discountPaisas)} · {plan.archivedAt ? "Archived" : plan.active ? "Available for purchase" : "Unavailable for purchase"}</p>
                <p className="text-xs text-slate-600 dark:text-slate-300">Grants: {(plan.benefits || []).length ? plan.benefits.join(" · ") : "No benefits configured"}</p>
                <p className="text-xs text-slate-600 dark:text-slate-300">Members holding this plan: {plan.memberCount ?? 0}</p>
              </div>
              {!plan.archivedAt && <>
                <button type="button" className={inspectionSecondary} disabled={saving || isFetching} onClick={() => setEdit({ ...plan, id: plan._id,
                  price: String(plan.pricePaisas / 100), discount: String((plan.discountPaisas || 0) / 100), benefits: (plan.benefits || []).join("\n") })}>Edit</button>
                <button type="button" className={inspectionSecondary} disabled={saving || isFetching} onClick={() => {
                  if (window.confirm("Archive this plan? Existing orders and membership history will be retained.")) {
                    process(() => archive(plan._id).unwrap(), "Plan archived.");
                  }
                }}>Archive</button>
              </>}
            </div>
          ))}

        </section>}
        {section === "applications" && canReadVerification && <section className="min-w-0 space-y-4">
          <h2 className="text-lg font-semibold">Business accounts</h2>
          <form className={panel + " grid grid-cols-2 items-end gap-3 xl:grid-cols-[minmax(10rem,1.6fr)_repeat(4,minmax(0,1fr))_auto]"} onSubmit={(event) => { event.preventDefault(); filter("search", search); }}>
            <label className="grid min-w-0 gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"><span>Name or email</span><input aria-label="Business name" placeholder="Business name" className={businessInput} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
            <label className="grid min-w-0 gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"><span>Type</span><select aria-label="Business type" className={businessInput} value={filters.kind || ""} onChange={(event) => filter("kind", event.target.value)}>
              <option value="">All business types</option><option value="dealer">Dealer</option><option value="garage">Garage</option>
            </select></label>
            <label className="grid min-w-0 gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"><span>Verification</span><select aria-label="Verification status" className={businessInput} value={filters.verification || "all"} onChange={(event) => filter("verification", event.target.value)}>
              <option value="all">All verification statuses</option>{Object.keys(decisions).map((key) => <option key={key}>{key}</option>)}
            </select></label>
            <label className="grid min-w-0 gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"><span>Membership</span><select aria-label="Membership state" className={businessInput} value={filters.membership || ""} onChange={(event) => filter("membership", event.target.value)}>
              <option value="">All membership states</option>{["enabled", "expired", "suspended", "cancelled"].map((key) => <option key={key}>{key}</option>)}
            </select></label>
            <label className="grid min-w-0 gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"><span>Plan</span><select aria-label="Membership plan" className={businessInput} value={filters.planId || ""} onChange={(event) => filter("planId", event.target.value)}>
              <option value="">All plans</option>{data?.plans.map((plan) => <option key={plan._id} value={plan._id}>{plan.name}</option>)}
            </select></label>
            <button className={businessButton}>Search</button>
          </form>
          {data?.records.length === 0 && <p className={panel + " py-10 text-center text-sm text-slate-500"}>No matching businesses.</p>}
          {data?.records.map((business) => (
            <article key={business.id} className={panel + " space-y-3 text-sm [&_p]:break-words"}>
              <header className="flex flex-col items-start justify-between gap-3 border-b border-slate-100 pb-3 sm:flex-row dark:border-slate-700">
                <div className="w-full min-w-0 flex-1 sm:w-auto">
                  <h3 className="break-words text-base font-semibold">{business.name} · {business.kind}</h3>
                  <p className="mt-1 break-all text-sm text-slate-600 dark:text-slate-300">{business.owner?.email}</p>
                </div>
                <dl className="flex flex-wrap gap-2 text-xs">
                  {[["Verification", business.verification], ["Membership", business.membershipState || business.membership]].map(([label, value]) =>
                    <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800">
                      <dt className="text-slate-500 dark:text-slate-300">{label}</dt><dd className="mt-0.5 font-semibold capitalize">{value}</dd>
                    </div>)}
                </dl>
              </header>
              {canManagePayments && business.latestPayment && <p>Latest payment: {business.latestPayment.status} · {businessPrice(business.latestPayment.amountPaisas)} · {business.latestPayment.id}</p>}
              {membershipArea && business.eligibility && <p>Feature access: Auctions {business.eligibility.auctions ? "available" : "locked"} · Inspections {business.eligibility.inspections ? "available" : "locked"}. Review access in Dealer Management.</p>}
              {!membershipArea && featureControls(business.eligibility, business.owner?._id, business.kind)}
              {business.profile && <p>{[business.profile.city, business.profile.address, business.profile.contact].filter(Boolean).join(" · ")}</p>}
              {!membershipArea && business.kind === "dealer" && !business.owner?.dealerInfo?.verified && <p className="text-sm text-slate-600">Dealer registration is verified with the business document approval below.</p>}
              {business.kind === "dealer" && business.verification === "pending" && !business.inspectionApplication &&
                <p className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800">Business verification documents have not been submitted. The dealer must submit them from Business Membership before approval.</p>}
              {business.badge && business.owner?._id && <Link className={inspectionSecondary}
                to={`/admin/inspection-marketplace?${new URLSearchParams({ owner: business.owner._id, kind: business.kind })}`}>
                Set up inspection provider
              </Link>}
              {!membershipArea && business.inspectionApplication && <details className="group/accordion [&>summary]:min-h-11">
                <AccordionSummary>Business verification documents</AccordionSummary>
                <p>{(business.inspectionApplication.path || "Submitted").toUpperCase()} · {business.inspectionApplication.representative}</p>
                <div className="flex flex-wrap gap-3">
                  {(business.inspectionApplication.documentKinds || ["proof", ...(business.inspectionApplication.path === "unregistered" ? ["video"] : []), "support"]).map((kind) => (
                    <button type="button" className={inspectionSecondary} key={kind} onClick={() => process(async () => {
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
                {canDecideVerification && business.verification === "pending" && <form onSubmit={(event) => {
                  event.preventDefault();
                  const reason = new FormData(event.currentTarget).get("reason");
                  process(() => requestEvidence({ id: business.id, reason }).unwrap(), "Document request recorded.");
                }}>
                  <label>Additional evidence needed<input name="reason" required maxLength={500} className={businessInput} /></label>
                  <button className={inspectionSecondary}>Request documents</button>
                </form>}
              </details>}
              <div className="flex flex-wrap gap-3 text-sm underline"><Link to={`/admin/dealers?tab=verification&owner=${business.owner?._id}`}>Open verification & access</Link>{canManagePayments && <><Link to={`/admin/settings?tab=memberships&view=members&owner=${business.owner?._id}`}>Open membership</Link><Link to={`/admin/payments?owner=${business.owner?._id}`}>Open payments</Link></>}</div>
              {business.startsAt && <p>{new Date(business.startsAt).toLocaleDateString()} to {new Date(business.expiresAt).toLocaleDateString()}</p>}
              {business.complimentaryUntil && <p>Complimentary term through {new Date(business.complimentaryUntil).toLocaleDateString()}</p>}
              {!membershipArea && canDecideVerification && <details className="group/accordion [&>summary]:min-h-11">
                <AccordionSummary>Membership tool access</AccordionSummary>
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
              </details>}
              {!verificationArea && canManagePayments && business.canGrantComplimentary && <form className="space-y-2" onSubmit={(event) => {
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
              <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
                {!verificationArea && canManagePayments && business.requiresActivationApproval && business.verification === "approved" && business.membership === "enabled" &&
                  business.orders.some((order) => order.status === "paid" && !order.fulfillment?.status) &&
                  <button type="button" className={inspectionSecondary} onClick={() => setDecision({ id: business.id, approveActivation: true, reason: "" })}>
                    Approve paid membership activation
                  </button>}
                {canDecideVerification && !membershipArea && (decisions[business.verification] || []).map((value) => <button type="button" className={inspectionSecondary} key={value} onClick={() => setDecision({ id: business.id, verification: value, reason: "" })}>Verification → {value}</button>)}
                {canManagePayments && !verificationArea && ["enabled", "suspended", "cancelled"].filter((value) => value !== business.membership).map((value) => <button type="button" className={inspectionSecondary} key={value} onClick={() => setDecision({ id: business.id, membership: value, reason: "" })}>Membership → {value}</button>)}
              </div>
              {(canDecideVerification || canManagePayments) && decision?.id === business.id && <form className="space-y-2" onSubmit={(event) => {
                event.preventDefault();
                process(async () => { await review(decision).unwrap(); setDecision(null); }, "Decision recorded.", business.id);
              }}>
                <label>Decision reason<input required maxLength={500} className={businessInput} value={decision.reason} onChange={(event) => setDecision({ ...decision, reason: event.target.value })} /></label>
                <button className={businessButton} disabled={reviewing}>Confirm {decision.approveActivation ? "activation" : decision.verification || decision.membership}</button>
              </form>}
              {feedback?.businessId === business.id && <p ref={feedbackElement} tabIndex={-1} role={feedback.type}
                className="rounded-lg border border-slate-300 bg-slate-50 p-3 dark:border-slate-600 dark:bg-slate-800">{feedback.text}</p>}
              {canManagePayments && <details className="group/accordion [&>summary]:min-h-11"><AccordionSummary>Payments and decision history</AccordionSummary>
                {business.orders.map((order) => <p className="break-all" key={order._id}>{order.productSnapshot.name} · {businessPrice(order.amountPaisas)} · {order.status} · {order.safepayTracker || order._id}</p>)}
                {business.history.map((entry) => <p key={entry._id}>{entry.action} · {new Date(entry.at).toLocaleString()} · {entry.reason} {entry.actor && `· ${entry.actor}`}</p>)}
              </details>}
            </article>
          ))}
          {!!data?.total && <div className={panel + " flex flex-wrap items-center justify-between gap-3 text-sm"}>
            <button type="button" className={inspectionSecondary} disabled={filters.page === 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous</button>
            <span>Page {filters.page}</span>
            <button type="button" className={inspectionSecondary} disabled={filters.page * 25 >= data.total} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next</button>
          </div>}
        </section>}
      </main>
    </Layout>
  );
}
