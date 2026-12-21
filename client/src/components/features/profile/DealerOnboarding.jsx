import { Link } from "react-router-dom";
import { businessMembershipApi } from "../../../redux/services/businessMembershipApi";

const labels = {
  not_started: "Not started", pending: "Pending", approved: "Approved", rejected: "Rejected",
  more_information_needed: "More information needed", suspended: "Suspended", revoked: "Revoked",
  none: "None", pending_payment: "Pending payment", pending_approval: "Pending Admin approval",
  active: "Active", expired: "Expired", cancelled: "Cancelled", setup_needed: "Setup needed", complete: "Complete",
};
const button = "inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-50";

export default function DealerOnboarding() {
  const { data, isLoading, isError, refetch } = businessMembershipApi.useMyBusinessMembershipQuery(undefined, {
    pollingInterval: 15000, refetchOnMountOrArgChange: true,
  });
  const state = data?.onboarding;
  return <section aria-label="Dealer onboarding" className="mb-5 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
    <header>
      <h2 className="text-lg font-semibold text-slate-950">Dealer account</h2>
      <p className="text-sm text-slate-600">Your dealer registration, business verification, paid membership and service setup have separate statuses.</p>
    </header>
    {isLoading && <p role="status">Loading dealer status…</p>}
    {isError && <button className={button} onClick={refetch}>Could not load dealer status. Retry</button>}
    {state && <>
      <dl className="grid gap-3 sm:grid-cols-3">
        {[["Business verification", state.verification], ["Membership", state.membership], ["Inspection service setup", state.inspectionSetup]].map(([label, value]) =>
          <div className="rounded-xl border border-slate-200 p-3" key={label}>
            <dt className="text-sm text-slate-600">{label}</dt><dd className="mt-1 font-semibold text-slate-950">{label === "Membership" && state.membershipLabel ? state.membershipLabel : labels[value] || value}</dd>
            <Link className={button + " mt-3"} to={label === "Inspection service setup" && data.eligibility?.inspections
              ? "/dealer/dashboard?tab=inspections" : "/dealer/dashboard?tab=membership"}>
              {label === "Business verification" ? "Review verification" : label === "Membership" ? "Manage membership" : "Review service setup"}
            </Link>
          </div>)}
      </dl>
      {state.paymentMessage && <p role="status" className="rounded-lg bg-primary-50 p-3 text-slate-900">{state.paymentMessage}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {[["auctions", "Online Vehicle Auctions", "auctions"], ["inspections", "Vehicle Inspections", "inspections"]].map(([key, title, tab]) => {
          const feature = state.features[key];
          return <article key={key} className="space-y-2 rounded-xl border border-slate-200 p-3">
            <h3 className="font-semibold">{title}</h3><p className="font-medium capitalize">{feature.state}</p>
            {feature.source === "legacy" && <p className="mt-2 text-sm text-slate-600">Access retained from an existing Admin-approved legacy permission. Business verification and inspection access are managed separately.</p>}
            {feature.reasons.length > 0 && <ul className="space-y-1 text-sm text-slate-600">{feature.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
            <Link className={button} to={feature.state === "active" ? `/dealer/dashboard?tab=${tab}` : state.next.url}>
              {feature.state === "active" ? `Manage ${key === "auctions" ? "auctions" : "inspections"}` : state.next.label}
            </Link>
          </article>;
        })}
      </div>
    </>}
  </section>;
}
