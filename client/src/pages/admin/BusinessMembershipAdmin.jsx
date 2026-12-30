import { FiUsers, FiCreditCard, FiShield } from "react-icons/fi";
import AccordionSummary from "../../components/common/AccordionSummary";
import { inspectionSecondary } from "../../components/features/CarInspection/inspectionStyles";
import { Fragment, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useConfirm, pkDateTime } from "../../components/features/admin/AdminUI";
import AdminLayout from "../../components/features/admin/AdminLayout";
import { businessMembershipApi as api } from "../../redux/services/businessMembershipApi";
import { businessInput, businessPrice } from "../../utils/businessMembershipFormat";
import { exportToCSV } from "../../utils/exportUtils";
import { API_BASE_URL } from "../../redux/config";
import { getAccessToken } from "../../utils/tokenRefresh";
import { useGetMeQuery } from "../../redux/services/api";
import { hasRolePermission } from "../../utils/roleAccess";

const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 dark:border-slate-700 dark:bg-slate-900";
const businessButton = "inline-flex min-h-11 items-center justify-center rounded-lg bg-[#0B1736] px-4 py-2 text-sm font-semibold text-white hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 disabled:opacity-50";
const defaults = { name: "Business Membership", price: "", discount: "0", durationDays: "365", benefits: "", active: true };
const decisions = {
  pending: [], approved: ["suspended", "revoked"],
  rejected: ["pending"], suspended: ["approved", "revoked"], revoked: ["pending"],
};

const verificationActions = { approved: "Approve", rejected: "Reject", suspended: "Suspend verification", revoked: "Revoke verification", pending: "Reopen review" };
const membershipActions = { enabled: "Reactivate membership", suspended: "Suspend membership", cancelled: "Cancel membership" };
const evidenceLabels = { proof: "Registration or identity proof", video: "Business video", support: "Legal or supporting document" };
const readable = (value = "") => String(value).replaceAll("_", " ");

/** Private files are fetched with the Admin session and shown here, not downloaded first. */
function EvidenceFile({ businessId, kind, path }) {
  const [file, setFile] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url); }, [file]);
  const label = evidenceLabels[kind] || kind;
  const load = async () => {
    setMessage("");
    setLoading(true);
    try {
      const token = getAccessToken();
      const response = await fetch(`${API_BASE_URL}/admin/business-membership/${path || `${businessId}/inspection-evidence/${kind}`}`, {
        credentials: "include", headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!response.ok) throw new Error("Evidence unavailable.");
      const blob = await response.blob();
      setFile({ url: URL.createObjectURL(blob), type: blob.type });
    } catch {
      setMessage(`${label} could not be loaded. Try again.`);
    } finally { setLoading(false); }
  };
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      {file ? <>
        <button type="button" className={inspectionSecondary} onClick={() => setFile(null)}>Close {label.toLowerCase()}</button>
        <a className={inspectionSecondary} href={file.url} download={`business-${kind}.${file.type.split("/")[1]}`}>Download</a>
      </> : <button type="button" className={inspectionSecondary} disabled={loading} onClick={load}>{loading ? "Opening…" : `View ${label.toLowerCase()}`}</button>}
    </div>
    {message && <p role="alert">{message}</p>}
    {file?.type.startsWith("image/") && <img className="max-h-[32rem] w-full rounded-lg border bg-slate-50 object-contain" src={file.url} alt={label} />}
    {file?.type === "application/pdf" && <iframe className="h-[32rem] w-full rounded-lg border" src={file.url} title={label} />}
    {file?.type.startsWith("video/") && <video className="max-h-[32rem] w-full rounded-lg bg-black" src={file.url} controls playsInline preload="metadata">Your browser cannot play this video.</video>}
  </div>;
}

const pkDay = (value) => value ? new Date(value).toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" }) : "";
const expiryText = (days) => days < 0 ? `Expired ${-days} ${days === -1 ? "day" : "days"} ago` : days === 0 ? "Expires today" : `Expires in ${days} ${days === 1 ? "day" : "days"}`;
/** One saved document with its optional last day. Admin can correct the date. */
function DocumentExpiry({ businessId, kind, expiresOn, canDecide, process }) {
  const [save, { isLoading }] = api.useSetDocumentExpiryMutation();
  if (!canDecide) return expiresOn ? <p>Valid until {pkDay(expiresOn)}</p> : null;
  return <form key={expiresOn || "none"} className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); const value = new FormData(event.currentTarget).get("expiresOn"); process(() => save({ id: businessId, kind, expiresOn: value || null }).unwrap(), "Expiry date saved.", businessId); }}>
    <label>Last valid day (optional)<input type="date" name="expiresOn" defaultValue={pkDay(expiresOn)} className={businessInput} /></label><button className={inspectionSecondary} disabled={isLoading}>Save date</button></form>;
}
/** New copies sent by an approved business. The approved document stays in use until one is accepted here. */
function RenewedDocuments({ businessId, canDecide, process }) {
  const { data = [] } = api.useAdminDocumentRenewalsQuery(businessId);
  const [review, { isLoading }] = api.useReviewDocumentRenewalMutation();
  const [ask, dialog] = useConfirm();
  const decide = async (row, action) => {
    const reason = await ask({ title: action === "approved" ? "Accept this new document?" : "Reject this new document?", danger: action !== "approved", message: action === "approved" ? "It replaces the saved document. The old one is kept as a record." : "The saved document stays in use. Bookings continue.",
      ...(action === "approved" ? {} : { input: { label: "Reason for the business", min: 3 } }), confirmText: action === "approved" ? "Accept" : "Reject" });
    if (reason) process(() => review({ id: row._id, action, ...(action === "rejected" && { reason }) }).unwrap(), action === "approved" ? "New document accepted." : "New document rejected.", businessId);
  };
  if (!data.length) return null;
  return <div className="my-3 space-y-3 border-t border-slate-200 pt-3">{dialog}<h4 className="font-semibold">Renewed documents</h4>{data.map((row) => <div key={row._id} className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
    <p>{evidenceLabels[row.kind]} · sent {pkDay(row.createdAt)}{row.expiresOn && ` · valid until ${pkDay(row.expiresOn)}`} · <strong>{row.status === "pending" ? "Waiting for a check" : row.status === "approved" ? "Accepted" : "Rejected"}</strong>{row.reviewedBy?.name && ` by ${row.reviewedBy.name}`}{row.reason && `: ${row.reason}`}</p>
    {row.status === "pending" && <><EvidenceFile kind={row.kind} path={`document-renewals/${row._id}/file`} />
      {canDecide && <div className="flex flex-wrap gap-2"><button type="button" className={businessButton} disabled={isLoading} onClick={() => decide(row, "approved")}>Accept new document</button><button type="button" className={inspectionSecondary} disabled={isLoading} onClick={() => decide(row, "rejected")}>Reject</button></div>}</>}
  </div>)}</div>;
}
/** Always up to date, also when reminders have not run yet. */
function ExpiringDocuments() {
  const { data } = api.useAdminExpiringDocumentsQuery();
  if (!data?.expiring.length && !data?.renewals.length) return null;
  const open = (owner, name) => <Link className="font-semibold underline" to={`/admin/dealers?tab=verification&owner=${owner}`}>{name}</Link>;
  return <section className={panel + " space-y-2 text-sm"}><h3 className="font-semibold">Documents to look at</h3><p className="text-slate-600 dark:text-slate-300">An expired document does not stop a business or its bookings.</p>
    <ul className="divide-y divide-slate-100 dark:divide-slate-700">{data.renewals.map((row) => <li key={row._id} className="py-2">{open(row.business?.owner, row.business?.name || "Business")} · New {evidenceLabels[row.kind].toLowerCase()} to check</li>)}
      {data.expiring.map((row) => <li key={row.id + row.kind} className="py-2">{open(row.owner, row.name)} · {evidenceLabels[row.kind] || row.kind} · <strong className={row.days <= 0 ? "text-red-700 dark:text-red-300" : ""}>{expiryText(row.days)}</strong> ({pkDay(row.expiresOn)})</li>)}</ul></section>;
}
function Qualifications({ business, canDecide, process }) {
  const [verify, { isLoading }] = api.useVerifyQualificationsMutation();
  const { yearsExperience, qualifications, inspectionEquipment, inspectionStaff, inspectionBays } = business.profile || {};
  const facts = [yearsExperience != null && `${yearsExperience} years of experience`, inspectionStaff != null && `${inspectionStaff} inspection staff`, inspectionBays != null && `${inspectionBays} bays`, inspectionEquipment?.length > 0 && `Equipment: ${inspectionEquipment.join(", ")}`].filter(Boolean);
  if (!facts.length && !qualifications?.length) return null;
  return <div className="space-y-2">{facts.length > 0 && <p>{facts.join(" · ")}</p>}{qualifications?.length > 0 && <p>Qualifications ({business.qualificationsVerified ? "checked by SELLO" : "stated by the provider"}): {qualifications.join(", ")}</p>}
    {canDecide && qualifications?.length > 0 && <button type="button" className={inspectionSecondary} disabled={isLoading} onClick={() => process(() => verify({ id: business.id, verified: !business.qualificationsVerified }).unwrap(), business.qualificationsVerified ? "Mark removed." : "Marked as checked by SELLO.", business.id)}>{business.qualificationsVerified ? "Remove the checked mark" : "I have checked these qualifications"}</button>}</div>;
}

/** Refund for a verified payment that never started a membership, for example after a rejection. */
function MembershipRefund({ order, process, businessId }) {
  const [refund, { isLoading: refunding }] = api.useRefundBusinessPaymentMutation();
  const [check, { isLoading: checking }] = api.useCheckBusinessRefundMutation();
  const state = order.membershipRefund?.status;
  const manual = Boolean(order.manualPayment?.method);
  if (order.status !== "paid" || order.fulfillment?.status) return null;
  return <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">
    <p><strong>{businessPrice(order.amountPaisas)} received, membership not started.</strong> {state === "pending" ? "Refund requested. Safepay has not confirmed it yet." :
      state === "needs_review" ? "The last refund attempt is unconfirmed. Check its status before trying again." : "It starts after approval. If you will not approve this business, refund the payment."}</p>
    {state && !manual && <button type="button" className={inspectionSecondary} disabled={checking}
      onClick={() => process(() => check(order._id).unwrap(), "Safepay refund status updated.", businessId)}>Check refund status</button>}
    {state !== "pending" && <form className="space-y-2" onSubmit={(event) => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      process(() => refund({ id: order._id, reason: values.get("reason"), ...(manual && { reference: values.get("reference") }) }).unwrap(), manual ? "Refund recorded." : "Refund requested. Check its status to confirm.", businessId);
    }}>
      <label>Refund reason<input name="reason" required maxLength={500} className={businessInput} /></label>
      {manual && <label>Transfer reference. Send the money back by {order.manualPayment.method.replace("_", " ")} first.<input name="reference" required minLength={4} maxLength={120} className={businessInput} /></label>}
      <button className={inspectionSecondary} disabled={refunding}>{manual ? "Record refund of" : "Refund"} {businessPrice(order.amountPaisas)}</button>
    </form>}
  </div>;
}

const day = (value) => new Date(value).toLocaleDateString("en-PK", { timeZone: "Asia/Karachi" });
const termText = (business) => !business.startsAt || !business.expiresAt ? "" : business.noExpiry ? `Free membership, no expiry${business.migratedAt ? " (Migrated)" : ""}` :
  `${business.free ? "Free" : "Paid"} membership ${day(business.startsAt)} to ${day(business.expiresAt)}`;

/** One place for the account decision: documents, free membership, more documents or rejection. */
function AccountDecision({ business, canDecide, canGrant, run, busy }) {
  const [choice, setChoice] = useState("");
  const [term, setTerm] = useState("noExpiry");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const pending = business.verification === "pending";
  const sent = Boolean(business.inspectionApplication) && !business.inspectionApplication.requestedDocuments;
  const registered = business.verification === "approved" || (pending && business.kind === "dealer" && business.owner?.dealerInfo?.verified);
  const options = [
    canDecide && pending && sent && ["approve", "Approve documents only", "Membership stays as it is. The business still needs a paid or free membership."],
    canDecide && canGrant && business.canGrantFree && pending && sent && ["approve_free", "Approve documents and grant free membership", "Documents are approved and the free membership starts now. The account can create vehicle inspections."],
    canGrant && business.canGrantFree && registered && ["free", business.free ? "Change free membership" : "Grant free membership", business.free ? "Sets a new length from today." : "Starts now. No plan or payment is needed. The account can create vehicle inspections."],
    canDecide && pending && sent && ["request", "Request more documents", "Membership does not change."],
    canDecide && pending && ["reject", "Reject", "The business can send documents again. Membership does not change."],
  ].filter(Boolean);
  if (!options.length) return null;
  const free = ["free", "approve_free"].includes(choice);
  return <form className="space-y-4 rounded-xl border border-slate-300 p-4 dark:border-slate-600" onSubmit={(event) => {
    event.preventDefault();
    const length = term === "noExpiry" ? { noExpiry: true } : term === "endDate" ? { endDate: amount } : { [term]: Number(amount) };
    run(choice, { reason: reason.trim(), ...(free && length) }, () => { setChoice(""); setReason(""); });
  }}>
    <fieldset className="space-y-2"><legend className="mb-2 font-semibold">{pending ? "Decision" : "Free membership"}</legend>
      {options.map(([value, label, help]) => <label key={value} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 has-[:checked]:border-[#0B1736] dark:border-slate-700">
        <input type="radio" name={`decision-${business.id}`} className="mt-1" checked={choice === value} onChange={() => setChoice(value)} />
        <span><span className="block font-semibold">{label}</span><span className="block text-slate-600 dark:text-slate-300">{help}</span></span></label>)}
    </fieldset>
    {free && <div className="grid gap-3 sm:grid-cols-2">
      <label className="font-medium">Length<select className={businessInput} value={term} onChange={(event) => { setTerm(event.target.value); setAmount(""); }}>
        <option value="noExpiry">No Expiry</option><option value="durationMonths">Months</option><option value="durationDays">Days</option><option value="endDate">Until a date</option></select></label>
      {term !== "noExpiry" && <label className="font-medium">{term === "endDate" ? "Last day" : term === "durationMonths" ? "Number of months" : "Number of days"}
        <input required className={businessInput} type={term === "endDate" ? "date" : "number"} min={term === "endDate" ? new Date(Date.now() + 86400000).toISOString().slice(0, 10) : 1}
          max={term === "durationMonths" ? 120 : term === "durationDays" ? 3650 : undefined} value={amount} onChange={(event) => setAmount(event.target.value)} /></label>}
    </div>}
    {choice && <><label className="block font-medium">{choice === "request" ? "Which documents are needed?" : "Reason (required)"}<input required pattern=".*\S.*" maxLength={500} className={businessInput} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
      <button className={businessButton} disabled={busy}>{busy ? "Saving…" : options.find(([value]) => value === choice)?.[1]}</button></>}
  </form>;
}

const migrationLabels = { ready: "Ready", unchanged: "No change", excluded: "Excluded", migrated: "Migrated" };
/** The list for the CEO. Nothing here changes a dealer while the server lock is on. */
function DealerMigration({ canRun }) {
  const { data, isLoading, isError, refetch } = api.useDealerMigrationQuery();
  const [run, { isLoading: running }] = api.useRunDealerMigrationMutation();
  const [chosen, setChosen] = useState(null);
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState("");
  if (isLoading) return <p role="status">Loading the dealer list…</p>;
  if (isError) return <p role="alert">Could not load the dealer list. <button type="button" className="underline" onClick={refetch}>Try again</button></p>;
  const ready = data.dealers.filter((dealer) => dealer.state === "ready").map((dealer) => dealer.id);
  const selected = (chosen || ready).filter((id) => ready.includes(id));
  return <div className="space-y-4">
    <p>Dealers whose auction access was approved before Business Membership. After approval each selected dealer gets a free membership with no expiry, marked Migrated. Auction permissions, paid memberships, payments and history are not changed.</p>
    <p className="font-medium">{Object.entries(migrationLabels).map(([state, label]) => `${label}: ${data.dealers.filter((dealer) => dealer.state === state).length}`).join(" · ")}</p>
    <button type="button" className={inspectionSecondary} disabled={!data.dealers.length} onClick={() => exportToCSV(data.dealers, [
      { label: "Dealer", accessor: (row) => /^[\s=+@-]/.test(row.name || "") ? `'${row.name}` : row.name }, { label: "Email", accessor: "email" }, { label: "Account", accessor: "accountStatus" },
      { label: "Bidder approval", accessor: "auctionBidder" }, { label: "Auction dealer approval", accessor: "auctionDealer" }, { label: "Documents", accessor: "documents" },
      { label: "Result", accessor: (row) => migrationLabels[row.state] }, { label: "Note", accessor: "note" }, { label: "Account ID", accessor: "id" },
    ], "sello-dealer-migration-list")}>Download list for approval (CSV)</button>
    <div className="max-h-[28rem] overflow-auto rounded-lg border border-slate-200 dark:border-slate-700"><table className="w-full min-w-[40rem] text-left">
      <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800"><tr>{["", "Dealer", "Documents", "Result", "Note"].map((label, index) => <th key={label || index} scope="col" className="px-3 py-2 font-semibold">{label || <span className="sr-only">Select</span>}</th>)}</tr></thead>
      <tbody>{data.dealers.map((dealer) => <tr key={dealer.id} className="border-t border-slate-100 dark:border-slate-700">
        <td className="px-3 py-2">{dealer.state === "ready" && <input type="checkbox" aria-label={`Select ${dealer.name}`} disabled={!data.unlocked} checked={selected.includes(dealer.id)}
          onChange={(event) => setChosen(event.target.checked ? [...selected, dealer.id] : selected.filter((id) => id !== dealer.id))} />}</td>
        <td className="px-3 py-2"><span className="block font-medium">{dealer.name}</span><span className="block break-all text-slate-600 dark:text-slate-300">{dealer.email}</span></td>
        <td className="px-3 py-2 capitalize">{readable(dealer.documents)}</td><td className="px-3 py-2">{migrationLabels[dealer.state]}</td><td className="px-3 py-2">{dealer.note}</td></tr>)}
        {!data.dealers.length && <tr><td colSpan={5} className="px-3 py-6 text-center">No dealers to list.</td></tr>}</tbody></table></div>
    {!data.unlocked ? <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">Locked. This cannot run until the CEO approves the list and the developer opens the server lock.</p>
      : canRun && ready.length > 0 && <form className="space-y-3" onSubmit={async (event) => {
        event.preventDefault();
        try { const result = await run({ owners: selected, confirmation }).unwrap(); setConfirmation(""); setChosen(null);
          setMessage(`Migrated ${result.migrated.length}. Skipped ${result.skipped.length}. Failed ${result.failed.length}.`); }
        catch (failure) { setMessage(failure?.data?.message || "The migration did not run."); }
      }}><label className="block font-medium">Type CEO APPROVED to migrate {selected.length} dealers<input required pattern="CEO APPROVED" className={businessInput} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
        <button className={businessButton} disabled={running || !selected.length}>{running ? "Migrating…" : "Run migration"}</button></form>}
    {message && <p role="status">{message}</p>}
  </div>;
}

export default function BusinessMembershipAdmin({ embedded = false, area = "all", owner = "" }) {
  const verificationArea = area === "verification";
  const membershipArea = area === "memberships";
  const { data: currentUser } = useGetMeQuery(undefined, { skip: !localStorage.getItem("token") });
  const canReadVerification = hasRolePermission(currentUser, "viewDealers");
  const canDecideVerification = hasRolePermission(currentUser, "approveDealers");
  const canManagePayments = hasRolePermission(currentUser, "managePayments");
  const Layout = embedded ? Fragment : AdminLayout, Title = embedded ? "h2" : "h1";
  const [filters, setFilters] = useState({ page: 1, verification: !owner && (verificationArea || area === "all") ? "pending" : "all", ...(owner && { owner }) });
  const [search, setSearch] = useState("");
  const [section, setSection] = useState(area === "plans" ? "plans" : "applications");
  const [edit, setEdit] = useState(null);
  const planEditor = useRef(null);
  const editing = Boolean(edit);
  const editingPlanId = edit?.id;
  useEffect(() => { if (editing) planEditor.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [editing, editingPlanId]);
  const [decision, setDecision] = useState(null);
  const [override, setOverride] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const feedbackElement = useRef(null);
  useEffect(() => {
    if (!feedback) return;
    feedbackElement.current?.scrollIntoView({ block: "center" });
    feedbackElement.current?.focus({ preventScroll: true });
  }, [feedback]);
  const { currentData: data, isFetching, error } = api.useAdminBusinessMembershipsQuery(filters, { skipPollingIfUnfocused: true, pollingInterval: 60_000, skip: !(canReadVerification || canManagePayments) });
  const { data: legacyDealers, isError: legacyError } = api.useAdminLegacyDealerEligibilityQuery(undefined, { skip: !canReadVerification });
  const [setFeatureBlock, { isLoading: updatingFeature }] = api.useSetDealerFeatureBlockMutation();
  const [save, { isLoading: saving }] = api.useSaveBusinessPlanMutation();
  const [ask, dialog] = useConfirm();
  const [archive] = api.useArchiveBusinessPlanMutation();
  const [review, { isLoading: reviewing }] = api.useReviewBusinessMembershipMutation();
  const [grantFree, { isLoading: granting }] = api.useGrantFreeMembershipMutation();
  const [setPartner, { isLoading: settingPartner }] = api.useSetAuctionPartnerMutation();
  const [requestEvidence, { isLoading: requesting }] = api.useRequestInspectionEvidenceMutation();
  const process = async (action, success, businessId) => {
    setFeedback(null);
    try { const result = await action(); setFeedback({ text: result?.message || success, type: "status" }); }
    catch (failure) {
      setFeedback({ text: failure?.data?.message || failure?.message || "Could not apply the change.", type: "alert", businessId });
    }
  };
  const runDecision = (id) => (choice, { reason, ...length }, done) => process(async () => {
    if (choice === "request") await requestEvidence({ id, reason }).unwrap();
    else if (choice === "approve") await review({ id, verification: "approved", reason }).unwrap();
    else if (choice === "reject") await review({ id, verification: "rejected", reason }).unwrap();
    else await grantFree({ id, reason, approveDocuments: choice === "approve_free", ...length }).unwrap();
    done();
  }, { request: "Document request sent.", approve: "Documents approved. Membership was not changed.", reject: "Documents rejected. Membership was not changed.",
    approve_free: "Documents approved and free membership started.", free: "Free membership saved." }[choice], id);
  const change = (key, value) => setEdit({ ...edit, [key]: value });
  const filter = (key, value) => setFilters({ ...filters, [key]: value, page: 1 });
  const featureControls = (eligibility, owner) => eligibility && owner && (
    <details className="group/accordion rounded-lg border border-slate-200 px-3 py-2.5 dark:border-slate-700">
      <AccordionSummary>Feature access</AccordionSummary>
      <div className="space-y-3 pt-3 text-sm">
      <p>Auctions {eligibility.auctions ? "available" : "unavailable"} · Inspection {eligibility.inspections ? "available" : "unavailable"}</p>
      {eligibility.reasons.length > 0 && <ul className="list-disc pl-5">{eligibility.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
      <div className="flex flex-wrap gap-2">
        {canDecideVerification && <>
        {["auctions", "inspections"].map((feature) => (
          <button key={feature} type="button" className={businessButton} disabled={updatingFeature}
            onClick={() => setOverride({ owner, feature, blocked: !eligibility.blocked[feature], reason: "" })}>{eligibility.blocked[feature] ? "Unblock" : "Block"} {feature}</button>
        ))}
        </>}
      </div>
      {canDecideVerification && override?.owner === owner && <form className="space-y-2" onSubmit={(event) => {
        event.preventDefault();
        process(async () => { await setFeatureBlock({ ...override, reason: override.reason.trim() }).unwrap(); setOverride(null); }, "Dealer access updated.");
      }}>
        <label>Reason to {override.blocked ? "block" : "unblock"} {override.feature}<input required pattern=".*\S.*" maxLength={500} className={businessInput} value={override.reason} onChange={(event) => setOverride({ ...override, reason: event.target.value })} /></label>
        <div className="flex gap-2"><button className={businessButton} disabled={updatingFeature}>Save access change</button>
          <button type="button" className={inspectionSecondary} onClick={() => setOverride(null)}>Cancel</button></div>
      </form>}
      </div>
    </details>
  );
  const planCard = (plan) => (
            <div key={plan._id} className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
              <div className="min-w-0 flex-1 space-y-1 break-words text-sm">
                <p className="font-medium">{plan.name} · {plan.durationDays} days · {businessPrice(plan.pricePaisas - plan.discountPaisas)} · {plan.archivedAt ? "Archived" : plan.active ? "On sale" : "Closed"}</p>
                <p className="text-xs text-slate-600 dark:text-slate-300">{(plan.benefits || []).join(" · ")}</p>
                <p className="text-xs text-slate-600 dark:text-slate-300">Members holding this plan: {plan.memberCount ?? 0}</p>
              </div>
              {!plan.archivedAt && <>
                <button type="button" className={inspectionSecondary} disabled={saving || isFetching} onClick={() => setEdit({ ...plan, id: plan._id,
                  price: String(plan.pricePaisas / 100), discount: String((plan.discountPaisas || 0) / 100), benefits: (plan.benefits || []).join("\n") })}>Edit</button>
                <button type="button" className={inspectionSecondary} disabled={saving || isFetching} onClick={async () => {
                  if (await ask({ title: "Archive this plan?", message: "It cannot be bought any more. Orders and membership history stay.", confirmText: "Archive" })) {
                    process(() => archive(plan._id).unwrap(), "Plan archived.");
                  }
                }}>Archive</button>
              </>}
            </div>
  );
  return (
    <Layout>
      <main className="mx-auto min-w-0 max-w-7xl space-y-5 px-4 py-5 text-slate-900 sm:px-6 sm:py-8 dark:text-slate-100">
        <header><Title className={embedded ? "text-lg font-bold" : "text-2xl font-bold"}>{verificationArea ? "Business verification & access" : area === "plans" ? "Business membership plans" : "Business memberships"}</Title>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{verificationArea ? "Review dealer and garage documents, record decisions and manage feature access." : "Manage membership terms and plans. Verification is managed in Dealer Management; transactions are in Payments."}</p></header>
        {!canReadVerification && verificationArea && <p role="status" className={panel}>Your role can approve dealer applications, but needs the <strong>viewDealers</strong> permission to read business verification records.</p>}
        {(verificationArea || area === "all") && canReadVerification && <nav aria-label="Membership sections" className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 dark:border-slate-700 dark:bg-slate-900">
          {[["applications", "Applications", <FiUsers aria-hidden key="applications" />], ...(!verificationArea && canManagePayments ? [["plans", "Plans", <FiCreditCard aria-hidden key="plans" />]] : []), ["legacy", "Dealer migration", <FiShield aria-hidden key="legacy" />]].map(([id, label, icon]) =>
            <button key={id} type="button" aria-current={section === id ? "page" : undefined} onClick={() => setSection(id)}
              className={`inline-flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold sm:min-h-11 sm:flex-row sm:gap-2 sm:px-3 sm:text-sm focus-visible:outline-2 focus-visible:outline-primary-500 ${section === id ? "bg-[#0B1736] text-white ring-1 ring-inset ring-primary-500" : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800"}`}>{icon}{label}</button>)}
        </nav>}
        {feedback && !feedback.businessId && <p ref={feedbackElement} tabIndex={-1} role={feedback.type} className={panel + " text-sm"}>{feedback.text}</p>}
        {error && <p role="alert">Could not load Business Membership management.</p>}
        {isFetching && <p role="status">Loading memberships…</p>}
        {section === "legacy" && canReadVerification && <>
          <section className={panel + " space-y-4 text-sm"}><h2 className="text-lg font-semibold">Dealer migration list</h2><DealerMigration canRun={canManagePayments} /></section>
          <details className={panel + " group/accordion"}>
          <AccordionSummary>Dealers relying on legacy access</AccordionSummary>
          {legacyError && <p role="alert">Could not load the legacy access report.</p>}
          {legacyDealers?.length === 0 && <p>No dealers currently rely on legacy access.</p>}
          {legacyDealers?.map((dealer) => <article key={dealer.id} className="space-y-2 border-t py-3">
            <h3 className="font-medium">{dealer.name} · {dealer.email}</h3>
            {featureControls(dealer.eligibility, dealer.id)}
          </article>)}
        </details>
        </>}
        {canManagePayments && data?.pendingFulfillmentCount > 0 && <Link className="block rounded-lg border p-3 text-sm underline" to="/admin/payments?needsActivation=true">{data.pendingFulfillmentCount} paid membership payment(s) not started yet — review in Payments</Link>}
        {section === "plans" && currentUser && !canManagePayments && <p role="status" className={panel + " text-sm"}>Your role can’t manage plans or prices. Ask the Owner for the payment permission (managePayments).</p>}
        {section === "plans" && canManagePayments && <section className={panel + " space-y-4 [&_label]:text-sm [&_label]:font-medium"}>
          <h2 className="text-lg font-semibold">Business Membership plan</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">SELLO sells one plan. You set its price and length. Free memberships and memberships already bought do not depend on it.</p>
          {data?.checkoutAvailable === false && <p role="alert">Checkout is unavailable. Review payment configuration and the platform payment setting in Payments.</p>}
          {data && !data.plans.some((plan) => plan.active && !plan.archivedAt) && !edit && <><p className="text-sm">No plan is on sale. Businesses cannot buy a membership until you set one.</p>
            <button type="button" className={businessButton} disabled={saving || isFetching} onClick={() => setEdit(defaults)}>Set up the plan</button></>}
          {edit && <form ref={planEditor} className="grid gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-2 dark:bg-slate-800" onSubmit={(event) => {
            event.preventDefault();
            const { id, name, price, discount, durationDays, benefits, active } = edit;
            process(async () => {
              await save({ id, name, period: Number(durationDays) >= 180 ? "yearly" : "monthly", pricePaisas: Math.round(Number(price) * 100), discountPaisas: Math.round(Number(discount) * 100),
                durationDays: Number(durationDays), benefits: benefits.split("\n").filter(Boolean), active }).unwrap();
              setEdit(null);
            }, "Plan saved.");
          }}>
            <label>Name<input required className={businessInput} value={edit.name} onChange={(event) => change("name", event.target.value)} /></label>
            {Object.entries({ price: ["Price (PKR)", "0.01", "0.01"], discount: ["Discount (PKR)", "0", "0.01"],
              durationDays: ["Length (days)", "1", "1"] }).map(([key, [label, min, step]]) => (
              <label key={key}>{label}<input type="number" required min={min} step={step} className={businessInput} value={edit[key]} onChange={(event) => change(key, event.target.value)} /></label>
            ))}
            <label>Benefits (one per line)<textarea className={businessInput} value={edit.benefits} onChange={(event) => change("benefits", event.target.value)} /></label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={edit.active} onChange={(event) => change("active", event.target.checked)} /> On sale</label>
            <div className="flex gap-2"><button className={businessButton} disabled={saving}>Save plan</button><button type="button" className={inspectionSecondary} onClick={() => setEdit(null)}>Cancel</button></div>
          </form>}
          {data?.plans.filter((plan) => plan.active && !plan.archivedAt).map((plan) => planCard(plan))}
          {data?.plans.some((plan) => !plan.active || plan.archivedAt) && <details className="group/accordion rounded-lg border border-slate-200 p-3 dark:border-slate-700"><AccordionSummary>Earlier plans</AccordionSummary>
            <div className="mt-3 space-y-3">{data.plans.filter((plan) => !plan.active || plan.archivedAt).map((plan) => planCard(plan))}</div></details>}
        </section>}
        {section === "applications" && (canReadVerification || (membershipArea && canManagePayments)) && <section className="min-w-0 space-y-4">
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
          {!membershipArea && !owner && canReadVerification && <ExpiringDocuments />}
          {data?.records.length === 0 && <p className={panel + " py-10 text-center text-sm text-slate-500"}>{owner ? "This account has not sent a business application." : "No matching businesses."}</p>}
          {data?.records.length === 0 && owner && canManagePayments && <div className={panel + " space-y-3 text-sm"}>
            <p>An already approved dealer can still get a free membership. Vehicle inspections open after the documents are approved.</p>
            <AccountDecision business={{ id: owner, verification: "approved", canGrantFree: true }} canGrant busy={granting} run={runDecision(owner)} />
            {feedback?.businessId === owner && <p ref={feedbackElement} tabIndex={-1} role={feedback.type}>{feedback.text}</p>}
          </div>}
          {data?.records.map((business) => (
            <article key={business.id} className={panel + " space-y-3 text-sm [&_p]:break-words"}>
              <header className="flex flex-col items-start justify-between gap-3 border-b border-slate-100 pb-3 sm:flex-row dark:border-slate-700">
                <div className="w-full min-w-0 flex-1 sm:w-auto">
                  <h3 className="break-words text-base font-semibold">{business.name} · {business.kind}</h3>
                  <p className="mt-1 break-all text-sm text-slate-600 dark:text-slate-300">{business.owner?.email}</p>
                </div>
                <dl className="flex flex-wrap gap-2 text-xs">
                  {[["Verification", business.verification], ["Membership", business.membershipState === "pending_approval" ? "not active" : business.membershipState || business.membership]].map(([label, value]) =>
                    <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800">
                      <dt className="text-slate-500 dark:text-slate-300">{label}</dt><dd className="mt-0.5 font-semibold capitalize">{readable(value)}</dd>
                    </div>)}
                </dl>
              </header>
              {canManagePayments && business.latestPayment && <p>Latest payment: {readable(business.latestPayment.status)} · {businessPrice(business.latestPayment.amountPaisas)} · {business.latestPayment.id}</p>}
              {canManagePayments && business.orders.map((order) => <MembershipRefund key={order._id} order={order} process={process} businessId={business.id} />)}
              {membershipArea && business.eligibility && <p>Feature access: Auctions {business.eligibility.auctions ? "available" : "locked"} · Inspections {business.eligibility.inspections ? "available" : "locked"}. Review access in Dealer Management.</p>}
              {!membershipArea && featureControls(business.eligibility, business.owner?._id)}
              {business.profile && <p>{[business.profile.city, business.profile.address, business.profile.contact].filter(Boolean).join(" · ")}</p>}
              {!membershipArea && <Qualifications business={business} canDecide={canDecideVerification} process={process} />}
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
                <div className="my-3 space-y-3">
                  {(business.inspectionApplication.documentKinds || ["proof", ...(business.inspectionApplication.path === "unregistered" ? ["video"] : []), "support"]).map((kind) =>
                    <div key={kind} className="space-y-2"><EvidenceFile businessId={business.id} kind={kind} />
                      {business.inspectionApplication.documentKinds && <DocumentExpiry businessId={business.id} kind={kind} canDecide={canDecideVerification} process={process} expiresOn={business.inspectionApplication.documents?.find((row) => row.kind === kind)?.expiresOn} />}</div>)}
                </div>
                <RenewedDocuments businessId={business.id} canDecide={canDecideVerification} process={process} />
              </details>}
              <div className="flex flex-wrap gap-3 text-sm underline"><Link to={`/admin/dealers?tab=verification&owner=${business.owner?._id}`}>Open verification & access</Link>{canManagePayments && <><Link to={`/admin/settings?tab=memberships&view=members&owner=${business.owner?._id}`}>Open membership</Link><Link to={`/admin/payments?owner=${business.owner?._id}`}>Open payments</Link></>}</div>
              {termText(business) && <p>{termText(business)}</p>}
              {business.requiresActivationApproval && <p>Old activation hold. It ends when a free membership is granted or a verified payment starts the membership.</p>}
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
              <AccountDecision business={business} canDecide={canDecideVerification && !membershipArea} canGrant={canManagePayments} busy={reviewing || granting || requesting} run={runDecision(business.id)} />
              {!membershipArea && canDecideVerification && business.kind === "garage" && business.verification === "approved" && <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                process(async () => { await setPartner({ id: business.id, approved: !business.auctionPartner, reason: new FormData(form).get("reason") }).unwrap(); form.reset(); },
                  business.auctionPartner ? "Auction partner approval removed." : "Approved as an auction partner.", business.id);
              }}>
                <p className="w-full">Auction partner: <strong>{business.auctionPartner ? "approved" : "not approved"}</strong></p>
                <label className="min-w-0 flex-1 font-medium">Reason<input name="reason" required pattern=".*\S.*" maxLength={500} className={businessInput} /></label>
                <button className={inspectionSecondary} disabled={settingPartner}>{business.auctionPartner ? "Remove auction partner" : "Approve as auction partner"}</button>
              </form>}
              <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
                {canDecideVerification && !membershipArea && (decisions[business.verification] || []).map((value) => <button type="button" className={inspectionSecondary} key={value} onClick={() => setDecision({ id: business.id, verification: value, reason: "" })}>{verificationActions[value]}</button>)}
                {canManagePayments && !verificationArea && ["enabled", "suspended", "cancelled"].filter((value) => value !== business.membership).map((value) => <button type="button" className={inspectionSecondary} key={value} onClick={() => setDecision({ id: business.id, membership: value, reason: "" })}>{membershipActions[value]}</button>)}
              </div>
              {(canDecideVerification || canManagePayments) && decision?.id === business.id && <form className="space-y-2" onSubmit={(event) => {
                event.preventDefault();
                process(async () => { await review(decision).unwrap(); setDecision(null); }, "Decision recorded.", business.id);
              }}>
                <label>Decision reason<input required maxLength={500} className={businessInput} value={decision.reason} onChange={(event) => setDecision({ ...decision, reason: event.target.value })} /></label>
                <button className={businessButton} disabled={reviewing}>Confirm {decision.verification || decision.membership}</button>
              </form>}
              {feedback?.businessId === business.id && <p ref={feedbackElement} tabIndex={-1} role={feedback.type}
                className="rounded-lg border border-slate-300 bg-slate-50 p-3 dark:border-slate-600 dark:bg-slate-800">{feedback.text}</p>}
              {canManagePayments && <details className="group/accordion [&>summary]:min-h-11"><AccordionSummary>Payments and decision history</AccordionSummary>
                {business.orders.map((order) => <p className="break-all" key={order._id}>{order.productSnapshot.name} · {businessPrice(order.amountPaisas)} · {readable(order.status)} · {order.safepayTracker || order._id}</p>)}
                {business.history.map((entry) => <p key={entry._id}>{readable(entry.action)} · {pkDateTime(entry.at)} · {entry.reason} {entry.actor && `· ${entry.actor}`}</p>)}
              </details>}
            </article>
          ))}
          {!!data?.total && <div className={panel + " flex flex-wrap items-center justify-between gap-3 text-sm"}>
            <button type="button" className={inspectionSecondary} disabled={filters.page === 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous</button>
            <span>Page {filters.page}</span>
            <button type="button" className={inspectionSecondary} disabled={filters.page * 25 >= data.total} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next</button>
          </div>}
        </section>}
        {dialog}
      </main>
    </Layout>
  );
}
