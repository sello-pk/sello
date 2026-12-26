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
  useAdminGetAllWalletsQuery,
  useAdminUpdateWalletBalanceMutation,
  useAdminGetAllDepositsQuery,
  useAdminProcessDepositMutation,
  useAdminGetAllRefundsQuery,
  useAdminProcessRefundMutation,
  useAdminGetPlatformSettingsQuery,
  useAdminUpdatePlatformSettingsMutation,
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
    {data?.pendingActivationCount > 0 && <div className="rounded-lg border p-4"><h3 className="font-semibold">Paid orders awaiting activation</h3><p>{data.pendingActivationCount} paid membership orders require fulfillment or business review.</p><button type="button" className="mt-2 rounded border px-3 py-2" onClick={() => setFilters({ page: 1, limit: 25, needsActivation: "true" })}>Review awaiting activation</button></div>}
    <form className="flex flex-wrap items-end gap-3 rounded-lg border p-4" onSubmit={event => { event.preventDefault(); setFilters({ ...Object.fromEntries(new FormData(event.currentTarget)), page: 1, limit: 25 }); }}>
      <label>Search payments<input name="search" placeholder="Name, email or reference" className="block rounded border p-2" maxLength={100} /></label>
      <label>Transaction type<select name="type" className="block rounded border p-2"><option value="">All types</option>{["business_membership", "auction_membership", "inspection_booking", "featured_listing", "legacy_subscription", "legacy_credits", "wallet_ledger", "wallet_deposit", "wallet_refund", "auction_token", "auction_escrow"].map(type => <option key={type} value={type}>{type.replaceAll("_", " ")}</option>)}</select></label>
      <label>Payment status<select name="status" className="block rounded border p-2"><option value="">All statuses</option>{["draft", "awaiting_payment", "manual_review", "paid", "completed", "failed", "cancelled", "expired", "refunded", "disputed", "approved", "pending", "rejected"].map(status => <option key={status}>{status}</option>)}</select></label>
      <label>From (PKT)<input type="date" name="from" className="block rounded border p-2" /></label><label>To (PKT)<input type="date" name="to" className="block rounded border p-2" /></label>
      <label>Owner ID<input name="owner" defaultValue={filters.owner} pattern="[a-fA-F0-9]{24}" className="block rounded border p-2" /></label>
      <button className="rounded-lg bg-[#050B20] px-4 py-3 text-white">Search transactions</button>
      <button type="button" className="rounded-lg border px-4 py-3" disabled={isFetching} onClick={refetch}>Refresh transactions</button>
    </form>
    {isFetching && <p role="status">Loading transactions…</p>}{isError && <p role="alert">Could not load transactions. <button type="button" onClick={refetch}>Retry transactions</button></p>}
    <div className="overflow-x-auto rounded-lg border bg-white dark:bg-slate-900"><table className="w-full min-w-[850px] text-left text-sm"><thead><tr>{["Account", "Purpose", "Amount", "Payment", "Fulfillment", "Reference", "Date", "Related record"].map(label => <th key={label} className="p-3">{label}</th>)}</tr></thead><tbody>
      {data?.rows.map(row => <tr key={`${row.source}:${row.recordId}`} className="border-t"><td className="p-3">{row.account?.name || "Account unavailable"}<span className="block text-xs">{row.account?.email}</span></td><td className="p-3">{row.type.replaceAll("_", " ")}<span className="block text-xs">{row.productName}</span></td>
        <td className="p-3">{row.amountMinor == null ? "Not recorded" : `${row.currency} ${(row.amountMinor / 100).toLocaleString("en-PK", { minimumFractionDigits: 2 })}`}</td><td className="p-3">{row.status}{row.source === "legacy_subscription" && <span className="block text-xs">Historical legacy record</span>}</td><td className="p-3">{row.fulfillmentStatus || (row.type === "business_membership" && row.status === "paid" ? "Awaiting activation" : "—")}</td><td className="max-w-52 break-all p-3">{row.reference || row.recordId}</td><td className="p-3">{formatDate(row.createdAt)}</td>
        <td className="p-3">{row.owner && <div className="grid gap-2"><Link className="underline" to={`/admin/users/${row.owner}`}>Account</Link>{row.type === "business_membership" && <><Link className="underline" to={`/admin/dealers?tab=verification&owner=${row.owner}`}>Business</Link><Link className="underline" to={`/admin/settings?tab=memberships&view=members&owner=${row.owner}`}>Membership</Link></>}{row.type === "legacy_subscription" && <Link className="underline" to={`/admin/settings?tab=memberships&view=listing&owner=${row.owner}`}>Old listing package</Link>}</div>}{row.type === "inspection_booking" && <Link className="underline" to={`/admin/payments?booking=${row.target}`}>Review inspection payment</Link>}</td></tr>)}
    </tbody></table>{data?.rows.length === 0 && <p className="p-5">No matching transactions.</p>}</div>
    {data && <div className="flex items-center gap-3"><button type="button" disabled={filters.page === 1 || isFetching} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous transactions</button><span>Page {filters.page} of {data.pagination.pages} · {data.pagination.total} records</span><button type="button" disabled={filters.page >= data.pagination.pages || isFetching} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next transactions</button></div>}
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
      <label className="grid gap-1">From (PKT)<input type="date" name="from" required /></label>
      <label className="grid gap-1">To (PKT)<input type="date" name="to" required /></label>
      <label className="grid gap-1">Transaction type<select name="type">
        <option value="">All transaction types</option>
        {["featured_listing", "business_membership", "auction_membership", "inspection_booking", "wallet_ledger",
          "wallet_deposit", "wallet_refund", "auction_token", "auction_escrow"].map((type) =>
          <option key={type} value={type}>{type.replaceAll("_", " ")}</option>)}
      </select></label>
      <label className="grid gap-1">Payment method<select name="method">
        <option value="">All payment methods</option>
        {["safepay", "jazzcash", "easypaisa", "bank_transfer", "stripe", "cash_office", "other"].map((method) =>
          <option key={method} value={method}>{method.replaceAll("_", " ")}</option>)}
      </select></label>
      <label className="grid gap-1">User or business owner ID<input name="owner" pattern="[0-9a-fA-F]{24}" /></label>
      <label className="grid gap-1">Exact transaction reference<input name="reference" maxLength={128} /></label>
      <label className="grid gap-1">Status<select name="status">
        <option value="">All statuses</option>
        {["draft", "awaiting_payment", "manual_review", "pending", "approved", "rejected", "paid", "verified",
          "completed", "processed", "failed", "cancelled", "expired", "in_escrow", "released", "refunded", "disputed", "penalized"].map((status) => (
          <option key={status} value={status}>{status.replaceAll("_", " ")}</option>
        ))}
      </select></label>
      <button type="submit" className="rounded border px-3 py-2" disabled={isFetching}>View financial totals</button>
      <button type="submit" value="export" className="rounded border px-3 py-2" disabled={isFetching}>Export financial records CSV</button>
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
const formatDate = (d) => d ? new Date(d).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "N/A";

const statusBadge = (status) => {
  const map = {
    pending: "bg-yellow-100 text-yellow-800",
    approved: "bg-green-100 text-green-800",
    rejected: "bg-red-100 text-red-800",
    processed: "bg-blue-100 text-blue-800",
    completed: "bg-green-100 text-green-800",
    failed: "bg-red-100 text-red-800",
    verified: "bg-green-100 text-green-800",
    refunded: "bg-slate-100 text-slate-600",
  };
  return map[status] || "bg-gray-100 text-gray-800";
};

const txnTypeLabels = {
  token_deposit: "Token Deposit", token_refund: "Token Refund",
  escrow_payment: "Escrow Payment", escrow_release: "Escrow Released", escrow_refund: "Escrow Refund",
  platform_fee: "Platform Fee", deposit: "Deposit", bid_hold: "Bid Hold", bid_refund: "Bid Refund",
  withdrawal: "Withdrawal", refund: "Refund", admin_credit: "Admin Credit", admin_debit: "Admin Debit",
};

const mainTabs = [
  { id: "payments", label: "All transactions", icon: FiCreditCard },
  { id: "wallets", label: "Wallets", icon: FiDollarSign },
  { id: "deposits", label: "Deposits", icon: FiArrowDown },
  { id: "refunds", label: "Refunds", icon: FiArrowUp },
  { id: "fees-user", label: "Normal User fees", icon: FiDollarSign },
  { id: "fees-dealer", label: "Dealer fees", icon: FiDollarSign },
  { id: "settings", label: "Platform Settings", icon: FiSettings },
  { id: "audit", label: "Audit Log", icon: FiFileText },
  { id: "provider-withdrawals", label: "Provider withdrawals", icon: FiArrowUp },
  { id: "featured", label: "Featured Packages", icon: FiSettings },
  { id: "featured-orders", label: "Featured Orders", icon: FiFileText },
];

const Payments = () => {
  const [parameters] = useSearchParams();
  const [activeTab, setActiveTab] = useState(parameters.get("tab") || "payments");

  // ── Wallet State ──
  const walletPage = 1;
  const [showWalletModal, setShowWalletModal] = useState(false);
  const [walletTarget, setWalletTarget] = useState(null);
  const [walletAction, setWalletAction] = useState({ type: "credit", amount: "", notes: "" });

  // ── Deposit State ──
  const [depositFilter, setDepositFilter] = useState("all");

  // ── Refund State ──
  const [refundFilter, setRefundFilter] = useState("all");
  const [showRefundActionModal, setShowRefundActionModal] = useState(null);
  const [refundActionData, setRefundActionData] = useState({ action: "", adminNotes: "", paymentMethod: "", paymentReference: "" });

  // ── Settings State ──
  const [editSettings, setEditSettings] = useState(null);

  // ── Audit State ──
  const [auditPage, setAuditPage] = useState(1);
  const [auditTypeFilter, setAuditTypeFilter] = useState("all");

  // ── Wallet Queries ──
  const { data: walletsData, isLoading: walletsLoading, refetch: refetchWallets } = useAdminGetAllWalletsQuery({ page: walletPage, limit: 50 });
  const [updateWalletBalance, { isLoading: updatingWallet }] = useAdminUpdateWalletBalanceMutation();

  // ── Deposit Queries ──
  const { data: depositsData, isLoading: depositsLoading, refetch: refetchDeposits } = useAdminGetAllDepositsQuery({ status: depositFilter === "all" ? undefined : depositFilter });
  const [processDeposit] = useAdminProcessDepositMutation();

  // ── Refund Queries ──
  const { data: refundsData, isLoading: refundsLoading, refetch: refetchRefunds } = useAdminGetAllRefundsQuery({ status: refundFilter === "all" ? undefined : refundFilter });
  const [processRefund] = useAdminProcessRefundMutation();

  // ── Settings Queries ──
  const { data: settingsData, isLoading: settingsLoading, refetch: refetchSettings } = useAdminGetPlatformSettingsQuery();
  const [updateSettings, { isLoading: savingSettings }] = useAdminUpdatePlatformSettingsMutation();

  // ── Audit Queries ──
  const { data: auditData, isLoading: auditLoading } = useAdminGetAuditLogQuery({ page: auditPage, limit: 50, type: auditTypeFilter === "all" ? undefined : auditTypeFilter });

  const wallets = walletsData?.wallets || [];
  const deposits = depositsData || [];
  const refunds = refundsData?.data || [];
  const refundSummary = refundsData?.summary;
  const settings = settingsData;
  const auditTransactions = auditData?.transactions || [];
  const auditPagination = auditData?.pagination || {};

  // ── Handlers ──

  const handleWalletUpdate = async () => {
    if (!walletTarget || !walletAction.amount) return toast.error("Enter an amount");
    try {
      await updateWalletBalance({ userId: walletTarget._id, ...walletAction, amount: Number(walletAction.amount) }).unwrap();
      toast.success(`Wallet ${walletAction.type}ed successfully`);
      setShowWalletModal(false);
      setWalletTarget(null);
      setWalletAction({ type: "credit", amount: "", notes: "" });
      refetchWallets();
    } catch (err) { toast.error(err?.data?.message || "Failed"); }
  };

  const handleDepositAction = async (id, action, rejectionReason = "") => {
    const msg = action === "approve" ? "Approve this deposit?" : "Reject this deposit?";
    if (!confirm(msg)) return;
    try {
      await processDeposit({ id, action, rejectionReason }).unwrap();
      toast.success(`Deposit ${action}d`);
      refetchDeposits();
    } catch (err) { toast.error(err?.data?.message || "Failed"); }
  };

  const handleRefundAction = async () => {
    if (!showRefundActionModal || !refundActionData.action) return;
    try {
      await processRefund({ id: showRefundActionModal, ...refundActionData }).unwrap();
      toast.success(`Refund ${refundActionData.action === "process" ? "processed" : refundActionData.action + "d"}`);
      setShowRefundActionModal(null);
      setRefundActionData({ action: "", adminNotes: "", paymentMethod: "", paymentReference: "" });
      refetchRefunds();
    } catch (err) { toast.error(err?.data?.message || "Failed"); }
  };

  const handleSaveSettings = async () => {
    if (!editSettings) return;
    try {
      await updateSettings(editSettings).unwrap();
      toast.success("Settings saved");
      refetchSettings();
    } catch (err) { toast.error(err?.data?.message || "Failed"); }
  };

  return (
    <AdminLayout>
      <div className="p-3 sm:p-6 bg-gray-50 dark:bg-gray-900 min-h-screen">
        <div className="mb-6">
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white">Payments</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">All money in one place: memberships, inspections, auctions, wallets and refunds</p>
        </div>

        {/* Main Tabs */}
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 mb-6">
          <div className="grid grid-cols-2 gap-2 border-b border-gray-200 p-2 dark:border-gray-700 sm:grid-cols-3 xl:grid-cols-5">
            {mainTabs.map((tab) => (
              <button key={tab.id} type="button" aria-pressed={activeTab === tab.id} onClick={() => setActiveTab(tab.id)}
                className={`flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-center text-sm font-medium transition-colors ${activeTab === tab.id ? "border-primary-500 bg-primary-50 text-primary-700" : "border-transparent text-gray-600 hover:bg-gray-50 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-700"}`}>
                <tab.icon className="shrink-0" size={16} /><span className="min-w-0 break-words">{tab.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* ═══════════════════════ WALLETS ═══════════════════════ */}
        {activeTab === "featured" && <Link className="underline" to="/admin/settings?tab=memberships&view=featured">Manage featured packages in Plans & Memberships</Link>}
        {activeTab === "featured-orders" && <FeaturedOrdersSection />}
        {activeTab === "payments" && <UnifiedTransactions key={parameters.toString()} />}
        {activeTab === "fees-user" && <SaleFeesSection key="normal_user" accountType="normal_user" />}
        {activeTab === "fees-dealer" && <SaleFeesSection key="dealer" accountType="dealer" />}
        {activeTab === "provider-withdrawals" && <InspectionWithdrawals />}
        {activeTab === "payments" && <div className="my-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
          <Link className="underline" to="/admin/settings?tab=memberships&view=members">Manage Business Membership</Link>
          <Link className="underline" to="/admin/settings?tab=memberships&view=auction">Manage legacy auction access</Link>
        </div>}
        {activeTab === "wallets" && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700">
              {walletsLoading ? (
                <div className="flex justify-center items-center h-64"><Spinner fullScreen={false} /></div>
              ) : wallets.length === 0 ? (
                <div className="p-12 text-center"><p className="text-gray-500">No wallets found</p></div>
              ) : (
                <div className="overflow-x-auto admin-table-scroll">
                  <table className="w-full min-w-[760px]">
                    <thead className="bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700">
                      <tr>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">User</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Balance</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Total Deposited</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Bid Held</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Status</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Last Activity</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                      {wallets.map((w) => (
                        <tr key={w._id} className="hover:bg-gray-50 dark:hover:bg-gray-700">
                          <td className="px-6 py-4">
                            <p className="text-sm font-medium text-gray-900 dark:text-white">{w.user?.name || "—"}</p>
                            <p className="text-xs text-gray-500">{w.user?.email}</p>
                            <p className="text-xs text-gray-400 capitalize">{w.user?.role}</p>
                          </td>
                          <td className="px-6 py-4 text-sm font-bold text-gray-900 dark:text-white">{formatPrice(w.balance)}</td>
                          <td className="px-6 py-4 text-sm text-emerald-600 font-medium">{formatPrice(w.totalDeposited)}</td>
                          <td className="px-6 py-4 text-sm text-amber-600 font-medium">{formatPrice(w.totalBidHeld)}</td>
                          <td className="px-6 py-4">
                            <span className={`px-2 py-1 rounded-full text-xs font-medium ${w.isActive ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>
                              {w.isActive ? "Active" : "Inactive"}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-xs text-gray-500">{w.lastTransactionAt ? formatDate(w.lastTransactionAt) : "Never"}</td>
                          <td className="px-6 py-4">
                            <div className="flex gap-1">
                              <button onClick={() => { setWalletTarget({ _id: w.user?._id, name: w.user?.name, balance: w.balance }); setWalletAction({ type: "credit", amount: "", notes: "" }); setShowWalletModal(true); }}
                                className="px-2 py-1 text-xs bg-emerald-100 text-emerald-700 rounded hover:bg-emerald-200 font-medium">
                                <FiArrowUp className="inline mr-1" size={12} />Credit
                              </button>
                              <button onClick={() => { setWalletTarget({ _id: w.user?._id, name: w.user?.name, balance: w.balance }); setWalletAction({ type: "debit", amount: "", notes: "" }); setShowWalletModal(true); }}
                                className="px-2 py-1 text-xs bg-red-100 text-red-700 rounded hover:bg-red-200 font-medium">
                                <FiArrowDown className="inline mr-1" size={12} />Debit
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Wallet Credit/Debit Modal */}
            {showWalletModal && walletTarget && (
              <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4">
                <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-md w-full p-6">
                  <h3 className="text-lg font-semibold mb-4">
                    {walletAction.type === "credit" ? "Credit" : "Debit"} Wallet — {walletTarget.name}
                  </h3>
                  <p className="text-sm text-gray-500 mb-4">Current balance: <span className="font-bold text-gray-900 dark:text-white">{formatPrice(walletTarget.balance)}</span></p>
                  <div className="space-y-4">
                    <div className="flex gap-2 mb-2">
                      <button onClick={() => setWalletAction({ ...walletAction, type: "credit" })}
                        className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all ${walletAction.type === "credit" ? "bg-emerald-500 text-white" : "bg-gray-200 text-gray-700"}`}>
                        <FiArrowUp className="inline mr-1" />Credit
                      </button>
                      <button onClick={() => setWalletAction({ ...walletAction, type: "debit" })}
                        className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all ${walletAction.type === "debit" ? "bg-red-500 text-white" : "bg-gray-200 text-gray-700"}`}>
                        <FiArrowDown className="inline mr-1" />Debit
                      </button>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Amount (PKR)</label>
                      <input type="number" min="1" value={walletAction.amount}
                        onChange={(e) => setWalletAction({ ...walletAction, amount: e.target.value })}
                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 dark:bg-gray-700 dark:text-white" />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Notes / Reason</label>
                      <textarea rows="2" value={walletAction.notes}
                        onChange={(e) => setWalletAction({ ...walletAction, notes: e.target.value })}
                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 dark:bg-gray-700 dark:text-white"
                        placeholder="e.g. Cash deposit at office" />
                    </div>
                    <div className="flex gap-3 justify-end pt-2">
                      <button onClick={() => { setShowWalletModal(false); setWalletTarget(null); }}
                        className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 dark:border-gray-600 dark:hover:bg-gray-700 dark:text-gray-300">Cancel</button>
                      <button onClick={handleWalletUpdate} disabled={updatingWallet}
                        className={`px-4 py-2 text-white rounded-lg disabled:opacity-50 ${walletAction.type === "credit" ? "bg-emerald-500 hover:bg-emerald-600" : "bg-red-500 hover:bg-red-600"}`}>
                        {updatingWallet ? "Processing..." : `${walletAction.type === "credit" ? "Credit" : "Debit"} Wallet`}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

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
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">User</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Amount</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Method</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Transaction ID</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Status</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Date</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Actions</th>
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
                          <td className="px-6 py-4 text-xs text-gray-500 font-mono">{dep.transactionId || "—"}</td>
                          <td className="px-6 py-4">
                            <span className={`px-2 py-1 rounded-full text-xs font-semibold ${statusBadge(dep.status)}`}>{dep.status}</span>
                          </td>
                          <td className="px-6 py-4 text-xs text-gray-500">{formatDate(dep.createdAt)}</td>
                          <td className="px-6 py-4">
                            {dep.status === "pending" && (
                              <div className="flex gap-1">
                                <button onClick={() => handleDepositAction(dep._id, "approve")}
                                  className="px-2 py-1 text-xs bg-green-100 text-green-700 rounded hover:bg-green-200 font-medium">
                                  <FiCheckCircle className="inline mr-1" size={12} />Approve
                                </button>
                                <button onClick={() => { const reason = prompt("Rejection reason:"); if (reason !== null) handleDepositAction(dep._id, "reject", reason); }}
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
                {refundSummary && <strong className={refundSummary.overdue ? "text-red-600" : ""}> {refundSummary.open} open, {refundSummary.overdue} past the target.</strong>} Outbid, rejected, withdrawn and cancelled auction money returns to the wallet at once and is listed in the Audit Log as Bid Refund.</p>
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
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">User</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Amount</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Type</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Fee</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Net Refund</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Status</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Date</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Actions</th>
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
                                className="px-2 py-1 text-xs bg-blue-100 text-blue-700 rounded hover:bg-blue-200 font-medium">Process Payment</button>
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
                          <select value={refundActionData.paymentMethod}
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
                          <input value={refundActionData.paymentReference}
                            onChange={(e) => setRefundActionData({ ...refundActionData, paymentReference: e.target.value })}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white"
                            placeholder="Transaction ID / Reference" />
                        </div>
                      </>
                    )}
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Admin Notes</label>
                      <textarea rows="2" value={refundActionData.adminNotes}
                        onChange={(e) => setRefundActionData({ ...refundActionData, adminNotes: e.target.value })}
                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white"
                        placeholder="Optional notes" />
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

        {/* ═══════════════════════ PLATFORM SETTINGS ═══════════════════════ */}
        {activeTab === "settings" && (
          <div className="space-y-6">
            {settingsLoading ? (
              <div className="flex justify-center items-center h-64 bg-white rounded-lg border border-gray-200"><Spinner fullScreen={false} /></div>
            ) : !settings ? (
              <div className="p-12 text-center bg-white rounded-lg border border-gray-200"><p className="text-gray-500">No settings found</p></div>
            ) : (
              <>
                {!editSettings ? (
                  <div className="space-y-6">
                    {/* Fees */}
                    <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-6">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
                        <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Fee Configuration</h3>
                        <button onClick={() => setEditSettings({ ...settings })}
                          className="px-3 py-1.5 text-sm bg-primary-500 text-white rounded-lg hover:opacity-90 flex items-center gap-1">
                          <FiEdit2 size={14} />Edit Settings
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                        <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
                          <p className="text-xs text-gray-500 dark:text-gray-400">Platform Fee</p>
                          <p className="text-2xl font-bold text-gray-900 dark:text-white">{settings.platformFeePercent}%</p>
                          {settings.platformFeeFixed > 0 && <p className="text-xs text-gray-500">+ {formatPrice(settings.platformFeeFixed)} fixed</p>}
                        </div>
                        <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
                          <p className="text-xs text-gray-500 dark:text-gray-400">Refund Penalty</p>
                          <p className="text-2xl font-bold text-red-600">{settings.refundPenaltyPercent}%</p>
                          <p className="text-xs text-gray-500">For declined cars</p>
                        </div>
                        <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
                          <p className="text-xs text-gray-500 dark:text-gray-400">Min Deposit</p>
                          <p className="text-xl font-bold text-gray-900 dark:text-white">{formatPrice(settings.minDeposit)}</p>
                        </div>
                        <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
                          <p className="text-xs text-gray-500 dark:text-gray-400">Max Deposit</p>
                          <p className="text-xl font-bold text-gray-900 dark:text-white">{formatPrice(settings.maxDeposit)}</p>
                        </div>
                      </div>
                      <div className="mt-4 flex items-center gap-2">
                        <span className={`w-3 h-3 rounded-full ${settings.isWalletSystemEnabled ? "bg-green-500" : "bg-red-500"}`}></span>
                        <span className="text-sm text-gray-600 dark:text-gray-400">Wallet System: {settings.isWalletSystemEnabled ? "Enabled" : "Disabled"}</span>
                      </div>
                    </div>

                    {/* Deposit Tiers */}
                    <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-6">
                      <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Deposit Tiers (Bid Limits)</h3>
                      {settings.depositTiers?.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                          {settings.depositTiers.map((tier, i) => (
                            <div key={i} className="bg-gradient-to-br from-amber-50 to-amber-100 dark:from-gray-700 dark:to-gray-600 rounded-lg p-4 border border-amber-200 dark:border-gray-600">
                              <p className="text-sm font-bold text-gray-900 dark:text-white">{tier.label || `Tier ${i + 1}`}</p>
                              <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">Min deposit: {formatPrice(tier.minDeposit)}</p>
                              <p className="text-xs text-amber-700 dark:text-amber-400 font-semibold">Max bid: {formatPrice(tier.maxBidLimit)}</p>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-gray-500">No deposit tiers configured</p>
                      )}
                    </div>
                  </div>
                ) : (
                  /* Edit Settings Form */
                  <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-6">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-6">Edit Platform Settings</h3>
                    <div className="space-y-6">
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Platform Fee (%)</label>
                          <input type="number" min="0" max="100" step="0.1" value={editSettings.platformFeePercent}
                            onChange={(e) => setEditSettings({ ...editSettings, platformFeePercent: Number(e.target.value) })}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Fixed Fee (PKR)</label>
                          <input type="number" min="0" value={editSettings.platformFeeFixed}
                            onChange={(e) => setEditSettings({ ...editSettings, platformFeeFixed: Number(e.target.value) })}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Refund Penalty (%)</label>
                          <input type="number" min="0" max="100" step="0.1" value={editSettings.refundPenaltyPercent}
                            onChange={(e) => setEditSettings({ ...editSettings, refundPenaltyPercent: Number(e.target.value) })}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Min Deposit (PKR)</label>
                          <input type="number" min="0" value={editSettings.minDeposit}
                            onChange={(e) => setEditSettings({ ...editSettings, minDeposit: Number(e.target.value) })}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white" />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Max Deposit (PKR)</label>
                          <input type="number" min="0" value={editSettings.maxDeposit}
                            onChange={(e) => setEditSettings({ ...editSettings, maxDeposit: Number(e.target.value) })}
                            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg dark:bg-gray-700 dark:text-white" />
                        </div>
                        <div className="flex items-end">
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input type="checkbox" checked={editSettings.isWalletSystemEnabled}
                              onChange={(e) => setEditSettings({ ...editSettings, isWalletSystemEnabled: e.target.checked })}
                              className="w-5 h-5 text-primary-500 rounded" />
                            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Wallet System Enabled</span>
                          </label>
                        </div>
                      </div>

                      {/* Editable Deposit Tiers */}
                      <div>
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between mb-3">
                          <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Deposit Tiers</label>
                          <button type="button" onClick={() => setEditSettings({ ...editSettings, depositTiers: [...(editSettings.depositTiers || []), { minDeposit: 0, maxBidLimit: 0, label: "" }] })}
                            className="text-sm text-primary-500 hover:text-primary-500 font-medium self-start sm:self-auto">+ Add Tier</button>
                        </div>
                        <div className="space-y-3">
                          {(editSettings.depositTiers || []).map((tier, i) => (
                            <div key={i} className="flex flex-col sm:flex-row sm:items-center gap-3 bg-gray-50 dark:bg-gray-700 p-3 rounded-lg">
                              <input placeholder="Label" value={tier.label}
                                onChange={(e) => { const tiers = [...editSettings.depositTiers]; tiers[i] = { ...tiers[i], label: e.target.value }; setEditSettings({ ...editSettings, depositTiers: tiers }); }}
                                className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm dark:bg-gray-600 dark:text-white" />
                              <div className="flex items-center gap-1">
                                <span className="text-xs text-gray-500">Min:</span>
                                <input type="number" value={tier.minDeposit}
                                  onChange={(e) => { const tiers = [...editSettings.depositTiers]; tiers[i] = { ...tiers[i], minDeposit: Number(e.target.value) }; setEditSettings({ ...editSettings, depositTiers: tiers }); }}
                                  className="w-28 px-2 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm dark:bg-gray-600 dark:text-white" />
                              </div>
                              <div className="flex items-center gap-1">
                                <span className="text-xs text-gray-500">Max Bid:</span>
                                <input type="number" value={tier.maxBidLimit}
                                  onChange={(e) => { const tiers = [...editSettings.depositTiers]; tiers[i] = { ...tiers[i], maxBidLimit: Number(e.target.value) }; setEditSettings({ ...editSettings, depositTiers: tiers }); }}
                                  className="w-28 px-2 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm dark:bg-gray-600 dark:text-white" />
                              </div>
                              <button onClick={() => { const tiers = editSettings.depositTiers.filter((_, idx) => idx !== i); setEditSettings({ ...editSettings, depositTiers: tiers }); }}
                                className="p-2 text-red-500 hover:bg-red-50 rounded-lg"><FiTrash2 size={16} /></button>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="flex gap-3 justify-end pt-4 border-t border-gray-200 dark:border-gray-700">
                        <button onClick={() => setEditSettings(null)}
                          className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 dark:border-gray-600 dark:hover:bg-gray-700 dark:text-gray-300">Cancel</button>
                        <button onClick={handleSaveSettings} disabled={savingSettings}
                          className="px-4 py-2 bg-primary-500 text-white rounded-lg hover:opacity-90 disabled:opacity-50">
                          {savingSettings ? "Saving..." : "Save Settings"}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ═══════════════════════ AUDIT LOG ═══════════════════════ */}
        {activeTab === "audit" && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4 flex flex-wrap items-center gap-4">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Type:</label>
              <select value={auditTypeFilter} onChange={(e) => { setAuditTypeFilter(e.target.value); setAuditPage(1); }}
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
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Date</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">User</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Type</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Description</th>
                        <th className="px-6 py-3 text-right text-xs font-semibold text-gray-700 dark:text-gray-300">Amount</th>
                        <th className="px-6 py-3 text-right text-xs font-semibold text-gray-700 dark:text-gray-300">Balance</th>
                        <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300">Status</th>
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
