import { API_BASE_URL } from "../../redux/config";
import { getAccessToken } from "../../utils/tokenRefresh";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { businessMembershipApi } from "../../redux/services/businessMembershipApi";
import { InspectionBookingFinance, InspectionWithdrawals } from "./InspectionMarketplaceAdmin";
import { inspectionApi } from "../../redux/services/inspectionApi";
import AdminLayout from "../../components/features/admin/AdminLayout";
import {
  adminApi,
  useGetAllSubscriptionsQuery,
  useGetRecurringSubscriptionsMissingStripeIdQuery,
  useAdminUpdateSubscriptionMutation,
  useAdminCancelSubscriptionMutation,
  useGetAllSubscriptionPlansQuery,
  useCreateSubscriptionPlanMutation,
  useUpdateSubscriptionPlanMutation,
  useToggleSubscriptionPlanStatusMutation,
  useAdminGetAllDepositsQuery,
  useAdminProcessDepositMutation,
  useAdminGetAllRefundsQuery,
  useAdminProcessRefundMutation,
  useAdminGetAuditLogQuery,
} from "../../redux/services/adminApi";
import { Spinner } from "../../components/ui/Loading";
import { exportToCSV } from "../../utils/exportUtils";
import toast from "react-hot-toast";
import {
  FiCreditCard, FiCalendar, FiCheckCircle, FiXCircle, FiPlus,
  FiEdit2, FiTrash2, FiToggleLeft, FiToggleRight, FiDownload,
  FiDollarSign, FiSettings, FiFileText, FiSearch, FiArrowUp, FiArrowDown,
} from "react-icons/fi";
import SaleFeesSection from "../../components/features/admin/SaleFeesSection";
import FeaturedOrdersSection from "../../components/features/admin/FeaturedOrdersSection";
import WalletsSection from "../../components/features/admin/WalletsSection";
import { PageHeader, useConfirm, LoadError, pkDateTime, AdminTabs, adminField, adminButton, tabInAddress } from "../../components/features/admin/AdminUI";

const formatPrice = (p) => `PKR ${(p || 0).toLocaleString()}`;

export function SubscriptionPlansSettings() {
  const [parameters] = useSearchParams();
  const { data: plans = [], isLoading, isError, refetch } = useGetAllSubscriptionPlansQuery();
  const [create, { isLoading: creating }] = useCreateSubscriptionPlanMutation();
  const [update, { isLoading: updating }] = useUpdateSubscriptionPlanMutation();
  const [toggle] = useToggleSubscriptionPlanStatusMutation();
  const [draft, setDraft] = useState(null);
  const [message, setMessage] = useState("");
  const [page, setPage] = useState(1);
  const { data: rawMembers } = useGetAllSubscriptionsQuery({ page, limit: 25, ...(parameters.get("owner") && { owner: parameters.get("owner") }) });
  const { data: missingStripeReport, isLoading: missingStripeLoading, isError: missingStripeError } = useGetRecurringSubscriptionsMissingStripeIdQuery();
  const members = Array.isArray(rawMembers) ? rawMembers : rawMembers?.subscriptions || [];
  const [changeMember] = useAdminUpdateSubscriptionMutation();
  const [cancelMember] = useAdminCancelSubscriptionMutation();
  const perform = async action => { setMessage(""); try { await action(); setMessage("Changes saved."); } catch (error) { setMessage(error?.data?.message || "Could not save changes."); } };
  return <section className="space-y-5 rounded-xl border bg-white p-4 dark:bg-slate-900">
    <h2 className="text-xl font-semibold">Old listing packages</h2>
    <p className="text-sm text-slate-600 dark:text-slate-300">For existing holders only. These packages were priced in USD and are closed to new buyers. Sell Business plans in PKR instead.</p>
    {isLoading && <p role="status">Loading packages…</p>}
    {isError && <button type="button" onClick={refetch}>Retry loading packages</button>}
    {draft && <form key={draft._id || "new"} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2" onSubmit={event => {
      event.preventDefault(); const fields = new FormData(event.currentTarget);
      const body = { ...draft, name: fields.get("name"), displayName: fields.get("displayName"), description: fields.get("description"), features: fields.get("features").split("\n").filter(Boolean),
        allowedRoles: fields.getAll("allowedRoles"), isActive: fields.has("isActive"), visible: fields.has("visible"), isDefault: fields.has("isDefault"), requiresApproval: fields.has("requiresApproval") };
      for (const key of ["price", "duration", "maxListings", "boostCredits", "order", "minUserLevel"]) body[key] = Number(fields.get(key));
      perform(async () => { if (draft._id) await update({ planId: draft._id, ...body }).unwrap(); else await create(body).unwrap(); setDraft(null); });
    }}>
      <label>Package key<input name="name" required readOnly={Boolean(draft._id)} defaultValue={draft.name} className="block w-full rounded border p-2" /></label>
      <label>Display name<input name="displayName" required defaultValue={draft.displayName} className="block w-full rounded border p-2" /></label>
      {[["price", "Price (USD)", 0, "0.01"], ["duration", "Duration (days)", 1, 1], ["maxListings", "Listing allowance (-1 unlimited)", -1, 1], ["boostCredits", "Boost credits", 0, 1], ["order", "Display order", 0, 1], ["minUserLevel", "Minimum account level", 0, 1]].map(([key, label, min, step]) =>
        <label key={key}>{label}<input name={key} type="number" required min={min} step={step} defaultValue={draft[key] ?? 0} className="block w-full rounded border p-2" /></label>)}
      <label>Description<textarea name="description" defaultValue={draft.description} className="block w-full rounded border p-2" /></label>
      <label>Benefits, one per line<textarea name="features" defaultValue={draft.features?.join("\n")} className="block w-full rounded border p-2" /></label>
      <fieldset><legend>Available to</legend>{["all", "user", "dealer", "admin"].map(role => <label key={role} className="mr-3 inline-flex gap-1"><input name="allowedRoles" type="checkbox" value={role} defaultChecked={draft.allowedRoles?.includes(role)} />{role}</label>)}</fieldset>
      <div>{[["isActive", "Active"], ["visible", "Visible"], ["isDefault", "Default package"], ["requiresApproval", "Requires approval"]].map(([key, label]) => <label key={key} className="mr-3 inline-flex gap-1"><input name={key} type="checkbox" defaultChecked={draft[key]} />{label}</label>)}</div>
      <div className="flex gap-3"><button disabled={creating || updating} className="rounded border px-4 py-2">Save listing package</button><button type="button" onClick={() => setDraft(null)}>Cancel</button></div>
    </form>}
    {plans.map(plan => <article key={plan._id} className="flex flex-wrap items-center gap-3 border-t py-3"><span>{plan.displayName} · USD {plan.price} · {plan.duration} days · {plan.isActive ? "Active" : "Inactive"}</span>
      <button type="button" className="rounded border px-3 py-2" onClick={() => setDraft(plan)}>Edit package</button><button type="button" className="rounded border px-3 py-2" onClick={() => perform(() => toggle(plan._id).unwrap())}>{plan.isActive ? "Disable" : "Enable"} package</button></article>)}
    <details className="rounded-xl border border-slate-200 p-4">
      <summary className="cursor-pointer font-semibold">Existing listing subscriptions ({members.length} on this page)</summary>
      <p className="my-3 text-sm text-slate-600">These are legacy listing limits and credits. Business membership terms are managed in the Business memberships section above.</p>
      {members.map(member => <details key={member._id} className="border-t py-3"><summary className="cursor-pointer">{member.name} · {member.email} · {member.subscription?.plan} · {member.subscription?.isActive ? "Active" : "Inactive"}</summary>
      <form className="flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); const fields = new FormData(event.currentTarget); perform(() => changeMember({ userId: member._id, plan: fields.get("plan"), duration: Number(fields.get("duration")), isActive: true }).unwrap()); }}>
        <label>Listing package<select name="plan" defaultValue={member.subscription?.plan} className="block rounded border p-2">{plans.map(plan => <option key={plan._id} value={plan.name}>{plan.displayName}</option>)}</select></label>
        <label>Term (days)<input name="duration" type="number" min="1" max="730" defaultValue="30" required className="block w-24 rounded border p-2" /></label><button className="rounded border px-3 py-2">Update listing subscription</button>
        <button type="button" className="rounded border px-3 py-2" onClick={() => perform(() => cancelMember(member._id).unwrap())}>Suspend listing subscription</button>
        <Link className="underline" to={`/admin/dealers?tab=verification&owner=${member._id}`}>Business verification</Link>
      </form></details>)}
      <div className="mt-3 flex items-center gap-3"><button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous subscriptions</button><span>Page {page}</span><button type="button" disabled={members.length < 25} onClick={() => setPage(page + 1)}>Next subscriptions</button></div>
    </details>
    <details className="rounded-xl border border-amber-200 p-4">
      <summary className="cursor-pointer font-semibold">Recurring subscriptions needing Stripe review ({missingStripeReport?.total ?? "…"})</summary>
      <p className="my-2 text-sm text-slate-600">Read-only report. These legacy renewals are marked auto-renewing but have no stored Stripe subscription reference. Ask each owner to cancel in Stripe and verify the renewal state before changing the account.</p>
      {missingStripeLoading && <p role="status">Loading report…</p>}
      {missingStripeError && <p role="alert">Could not load the Stripe reference report.</p>}
      {missingStripeReport?.rows?.length === 0 && <p>No subscriptions need Stripe reference review.</p>}
      {missingStripeReport?.rows?.map((row) => <p className="border-t py-2 text-sm" key={row.id}>{row.name} · {row.email} · {row.plan} · Auto-renew is on</p>)}
    </details>
    {message && <p role="status">{message}</p>}
  </section>;
}

function InspectionPaymentReview({ id }) {
  const valid = /^[a-f0-9]{24}$/i.test(id || "");
  const { currentData: data, isFetching, isError } = inspectionApi.useInspectionAdminRecordsQuery({ q: id, limit: 10 }, { skip: !valid });
  if (!valid) return <p role="alert">Choose a valid inspection booking.</p>;
  if (isFetching && !data) return <p role="status">Loading inspection payment…</p>;
  const booking = data?.bookings.find(row => row._id === id);
  if (isError || !booking) return <p role="alert">Inspection payment record unavailable.</p>;
  return <InspectionBookingFinance booking={booking} />;
}

function UnifiedTransactions() {
  const [parameters] = useSearchParams();
  const [filters, setFilters] = useState({ page: 1, limit: 25, owner: parameters.get("owner") || "", needsActivation: parameters.get("needsActivation") || "" });
  const { data, isFetching, isError, refetch } = adminApi.useGetUnifiedTransactionsQuery(filters, { refetchOnMountOrArgChange: true, refetchOnFocus: true });
  const [saveSettings, { isLoading: saving }] = businessMembershipApi.useSaveBusinessPaymentSettingsMutation();
  const [message, setMessage] = useState("");
  return <section className="space-y-4">
    <h2 className="text-xl font-semibold">All transactions</h2>
    {parameters.get("booking") && <InspectionPaymentReview id={parameters.get("booking")} />}
    <p className="text-sm text-slate-600 dark:text-slate-300">Memberships, inspections, featured listings, legacy subscriptions and wallet records. Each row keeps its original currency and ledger reference.</p>
    {data?.pendingActivationCount > 0 && <div className="rounded-lg border p-4"><h3 className="font-semibold">Paid orders awaiting activation</h3><p>{data.pendingActivationCount} paid membership orders require fulfillment or business review.</p><button type="button" className={`mt-2 ${adminButton.secondary}`} onClick={() => setFilters({ page: 1, limit: 25, needsActivation: "true" })}>Review awaiting activation</button></div>}
    <form className="grid items-end gap-3 rounded-xl border border-gray-200 bg-white p-4 text-sm font-semibold sm:grid-cols-2 lg:grid-cols-4 dark:border-gray-700" onSubmit={event => { event.preventDefault(); setFilters({ ...Object.fromEntries(new FormData(event.currentTarget)), page: 1, limit: 25 }); }}>
      <label>Search payments<input name="search" placeholder="Name, email or reference" className={`mt-1 ${adminField}`} maxLength={100} /></label>
      <label>Transaction type<select name="type" className={`mt-1 ${adminField}`}><option value="">All types</option>{["business_membership", "auction_membership", "inspection_booking", "featured_listing", "auction_token_card", "wallet_deposit_card", "legacy_subscription", "legacy_credits", "wallet_ledger", "wallet_deposit", "wallet_refund", "auction_token", "auction_escrow"].map(type => <option key={type} value={type}>{type === "auction_escrow" ? "auction sale payment" : type.replaceAll("_", " ")}</option>)}</select></label>
      <label>Payment status<select name="status" className={`mt-1 ${adminField}`}><option value="">All statuses</option>{["draft", "awaiting_payment", "manual_review", "paid", "completed", "failed", "cancelled", "expired", "refunded", "disputed", "approved", "pending", "rejected"].map(status => <option key={status}>{status}</option>)}</select></label>
      <label>From (PKT)<input type="date" name="from" className={`mt-1 ${adminField}`} /></label><label>To (PKT)<input type="date" name="to" className={`mt-1 ${adminField}`} /></label>
      <label>Owner ID<input name="owner" defaultValue={filters.owner} pattern="[a-fA-F0-9]{24}" className={`mt-1 ${adminField}`} /></label>
      <button className={adminButton.primary}>Search transactions</button>
      <button type="button" className={adminButton.secondary} disabled={isFetching} onClick={refetch}>Refresh transactions</button>
    </form>
    {isFetching && <p role="status">Loading transactions…</p>}{isError && <p role="alert">Could not load transactions. <button type="button" onClick={refetch}>Retry transactions</button></p>}
    <div className="overflow-x-auto rounded-lg border bg-white dark:bg-slate-900"><table className="w-full min-w-[850px] text-left text-sm"><thead><tr>{["Account", "Purpose", "Amount", "Payment", "Fulfillment", "Reference", "Date", "Related record"].map(label => <th scope="col" key={label} className="p-3">{label}</th>)}</tr></thead><tbody>
      {data?.rows.map(row => <tr key={`${row.source}:${row.recordId}`} className="border-t"><td className="p-3">{row.account?.name || "Account unavailable"}<span className="block text-xs">{row.account?.email}</span></td><td className="p-3">{row.type.replace("escrow", "sale_payment").replaceAll("_", " ")}<span className="block text-xs">{row.productName}</span></td>
        <td className="p-3">{row.amountMinor == null ? "Not recorded" : `${row.currency} ${(row.amountMinor / 100).toLocaleString("en-PK", { minimumFractionDigits: 2 })}`}</td><td className="p-3">{row.status}{row.source === "legacy_subscription" && <span className="block text-xs">Historical legacy record</span>}</td><td className="p-3">{row.fulfillmentStatus || (row.type === "business_membership" && row.status === "paid" ? "Awaiting activation" : "—")}</td><td className="max-w-52 break-all p-3">{row.reference || row.recordId}</td><td className="p-3">{formatDate(row.createdAt)}</td>
        <td className="p-3">{row.owner && <div className="grid gap-2"><Link className="underline" to={`/admin/users/${row.owner}`}>Account</Link>{row.type === "business_membership" && <><Link className="underline" to={`/admin/dealers?tab=verification&owner=${row.owner}`}>Business</Link><Link className="underline" to={`/admin/settings?tab=memberships&view=members&owner=${row.owner}`}>Membership</Link></>}{row.type === "legacy_subscription" && <Link className="underline" to={`/admin/settings?tab=memberships&view=listing&owner=${row.owner}`}>Old listing package</Link>}</div>}{row.type === "inspection_booking" && <Link className="underline" to={`/admin/payments?booking=${row.target}`}>Review inspection payment</Link>}</td></tr>)}
    </tbody></table>{data?.rows.length === 0 && <p className="p-5">No matching transactions.</p>}</div>
    {data && <div className="flex items-center gap-3"><button type="button" className={adminButton.secondary} disabled={filters.page === 1 || isFetching} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous transactions</button><span>Page {filters.page} of {data.pagination.pages} · {data.pagination.total} records</span><button type="button" className={adminButton.secondary} disabled={filters.page >= data.pagination.pages || isFetching} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next transactions</button></div>}
    {data && <details className="rounded-lg border p-4"><summary className="cursor-pointer font-semibold">Membership checkout controls</summary><p className="my-3 text-sm">Gateway configuration: {data.checkoutAvailable ? "Available" : "Unavailable"}. Credentials remain on the server.</p><label className="flex gap-2"><input type="checkbox" checked={data.businessCheckoutEnabled} disabled={saving} onChange={async event => { try { await saveSettings({ enabled: event.target.checked }).unwrap(); await refetch(); setMessage("Checkout permission saved."); } catch (error) { setMessage(error?.data?.message || "Could not save checkout settings."); } }} />Allow new Business Membership Safepay checkouts</label><Link className="mt-3 block underline" to="/admin/settings?tab=general">Platform payment visibility and settings</Link></details>}
    {message && <p role="status">{message}</p>}
    <details className="rounded-lg border p-4"><summary className="cursor-pointer font-semibold">Financial totals and CSV exports</summary><div className="mt-4"><PaymentOrderExport /></div></details>
  </section>;
}

function PaymentOrderExport() {
  const [load, { isFetching }] = adminApi.useLazyGetPaymentOrderExportQuery();
  const [summary, setSummary] = useState(null);
  const download = async (event) => {
    event.preventDefault();
    const filters = Object.fromEntries(new FormData(event.currentTarget));
    const shouldExport = event.nativeEvent.submitter?.value === "export";
    setSummary(null);
    try {
      const { data, summary } = await load(filters).unwrap();
      setSummary(summary);
      if (!shouldExport) return;
      if (!data.length) return toast.error("No financial records match these filters.");
      const rows = data.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [
        key, typeof value === "string" && /^[\s=+@-]/.test(value) ? "'" + value : value,
      ])));
      const headers = [...new Set(rows.flatMap(Object.keys))];
      exportToCSV(rows, headers, "financial-records");
    } catch (error) {
      toast.error(error?.data?.message || "Unable to download payment orders.");
    }
  };
  return (
    <form onSubmit={download} className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border p-4">
      <label className="grid gap-1">From (PKT)<input className={adminField} type="date" name="from" required /></label>
      <label className="grid gap-1">To (PKT)<input className={adminField} type="date" name="to" required /></label>
      <label className="grid gap-1">Transaction type<select className={adminField} name="type">
        <option value="">All transaction types</option>
        {["featured_listing", "business_membership", "auction_membership", "inspection_booking", "auction_token_card", "wallet_deposit_card", "wallet_ledger",
          "wallet_deposit", "wallet_refund", "auction_token", "auction_escrow"].map((type) =>
          <option key={type} value={type}>{type === "auction_escrow" ? "auction sale payment" : type.replaceAll("_", " ")}</option>)}
      </select></label>
      <label className="grid gap-1">Payment method<select className={adminField} name="method">
        <option value="">All payment methods</option>
        {["safepay", "jazzcash", "easypaisa", "bank_transfer", "stripe", "cash_office", "other"].map((method) =>
          <option key={method} value={method}>{method.replaceAll("_", " ")}</option>)}
      </select></label>
      <label className="grid gap-1">User or business owner ID<input className={adminField} name="owner" pattern="[0-9a-fA-F]{24}" /></label>
      <label className="grid gap-1">Exact transaction reference<input className={adminField} name="reference" maxLength={128} /></label>
      <label className="grid gap-1">Status<select className={adminField} name="status">
        <option value="">All statuses</option>
        {["draft", "awaiting_payment", "manual_review", "pending", "approved", "rejected", "paid", "verified",
          "completed", "processed", "failed", "cancelled", "expired", "in_escrow", "released", "refunded", "disputed", "penalized"].map((status) => (
          <option key={status} value={status}>{status === "in_escrow" ? "sale paid, not released" : status.replaceAll("_", " ")}</option>
        ))}
      </select></label>
      <button type="submit" className={adminButton.secondary} disabled={isFetching}>View financial totals</button>
      <button type="submit" value="export" className={adminButton.secondary} disabled={isFetching}>Export financial records CSV</button>
      {summary && <div className="w-full space-y-1">
        <p className="font-semibold">Payment order totals for the selected dates and status</p>
        <dl className="grid gap-2 sm:grid-cols-2">
          {Object.entries({
            verifiedGrossPaisas: "Verified gross receipts", fullRefundsPaisas: "Full payment refunds",
            externalRefundsPaisas: "Verified external refunds",
            pendingPaisas: "Pending order value", inspectionCommissionPaisas: "Inspection commission",
            recordedPayoutsPaisas: "Recorded provider payouts", outstandingProviderPaisas: "Unpaid provider portion",
          }).map(([field, label]) => <div key={field}><dt>{label}</dt><dd>{formatPrice(summary[field] / 100)}</dd></div>)}
        </dl>
        <p>{summary.ordersWithFailedAttempts} orders with failed attempts. {summary.ordersRequiringReconciliation} orders with partial refunds or disputes to reconcile.</p>
      </div>}
    </form>
  );
}
const formatDate = (d) => d ? pkDateTime(d) : "N/A";

const statusBadge = (status) => {
  const map = {
    pending: "bg-yellow-100 text-yellow-800",
    approved: "bg-green-100 text-green-800",
    rejected: "bg-red-100 text-red-800",
    processed: "bg-[#EEEDFE] text-[#0B1736]",
    completed: "bg-green-100 text-green-800",
    failed: "bg-red-100 text-red-800",
    verified: "bg-green-100 text-green-800",
    refunded: "bg-slate-100 text-slate-600",
  };
  return map[status] || "bg-gray-100 text-gray-800";
};

const txnTypeLabels = {
  token_deposit: "Token Deposit", token_refund: "Token Refund",
  escrow_payment: "Sale Payment", escrow_release: "Sale Payment Released", escrow_refund: "Sale Payment Refund",
  platform_fee: "Platform Fee", deposit: "Deposit", bid_hold: "Bid Hold", bid_refund: "Bid Refund",
  withdrawal: "Withdrawal", refund: "Refund", admin_credit: "Admin Credit", admin_debit: "Admin Debit",
  security_deposit: "Security Deposit", security_deposit_return: "Security Deposit Returned", buyer_fee: "Buyer Fee", buyer_fee_refund: "Buyer Fee Returned",
  unpaid_win_penalty: "Unpaid Win Penalty", penalty_reversal: "Penalty Reversed", dealer_compensation: "Dealer Compensation",
};

const mainTabs = [
  { id: "payments", label: "All transactions" },
  { id: "wallets", label: "Wallets" },
  { id: "deposits", label: "Deposits" },
  { id: "refunds", label: "Refunds" },
  { id: "fees-user", label: "Normal User fees" },
  { id: "fees-dealer", label: "Dealer fees" },
  { id: "audit", label: "Wallet records" },
  { id: "provider-withdrawals", label: "Provider withdrawals" },
  { id: "receipts", label: "Receipts to check" },
  { id: "featured", label: "Featured Packages" },
  { id: "featured-orders", label: "Featured Orders" },
];

const receiptNames = { featured_listing: "Featured listing", business_membership: "Business Membership", inspection_booking: "Vehicle inspection" };
const manualNames = { jazzcash: "JazzCash", easypaisa: "Easypaisa", bank_transfer: "Bank Transfer" };
const receiptStates = [["manual_review", "To check"], ["paid", "Confirmed"], ["rejected", "Rejected"], ["refunded", "Refunded"], ["", "All"]];

/** Receipts from every paid service. Nothing is activated until an authorised Admin confirms the money here. */
function ManualPayments() {
  const [filter, setFilter] = useState({ status: "manual_review", page: 1 });
  const { data, isFetching, error, refetch } = adminApi.useGetManualPaymentsQuery(filter, { refetchOnMountOrArgChange: true });
  const [review, { isLoading }] = adminApi.useReviewManualPaymentMutation();
  const [ask, dialog] = useConfirm();
  const openReceipt = async (id) => {
    const tab = window.open("", "_blank");
    try {
      const token = getAccessToken();
      const response = await fetch(`${API_BASE_URL}/billing/admin/manual-payments/${id}/receipt`, { credentials: "include", headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!response.ok) throw new Error();
      const url = URL.createObjectURL(await response.blob());
      if (tab) tab.location.href = url; else window.location.assign(url);
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch { tab?.close(); toast.error("Could not open the receipt."); }
  };
  const decide = async (order, action) => {
    const approve = action === "approve", first = order.manualPayment.received;
    const reason = await ask({ title: approve ? first ? "Approve this payment?" : "Did the money arrive?" : "Reject this payment?", danger: !approve,
      message: approve ? `Check your ${manualNames[order.manualPayment.method]} account first. ${first ? `${first.name || "A staff member"} recorded this payment. ${receiptNames[order.type]} starts as soon as you approve.` : "Nothing starts yet: another staff member must check and approve it."}` : "The customer sees your reason and can send a new receipt.",
      input: { label: approve ? "Note for the record" : "Reason for the customer", min: 3 }, confirmText: approve ? first ? "Approve" : "Money received" : "Reject" });
    if (!reason) return;
    try {
      const result = await review({ id: order._id, action, reason }).unwrap();
      toast.success((result?.data ?? result)?.waitsForSecondPerson ? "Recorded. Another staff member must approve it." : approve ? "Payment approved." : "Payment rejected.");
    }
    catch (failure) { toast.error(failure?.data?.message || "Could not save the decision."); }
  };
  return <section className="space-y-4">{dialog}
    <p className="text-sm text-slate-600 dark:text-slate-300">JazzCash, Easypaisa and bank receipts for Featured Listings, Business Membership and inspections. Every payment needs two staff members: one records it, another one approves it. Auction tokens and wallet deposits are checked under Deposits and Auction Management.</p>
    <div className="flex flex-wrap gap-2">{receiptStates.map(([id, label]) => <button key={label} type="button" aria-pressed={filter.status === id} className={filter.status === id ? adminButton.primary : adminButton.secondary} onClick={() => setFilter({ status: id, page: 1 })}>{label}</button>)}</div>
    {error && <LoadError error={error} what="the receipts" onRetry={refetch} />}
    {isFetching && !data && <p role="status">Loading receipts…</p>}
    {data && !data.orders.length && <p className="rounded-xl border bg-white p-6 text-center text-sm">{filter.status === "manual_review" ? "No receipts are waiting for a check." : "No receipts found."}</p>}
    <ul className="space-y-3">{data?.orders.map((order) => <li key={order._id} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="font-semibold">{receiptNames[order.type]} · {order.productSnapshot?.name || order.productSnapshot?.serviceName}</p>
        <p className="break-all">{order.buyer?.name || "Customer unavailable"} · {order.buyer?.email}</p></div>
        <strong className="text-lg tabular-nums">PKR {(order.amountPaisas / 100).toLocaleString("en-PK")}</strong></div>
      <p>{manualNames[order.manualPayment.method]} · Transaction <strong className="break-all">{order.manualPayment.reference}</strong> · {formatDate(order.manualPayment.submittedAt)}</p>
      {order.manualPayment.received && <p>Recorded by {order.manualPayment.received.name || "staff"} on {formatDate(order.manualPayment.received.at)}: {order.manualPayment.received.note}</p>}
      {order.manualPayment.reviewedAt && <p>{order.status === "rejected" ? "Rejected" : "Approved"} by {order.manualPayment.reviewedBy?.name || "staff"}: {order.manualPayment.reason}</p>}
      {order.status === "paid" && order.fulfillment?.status !== "active" && <p className="font-semibold">Paid, but not started yet. Open the {receiptNames[order.type]} record.</p>}
      <div className="flex flex-wrap gap-2"><button type="button" className={adminButton.secondary} onClick={() => openReceipt(order._id)}>Open receipt</button>
        {order.status === "manual_review" && <><button type="button" className={adminButton.primary} disabled={isLoading} onClick={() => decide(order, "approve")}>{order.manualPayment.received ? "Approve payment" : "Record payment"}</button>
          <button type="button" className={adminButton.secondary} disabled={isLoading} onClick={() => decide(order, "reject")}>Reject</button></>}</div>
    </li>)}</ul>
    {data?.total > 25 && <div className="flex items-center gap-3"><button type="button" className={adminButton.secondary} disabled={filter.page === 1} onClick={() => setFilter({ ...filter, page: filter.page - 1 })}>Previous</button><span>Page {filter.page}</span><button type="button" className={adminButton.secondary} disabled={filter.page * 25 >= data.total} onClick={() => setFilter({ ...filter, page: filter.page + 1 })}>Next</button></div>}
  </section>;
}

const Payments = () => {
  const [parameters] = useSearchParams();
  const [activeTab, setActiveTab] = useState(parameters.get("tab") || "payments");

  // ── Deposit State ──
  const [depositFilter, setDepositFilter] = useState("all");

  // ── Refund State ──
  const [refundFilter, setRefundFilter] = useState("all");
  const [showRefundActionModal, setShowRefundActionModal] = useState(null);
  const [refundActionData, setRefundActionData] = useState({ action: "", adminNotes: "", paymentMethod: "", paymentReference: "" });

  // ── Audit State ──
  const [auditPage, setAuditPage] = useState(1);
  const [auditTypeFilter, setAuditTypeFilter] = useState("all");

  // ── Deposit Queries ──
  const { data: depositsData, isLoading: depositsLoading, isError: depositsFailed, error: depositsError, refetch: refetchDeposits } = useAdminGetAllDepositsQuery({ status: depositFilter === "all" ? undefined : depositFilter });
  const [processDeposit] = useAdminProcessDepositMutation();

  // ── Refund Queries ──
  const { data: refundsData, isLoading: refundsLoading, isError: refundsFailed, error: refundsError, refetch: refetchRefunds } = useAdminGetAllRefundsQuery({ status: refundFilter === "all" ? undefined : refundFilter });
  const [processRefund] = useAdminProcessRefundMutation();

  // ── Audit Queries ──
  const { data: auditData, isLoading: auditLoading, isError: auditFailed, error: auditError, refetch: refetchAudit } = useAdminGetAuditLogQuery({ page: auditPage, limit: 50, type: auditTypeFilter === "all" ? undefined : auditTypeFilter });

  const deposits = depositsData || [];
  const refunds = refundsData?.data || [];
  const refundSummary = refundsData?.summary;
  const auditTransactions = auditData?.transactions || [];
  const auditPagination = auditData?.pagination || {};

  const [ask, dialog] = useConfirm();

  // ── Handlers ──

  const handleDepositAction = async (id, action, rejectionReason = "") => {
    const approve = action === "approve";
    const answer = await ask({ title: approve ? "Approve this deposit?" : "Reject this deposit?", danger: !approve,
      message: approve ? "Check the bank or cash record first. Two staff members must confirm before the money is added, or one if the amount is below the approval limit." : "No money is added to the wallet.",
      ...(approve || rejectionReason ? {} : { input: { label: "Reason for the customer", min: 5 } }), confirmText: approve ? "Approve" : "Reject" });
    if (!answer) return;
    if (!approve && !rejectionReason) rejectionReason = answer;
    try {
      const result = await processDeposit({ id, action, rejectionReason }).unwrap();
      toast.success(result.message || "Deposit updated");
      refetchDeposits();
    } catch (err) { toast.error(err?.data?.message || "Failed"); }
  };

  const handleRefundAction = async () => {
    if (!showRefundActionModal || !refundActionData.action) return;
    try {
      await processRefund({ id: showRefundActionModal, ...refundActionData }).unwrap();
      toast.success(`Refund ${{ process: "processed", delay: "marked as delayed" }[refundActionData.action] || `${refundActionData.action}d`}`);
      setShowRefundActionModal(null);
      setRefundActionData({ action: "", adminNotes: "", paymentMethod: "", paymentReference: "" });
      refetchRefunds();
    } catch (err) { toast.error(err?.data?.message || "Failed"); }
  };

  return (
    <AdminLayout>
      <div>
        {dialog}
        <PageHeader title="Payments" description="All money in one place: memberships, inspections, auctions, wallets and refunds" />

        <AdminTabs label="Payment sections" tabs={mainTabs} value={activeTab} onChange={(tab) => { setActiveTab(tab); tabInAddress(tab, "payments"); }} />

        {/* ═══════════════════════ WALLETS ═══════════════════════ */}
        {activeTab === "featured" && <Link className="underline" to="/admin/settings?tab=memberships&view=featured">Manage featured packages in Plans & Memberships</Link>}
        {activeTab === "featured-orders" && <FeaturedOrdersSection />}
        {activeTab === "receipts" && <ManualPayments />}
        {activeTab === "payments" && <UnifiedTransactions key={parameters.toString()} />}
        {activeTab === "fees-user" && <SaleFeesSection key="normal_user" accountType="normal_user" />}
        {activeTab === "fees-dealer" && <SaleFeesSection key="dealer" accountType="dealer" />}
        {activeTab === "provider-withdrawals" && <InspectionWithdrawals />}
        {activeTab === "payments" && <div className="my-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
          <Link className="underline" to="/admin/settings?tab=memberships&view=members">Manage Business Membership</Link>
          <Link className="underline" to="/admin/settings?tab=memberships&view=auction">Manage legacy auction access</Link>
        </div>}
        {activeTab === "deposits" && depositsFailed && <LoadError error={depositsError} what="the deposits" onRetry={refetchDeposits} />}
        {activeTab === "refunds" && refundsFailed && <LoadError error={refundsError} what="the refunds" onRetry={refetchRefunds} />}
        {activeTab === "audit" && auditFailed && <LoadError error={auditError} what="the wallet records" onRetry={refetchAudit} />}
        {activeTab === "wallets" && <WalletsSection />}

        {/* ═══════════════════════ DEPOSITS ═══════════════════════ */}
        {activeTab === "deposits" && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4 flex items-center gap-4">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Filter:</label>
              {["all", "pending", "approved", "rejected"].map((s) => (
                <button key={s} onClick={() => setDepositFilter(s)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${depositFilter === s ? "bg-primary-500 text-white" : "bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300"}`}>
                  {s === "all" ? "All" : s.charAt(0).toUpperCase() + s.slice(1)}
                </button>
              ))}
            </div>
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700">
              {depositsLoading ? (
                <div className="flex justify-center items-center h-64"><Spinner fullScreen={false} /></div>
              ) : deposits.length === 0 ? (
                <div className="p-12 text-center"><p className="text-gray-500">No deposits found</p></div>
              ) : (
                <div className="overflow-x-auto admin-table-scroll">
                  <table className="w-full min-w-[760px]">
                    <thead className="bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700">
                      <tr>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">User</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Amount</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Method</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Transaction ID</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Status</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Date</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                      {deposits.map((dep) => (
                        <tr key={dep._id} className="hover:bg-gray-50 dark:hover:bg-gray-700">
                          <td className="px-6 py-4">
                            <p className="text-sm font-medium text-gray-900 dark:text-white">{dep.user?.name}</p>
                            <p className="text-xs text-gray-500">{dep.user?.email}</p>
                          </td>
                          <td className="px-6 py-4 text-sm font-bold text-gray-900 dark:text-white">{formatPrice(dep.amount)}</td>
                          <td className="px-6 py-4 text-sm text-gray-600 dark:text-gray-400 capitalize">{dep.method?.replace("_", " ")}</td>
                          <td className="px-6 py-4 text-xs text-gray-500 font-mono">{dep.transactionId || "—"}{dep.receiptUrl && <a href={dep.receiptUrl} target="_blank" rel="noreferrer" className="mt-1 block font-sans font-semibold underline">Open receipt</a>}</td>
                          <td className="px-6 py-4">
                            <span className={`px-2 py-1 rounded-full text-xs font-semibold ${statusBadge(dep.status)}`}>{dep.status}</span>
                            {dep.status === "pending" && dep.firstApproval?.name && <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">Confirmed by {dep.firstApproval.name}. A second staff member must confirm it.</p>}
                          </td>
                          <td className="px-6 py-4 text-xs text-gray-500">{formatDate(dep.createdAt)}</td>
                          <td className="px-6 py-4">
                            {dep.status === "pending" && (
                              <div className="flex gap-1">
                                <button onClick={() => handleDepositAction(dep._id, "approve")}
                                  className="px-2 py-1 text-xs bg-green-100 text-green-700 rounded hover:bg-green-200 font-medium">
                                  <FiCheckCircle className="inline mr-1" size={12} />Approve
                                </button>
                                <button onClick={() => handleDepositAction(dep._id, "reject")}
                                  className="px-2 py-1 text-xs bg-red-100 text-red-700 rounded hover:bg-red-200 font-medium">
                                  <FiXCircle className="inline mr-1" size={12} />Reject
                                </button>
                              </div>
                            )}
                            {dep.status !== "pending" && (
                              <span className="text-xs text-gray-400">
                                {dep.processedBy?.name ? `by ${dep.processedBy.name}` : ""}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ═══════════════════════ REFUNDS ═══════════════════════ */}
        {activeTab === "refunds" && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4 flex flex-wrap items-center gap-2">
              <p className="w-full text-sm text-gray-700 dark:text-gray-300">Target: complete every eligible refund within {refundSummary?.targetHours ?? 48} hours of the request.
                {refundSummary && <strong className={refundSummary.overdue ? "text-red-600" : ""}> {refundSummary.open} open, {refundSummary.overdue} past the target.</strong>} Outbid, rejected, withdrawn and cancelled auction money returns to the wallet at once and is listed under Wallet records as Bid Refund.</p>
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Filter:</label>
              {["all", "pending", "approved", "overdue", "failed", "rejected", "processed"].map((s) => (
                <button key={s} onClick={() => setRefundFilter(s)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${refundFilter === s ? "bg-primary-500 text-white" : "bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300"}`}>
                  {s === "all" ? "All" : s.charAt(0).toUpperCase() + s.slice(1)}
                </button>
              ))}
            </div>
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700">
              {refundsLoading ? (
                <div className="flex justify-center items-center h-64"><Spinner fullScreen={false} /></div>
              ) : refunds.length === 0 ? (
                <div className="p-12 text-center"><p className="text-gray-500">No refund requests</p></div>
              ) : (
                <div className="overflow-x-auto admin-table-scroll">
                  <table className="w-full min-w-[760px]">
                    <thead className="bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700">
                      <tr>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">User</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Amount</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Type</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Fee</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Net Refund</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Status</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Date</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                      {refunds.map((ref) => (
                        <tr key={ref._id} className="hover:bg-gray-50 dark:hover:bg-gray-700">
                          <td className="px-6 py-4">
                            <p className="text-sm font-medium text-gray-900 dark:text-white">{ref.user?.name}</p>
                            <p className="text-xs text-gray-500">{ref.user?.email}</p>
                          </td>
                          <td className="px-6 py-4 text-sm font-bold text-gray-900 dark:text-white">{formatPrice(ref.amount)}</td>
                          <td className="px-6 py-4 text-xs text-gray-600 dark:text-gray-400 capitalize">{ref.type?.replace("_", " ")}</td>
                          <td className="px-6 py-4 text-xs text-red-500">{formatPrice(ref.platformFee)} ({ref.platformFeePercent}%)</td>
                          <td className="px-6 py-4 text-sm font-semibold text-emerald-600">{formatPrice(ref.netRefund)}</td>
                          <td className="px-6 py-4">
                            <span className={`px-2 py-1 rounded-full text-xs font-semibold ${statusBadge(ref.status)}`}>{ref.status}</span>
                            {ref.overdue && <span className="ml-1 rounded-full bg-red-600 px-2 py-1 text-xs font-semibold text-white">Past 48 hours</span>}
                            {ref.delayedAt && ["pending", "approved"].includes(ref.status) && <p className="mt-1 max-w-48 text-xs text-amber-800 dark:text-amber-300">Delayed: {ref.delayNote}</p>}
                            {ref.lastFailure && !["processed", "rejected"].includes(ref.status) && <p className="mt-1 max-w-48 text-xs text-red-600">Failed {ref.failedAttempts}×: {ref.lastFailure} Try again.</p>}
                          </td>
                          <td className="px-6 py-4 text-xs text-gray-500">{formatDate(ref.createdAt)}
                            {["pending", "approved"].includes(ref.status) && <p className="font-medium">Complete by {formatDate(ref.dueAt)}</p>}
                            {ref.history?.map((step, index) => <p key={index}>{formatDate(step.at)}: {step.status}{step.by?.name ? ` by ${step.by.name}` : ""}{step.note && step.status !== "failed" ? ` (${step.note})` : ""}</p>)}</td>
                          <td className="px-6 py-4">
                            {ref.status === "pending" && (
                              <div className="flex gap-1">
                                <button onClick={() => { setShowRefundActionModal(ref._id); setRefundActionData({ action: "approve", adminNotes: "", paymentMethod: "", paymentReference: "" }); }}
                                  className="px-2 py-1 text-xs bg-green-100 text-green-700 rounded hover:bg-green-200 font-medium">Approve</button>
                                <button onClick={() => { setShowRefundActionModal(ref._id); setRefundActionData({ action: "reject", adminNotes: "", paymentMethod: "", paymentReference: "" }); }}
                                  className="px-2 py-1 text-xs bg-red-100 text-red-700 rounded hover:bg-red-200 font-medium">Reject</button>
                              </div>
                            )}
                            {ref.status === "approved" && (
                              <button onClick={() => { setShowRefundActionModal(ref._id); setRefundActionData({ action: "process", adminNotes: "", paymentMethod: "", paymentReference: "" }); }}
                                className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-[#0B1736] hover:bg-[#EEEDFE]">Process Payment</button>
                            )}
                            {["pending", "approved"].includes(ref.status) && (
                              <button onClick={() => { setShowRefundActionModal(ref._id); setRefundActionData({ action: "delay", adminNotes: "", paymentMethod: "", paymentReference: "" }); }}
                                className="mt-1 px-2 py-1 text-xs bg-amber-100 text-amber-900 rounded hover:bg-amber-200 font-medium">Mark delayed</button>
                            )}
                            {!["pending", "approved"].includes(ref.status) && ref.processedBy?.name && (
                              <span className="text-xs text-gray-400">by {ref.processedBy.name}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Refund Action Modal */}
            {showRefundActionModal && (
              <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4">
                <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-md w-full p-6">
                  <h3 className="text-lg font-semibold mb-4 capitalize dark:text-white">{refundActionData.action} Refund Request</h3>
                  <div className="space-y-4">
                    {refundActionData.action === "process" && (
                      <>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Payment Method</label>
                          <select aria-label="Payment Method" value={refundActionData.paymentMethod}
                            onChange={(e) => setRefundActionData({ ...refundActionData, paymentMethod: e.target.value })}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white">
                            <option value="">Select method</option>
                            <option value="jazzcash">JazzCash</option>
                            <option value="easypaisa">EasyPaisa</option>
                            <option value="bank_transfer">Bank Transfer</option>
                            <option value="cash">Cash</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Payment Reference</label>
                          <input aria-label="Payment Reference" value={refundActionData.paymentReference}
                            onChange={(e) => setRefundActionData({ ...refundActionData, paymentReference: e.target.value })}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white"
                            placeholder="Transaction ID / Reference (needed unless paid in cash)" />
                        </div>
                      </>
                    )}
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Admin Notes</label>
                      <textarea aria-label="Admin Notes" rows="2" value={refundActionData.adminNotes}
                        onChange={(e) => setRefundActionData({ ...refundActionData, adminNotes: e.target.value })}
                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white"
                        placeholder={refundActionData.action === "delay" ? "What is causing the delay? The customer sees this." : "Optional notes"} />
                    </div>
                    <div className="flex gap-3 justify-end pt-2">
                      <button onClick={() => setShowRefundActionModal(null)}
                        className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 dark:border-gray-600 dark:hover:bg-gray-700 dark:text-gray-300">Cancel</button>
                      <button onClick={handleRefundAction}
                        className="px-4 py-2 bg-primary-500 text-white rounded-lg hover:opacity-90">Confirm</button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ═══════════════════════ AUDIT LOG ═══════════════════════ */}
        {activeTab === "audit" && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4 flex flex-wrap items-center gap-4">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Type:</label>
              <select aria-label="Type" value={auditTypeFilter} onChange={(e) => { setAuditTypeFilter(e.target.value); setAuditPage(1); }}
                className="border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-1.5 text-sm dark:bg-gray-700 dark:text-white">
                <option value="all">All Types</option>
                {Object.entries(txnTypeLabels).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
              <span className="text-xs text-gray-500 ml-auto">{auditPagination.total || 0} total transactions</span>
            </div>
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700">
              {auditLoading ? (
                <div className="flex justify-center items-center h-64"><Spinner fullScreen={false} /></div>
              ) : auditTransactions.length === 0 ? (
                <div className="p-12 text-center"><p className="text-gray-500">No transactions found</p></div>
              ) : (
                <div className="overflow-x-auto admin-table-scroll">
                  <table className="w-full min-w-[760px]">
                    <thead className="bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700">
                      <tr>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Date</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">User</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Type</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Description</th>
                        <th scope="col" className="px-6 py-3 text-right text-xs font-semibold text-gray-700 dark:text-gray-300">Amount</th>
                        <th scope="col" className="px-6 py-3 text-right text-xs font-semibold text-gray-700 dark:text-gray-300">Balance</th>
                        <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                      {auditTransactions.map((txn) => (
                        <tr key={txn._id} className="hover:bg-gray-50 dark:hover:bg-gray-700">
                          <td className="px-6 py-3 text-xs text-gray-500 whitespace-nowrap">{formatDate(txn.createdAt)}</td>
                          <td className="px-6 py-3">
                            <p className="text-sm font-medium text-gray-900 dark:text-white">{txn.user?.name || "—"}</p>
                            <p className="text-xs text-gray-500">{txn.user?.email || ""}</p>
                          </td>
                          <td className="px-6 py-3">
                            <span className={`px-2 py-1 rounded-full text-xs font-medium ${txn.amount >= 0 ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}>
                              {txnTypeLabels[txn.type] || txn.type}
                            </span>
                          </td>
                          <td className="px-6 py-3 text-xs text-gray-600 dark:text-gray-400 max-w-xs truncate">{txn.description}</td>
                          <td className={`px-6 py-3 text-right text-sm font-semibold ${txn.amount >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                            {txn.amount >= 0 ? "+" : ""}PKR {Math.abs(txn.amount).toLocaleString()}
                          </td>
                          <td className="px-6 py-3 text-right text-sm font-medium text-gray-900 dark:text-white">{formatPrice(txn.balance)}</td>
                          <td className="px-6 py-3">
                            <span className={`px-2 py-1 rounded-full text-xs font-medium ${statusBadge(txn.status)}`}>{txn.status}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {auditPagination.total > 50 && (
                <div className="flex justify-center gap-2 py-4 border-t border-gray-200 dark:border-gray-700">
                  <button onClick={() => setAuditPage(Math.max(1, auditPage - 1))} disabled={auditPage === 1}
                    className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg disabled:opacity-50 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300">Previous</button>
                  <span className="px-3 py-1.5 text-sm text-gray-600 dark:text-gray-400">Page {auditPage} of {Math.ceil(auditPagination.total / 50)}</span>
                  <button onClick={() => setAuditPage(auditPage + 1)} disabled={auditPage >= Math.ceil(auditPagination.total / 50)}
                    className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg disabled:opacity-50 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300">Next</button>
                </div>
              )}
            </div>
          </div>
        )}

      </div>
    </AdminLayout>
  );
};

export default Payments;
