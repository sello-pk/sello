import PromoCodeField from "../../payments/PromoCodeField";
import { VerifiedBusinessBadge } from "../../common/VerificationBadge";
import PaymentOptions, { openSafepay } from "../../payments/PaymentOptions";
import toast from "react-hot-toast";
import { useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { FaCheckCircle } from "react-icons/fa";
import { businessMembershipApi as api } from "../../../redux/services/businessMembershipApi";
import AccordionSummary from "../../common/AccordionSummary";
import { businessPrice, businessInput, businessButton, featureStatus } from "../../../utils/businessMembershipFormat";
const formatDate = (value) => new Date(value).toLocaleDateString("en-PK", { timeZone: "Asia/Karachi" });

/** One line of progress, so a dealer always sees where they are and what is next. */
function MembershipSteps({ business, paidPending }) {
  const submitted = Boolean(business?.inspectionApplication) && !business.inspectionApplication.requestedDocuments && business.verification !== "rejected";
  const approved = business?.verification === "approved";
  const done = [Boolean(business), submitted || approved, approved, Boolean(business?.badge)];
  const current = done.findIndex((value) => !value);
  const help = ["Enter your business name to begin.", "Upload your business documents below.", "SELLO is reviewing your documents. You will get a notification.",
    paidPending ? "Payment received. Your membership is being activated." : "Your documents are approved. Buy the membership below, or wait if SELLO is giving you a free membership."];
  if (current === -1) return null;
  return <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
    <ol aria-label="Membership steps" className="grid grid-cols-4 gap-1 text-center text-xs sm:text-sm">
      {["Business", "Documents", "Approval", "Membership"].map((label, index) => <li key={label} aria-current={index === current ? "step" : undefined} className="min-w-0">
        <span aria-hidden className={`mx-auto mb-1 grid size-8 place-items-center rounded-full font-semibold ${done[index] ? "bg-emerald-600 text-white" : index === current ? "bg-primary-500 text-slate-950" : "bg-slate-200 text-slate-600"}`}>{done[index] ? "✓" : index + 1}</span>
        <span className={index === current ? "font-semibold" : "text-slate-600"}>{label}</span><span className="sr-only">{done[index] ? " done" : ""}</span>
      </li>)}
    </ol>
    <p className="text-sm font-medium">{help[current]}</p>
  </div>;
}

function InspectionEvidenceForm({ business }) {
  const navigate = useNavigate();
  const [path, setPath] = useState(business.inspectionApplication?.path || "secp");
  const [message, setMessage] = useState("");
  const [submit, { isLoading }] = api.useSubmitInspectionEvidenceMutation();
  const needed = !business.inspectionApplication || Boolean(business.inspectionApplication.requestedDocuments) || business.verification === "rejected";
  return <details open={needed} className="group/accordion rounded-lg border p-4">
    <AccordionSummary>Business verification documents</AccordionSummary>
    {business.inspectionApplication?.requestedDocuments && <p role="status">Admin requested additional evidence. {business.inspectionApplication.requestedDocuments}</p>}
    <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={async (event) => {
      event.preventDefault();
      try {
        await submit(new FormData(event.currentTarget)).unwrap();
        toast.success("Evidence submitted. Business verification is pending Admin review.");
        navigate(`/${business.kind}/dashboard?tab=membership`, { replace: true });
      } catch (failure) {
        setMessage(failure?.data?.message || "Could not submit inspection evidence.");
      }
    }}>
      <label>Verification path
        <select className={businessInput} name="path" value={path} onChange={(event) => setPath(event.target.value)}>
          <option value="secp">SECP registered</option><option value="fbr">FBR registered</option>
          <option value="unregistered">Unregistered business</option>
        </select>
      </label>
      <label>Owner or authorized representative<input name="representative" className={businessInput} required maxLength={120} defaultValue={business.inspectionApplication?.representative} /></label>
      <label>City<input name="city" className={businessInput} required maxLength={100} defaultValue={business.profile?.city} /></label>
      <label>Business address<input name="address" className={businessInput} required maxLength={250} defaultValue={business.profile?.address} /></label>
      <label>Business contact<input name="contact" className={businessInput} required maxLength={40} defaultValue={business.profile?.contact} /></label>
      <label>{path === "unregistered" ? "Owner CNIC or identity document" : "Registration proof"}<input name="proof" type="file" className={businessInput} required accept=".pdf,.jpg,.jpeg,.png" /></label>
      <label>Last valid day of this document (optional)<input name="proofExpiresOn" type="date" className={businessInput} /></label>
      {path === "unregistered" && <label>Video of the business<input name="video" type="file" className={businessInput} required accept="video/mp4" /></label>}
      <label>{path === "unregistered" ? "Legal document, such as a rent agreement, property paper or trade licence" : "Supporting document (optional)"}<input name="support" type="file" className={businessInput} required={path === "unregistered"} accept=".pdf,.jpg,.jpeg,.png" /></label>
      <label>Last valid day of the legal or supporting document (optional)<input name="supportExpiresOn" type="date" className={businessInput} /></label>
      <p className="text-sm text-slate-500 sm:col-span-2">Evidence is private. Each file may be up to 6 MB, with 10 MB total.</p>
      <button disabled={isLoading} className={businessButton}>Submit evidence</button>
      {message && <p role="status">{message}</p>}
    </form>
  </details>;
}

const documentLabels = { proof: "Registration or identity proof", video: "Business video", support: "Legal or supporting document" };
const renewalLabels = { pending: "SELLO is checking it", approved: "Accepted", rejected: "Not accepted" };
/** For approved businesses: when each document ends, and a place to send a new copy. Nothing here stops bookings. */
function DocumentRenewals({ business }) {
  const { data: renewals = [] } = api.useMyDocumentRenewalsQuery();
  const [send, { isLoading }] = api.useSendDocumentRenewalMutation();
  const [message, setMessage] = useState("");
  const documents = business.inspectionApplication?.documents || [];
  return <details className="group/accordion rounded-xl border border-slate-200 p-4"><AccordionSummary>Your business documents</AccordionSummary>
    <ul className="mt-3 divide-y divide-slate-100 text-sm">{documents.map(({ kind, expiresOn }) => <li key={kind} className="flex flex-wrap justify-between gap-2 py-2"><span>{documentLabels[kind] || kind}</span>
      <span className={expiresOn && new Date(expiresOn) < new Date() ? "font-semibold text-red-800" : "text-slate-600"}>{expiresOn ? `Valid until ${formatDate(expiresOn)}` : "No expiry date"}</span></li>)}
      {renewals.filter((row, index) => row.status === "pending" || index < 3).map((row) => <li key={row._id} className="py-2">New copy of {(documentLabels[row.kind] || row.kind).toLowerCase()}, sent {formatDate(row.createdAt)}: <strong>{renewalLabels[row.status]}</strong>{row.reason && `. ${row.reason}`}</li>)}</ul>
    <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={async (event) => {
      event.preventDefault(); const form = event.currentTarget;
      try { await send(new FormData(form)).unwrap(); form.reset(); setMessage("New copy sent. SELLO will check it. Your bookings continue."); }
      catch (failure) { setMessage(failure?.data?.message || "Could not send the document."); }
    }}>
      <label>Which document?<select name="kind" className={businessInput}>{Object.entries(documentLabels).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</select></label>
      <label>Last valid day (optional)<input name="expiresOn" type="date" className={businessInput} /></label>
      <label className="sm:col-span-2">New copy (PDF, JPG or PNG up to 6 MB, or an MP4 video)<input name="document" type="file" required accept=".pdf,.jpg,.jpeg,.png,video/mp4" className={businessInput} /></label>
      <button className={businessButton} disabled={isLoading}>{isLoading ? "Sending…" : "Send new copy"}</button>
      {message && <p role="status" className="text-sm sm:col-span-2">{message}</p>}
    </form></details>;
}

export function GarageMediaForm({ media }) {
  const [upload, { isLoading }] = api.useUploadGarageMediaMutation();
  const [message, setMessage] = useState("");
  return <form className="space-y-3 rounded-lg border p-4" onSubmit={async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new FormData(form);
    for (const field of ["logo", "photos"]) {
      if (body.getAll(field).every((file) => !file.size)) body.delete(field);
    }
    if (!body.has("logo") && !body.has("photos")) return setMessage("Choose at least one image.");
    try {
      await upload(body).unwrap();
      form.reset();
      setMessage("Garage images saved.");
    } catch (failure) {
      setMessage(failure?.data?.message || "Unable to save the images.");
    }
  }}>
    <h3 className="font-semibold">Garage logo and photos</h3>
    {media?.logo && <img src={media.logo} alt="Current garage logo" className="h-16 w-16 rounded object-cover" />}
    <div className="flex flex-wrap gap-2">{media?.photos?.map((url) => <img key={url} src={url} alt="Current garage photo" className="h-16 w-24 rounded object-cover" />)}</div>
    <label className="block">Replace logo<input className={businessInput} type="file" accept="image/png,image/jpeg" name="logo" /></label>
    <label className="block">Replace photos (up to five)<input className={businessInput} type="file" accept="image/png,image/jpeg" name="photos" multiple /></label>
    <button className={businessButton} disabled={isLoading}>Save garage images</button>
    {message && <p role="status">{message}</p>}
  </form>;
}

export const BusinessProfileForm = ({ profile }) => {
  const [save, { isLoading }] = api.useUpdateBusinessProfileMutation();
  const [message, setMessage] = useState("");
  return (
      <form className="space-y-3 text-sm" onSubmit={async (event) => {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(event.currentTarget));
        for (const list of ["services", "qualifications", "inspectionEquipment"]) body[list] = body[list].split("\n").map((value) => value.trim()).filter(Boolean);
        try { await save(body).unwrap(); setMessage("Business profile saved."); }
        catch (error) { setMessage(error?.data?.message || "Could not save the business profile."); }
      }}>
        {Object.entries({ city: "City", address: "Business address", contact: "Public contact" }).map(([field, label]) => (
          <label key={field} className="block">{label}<input className={businessInput} name={field} defaultValue={profile?.[field] || ""} /></label>
        ))}
        <label className="block">Description<textarea className={businessInput} name="description" maxLength={1500} defaultValue={profile?.description || ""} /></label>
        <label className="block">Services (one per line)<textarea className={businessInput} name="services" defaultValue={profile?.services?.join("\n") || ""} /></label>
        <fieldset className="space-y-3 rounded-xl border border-slate-200 p-3"><legend className="px-1 font-semibold">For vehicle inspections (optional)</legend>
          <div className="grid gap-3 sm:grid-cols-3">{[["yearsExperience", "Years of experience", 70], ["inspectionStaff", "Number of inspection staff", 200], ["inspectionBays", "Number of inspection bays", 200]].map(([name, label, max]) =>
            <label key={name} className="block">{label}<input className={businessInput} type="number" min={0} max={max} step={1} inputMode="numeric" name={name} defaultValue={profile?.[name] ?? ""} /></label>)}</div>
          <label className="block">Qualifications (one per line)<textarea className={businessInput} rows={3} name="qualifications" defaultValue={profile?.qualifications?.join("\n") || ""} /></label>
          <p className="text-slate-600">Customers see these as stated by you, until SELLO has checked them.</p>
          <label className="block">Inspection equipment (one per line)<textarea className={businessInput} rows={3} name="inspectionEquipment" defaultValue={profile?.inspectionEquipment?.join("\n") || ""} /></label>
        </fieldset>
        <button className={businessButton} disabled={isLoading}>Save details</button>
        {message && <p role="status">{message}</p>}
      </form>
  );
};

function BusinessResaleTool() {
  const [calculate, { data, isLoading, error }] = api.useBusinessResaleMutation();
  return (
    <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      calculate({ make: form.get("make"), currentValue: Number(form.get("currentValue")), years: Number(form.get("years")) });
    }}>
      <h3 className="font-semibold">Business Resale Value</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <label>Vehicle make<input required name="make" className={businessInput} /></label>
        <label>Current value (PKR)<input required type="number" min="1" name="currentValue" className={businessInput} /></label>
        <label>Years<input required type="number" min="1" max="30" name="years" className={businessInput} /></label>
      </div>
      <button className={businessButton} disabled={isLoading}>Estimate resale value</button>
      {error && <p role="alert">{error.data?.message || "Estimate unavailable."}</p>}
      {data && <p role="status">Estimated resale value · {businessPrice(data.finalValue * 100)}</p>}
    </form>
  );
}

function BusinessPricing() {
  const [listing, selectListing] = useState("");
  const { currentData, isError, isLoading } = api.useBusinessPricingQuery();
  const comparison = api.useBusinessPricingQuery(listing, { skip: !listing });
  const market = comparison.currentData?.market;
  const askingPrice = (price) => businessPrice(Math.round(price * 100));
  return <section className="space-y-2 rounded-lg border p-4">
    <h3 className="font-semibold">Vehicle pricing insights</h3>
    {isLoading && <p>Loading inventory…</p>}
    {isError && <p role="alert">Inventory pricing is unavailable.</p>}
    {currentData?.inventory.length === 0 && <p>Add a vehicle to compare asking prices.</p>}
    {currentData?.inventory.length > 0 && <>
      <label className="block">Inventory vehicle
        <select className={businessInput} value={listing} onChange={(event) => selectListing(event.target.value)}>
          <option value="">Choose a vehicle</option>
          {currentData.inventory.map((vehicle) => <option value={vehicle._id} key={vehicle._id}>{vehicle.year} {vehicle.make} {vehicle.model} · {askingPrice(vehicle.price)}</option>)}
        </select>
      </label>
      {currentData.limited && <p>Showing your 100 most recently updated listings.</p>}
    </>}
    {comparison.isFetching && <p role="status">Looking up comparable listings…</p>}
    {comparison.isError && <p role="alert">Comparable listings are unavailable.</p>}
    {comparison.currentData && !comparison.isFetching && !comparison.isError && (market
      ? <div>
          <p>Average asking price {askingPrice(market.average)}</p>
          <p>Range {askingPrice(market.minimum)} to {askingPrice(market.maximum)}</p>
          <p>{market.count} active SELLO listings with the same make, model, year, and condition.</p>
        </div>
      : <p>No comparable active listings were found.</p>)}
  </section>;
}

export function BusinessTools({ disabledTools }) {
  const allow = (tool) => !disabledTools.includes(tool);
  const { currentData: customers, isError } = api.useBusinessCustomersQuery(undefined, { skip: !allow("customers") });
  const [save, { isLoading }] = api.useSaveBusinessCustomerMutation();
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");
  return (
    <div className="space-y-4">
      {allow("resale") && <BusinessResaleTool />}
      {allow("pricing") && <BusinessPricing />}
      {allow("customers") && <details className="group/accordion rounded-lg border p-4">
        <AccordionSummary>Customer records</AccordionSummary>
        {isError && <p role="alert">Customer records unavailable.</p>}
        {customers?.map((customer) => <div key={customer._id} className="my-2">
          <button className="underline" type="button" onClick={() => setSelected(customer)}>{customer.name} · {customer.vehicle}</button>
          {selected?._id === customer._id && customer.notes.map((note) => <p key={note._id}>{new Date(note.at).toLocaleDateString()} · {note.text}</p>)}
        </div>)}
        <form key={selected?._id || "new"} className="mt-3 space-y-2" onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          try {
            await save({ ...Object.fromEntries(new FormData(form)), id: selected?._id }).unwrap();
            setSelected(null); form.reset(); setError("");
          } catch (failure) { setError(failure?.data?.message || "Could not save customer."); }
        }}>
          {Object.entries({ name: "Customer name", contact: "Contact", vehicle: "Vehicle", note: "New relationship note" }).map(([key, label]) =>
            <label key={key} className="block">{label}<input className={businessInput} name={key} required={key === "name"} defaultValue={selected?.[key] || ""} /></label>)}
          <button className={businessButton} disabled={isLoading}>Save customer</button>
          {selected && <button type="button" className="ml-2 underline" onClick={() => setSelected(null)}>New customer</button>}
        </form>
        {error && <p role="alert">{error}</p>}
      </details>}
    </div>
  );
}

export default function BusinessMembershipPanel({ kind = "dealer" }) {
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = api.useMyBusinessMembershipQuery(undefined, {
    refetchOnMountOrArgChange: true, skipPollingIfUnfocused: true, pollingInterval: 30000,
  });
  const { data: plans = [] } = api.useBusinessPlansQuery();
  const [apply, { isLoading: applying }] = api.useApplyBusinessMembershipMutation();
  const [checkout, { isLoading: paying }] = api.useBusinessCheckoutMutation();
  const [sendReceipt] = api.useSendMembershipReceiptMutation();
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [price, setPrice] = useState(null);
  const [refreshPayment, { isLoading: checkingPayment }] = api.useRefreshBusinessPaymentMutation();
  const [error, setError] = useState("");
  const [searchParams] = useSearchParams();
  const [promoCode, setPromoCode] = useState("");
  const keys = useRef(new Map());
  const business = data?.business;
  const pending = data?.orders.find((order) => ["draft", "awaiting_payment"].includes(order.status));
  const paidPending = data?.orders.some((order) => order.status === "paid" && !order.fulfillment?.status);
  const checkoutReturn = searchParams.get("checkout");
  const returnedOrder = data?.orders.find((order) => order._id === searchParams.get("orderId"));
  const canPay = business?.verification === "approved";
  const stopped = Boolean(business) && (business.membership !== "enabled" || ["suspended", "revoked"].includes(business.verification));
  const refundRequested = data?.orders.some((order) => order.status === "paid" && order.membershipRefund?.status);
  const awaitingApproval = business?.verification !== "approved";
  const paymentStatus = !paidPending || !business ? null : refundRequested ? "A refund of your payment has been requested. SELLO will confirm when Safepay completes it." : business.membership !== "enabled"
    ? "Payment received. Contact support about your membership status."
    : awaitingApproval ? "Payment received. Admin approval is pending."
      : "Payment received. Membership activation is in progress.";
  const status = !business ? "No Membership" : business.membership !== "enabled" ? business.membership :
    business.badge ? "Active" : paidPending ? (business.verification === "approved" ? "Activation pending" : "Verification pending") : pending || data?.orders.some((order) => order.status === "manual_review") ? "Payment Pending" : business.expiresAt && new Date(business.expiresAt) <= new Date()
      ? "Expired" : business.verification !== "approved" ? (business.inspectionApplication && !business.inspectionApplication.requestedDocuments && business.verification === "pending" ? "Documents under review" : "Documents needed") : "No Membership";
  const plan = plans[0];
  // A plan is offered only when paying makes sense: no current term, or its final 7 days.
  const offerPlan = Boolean(business) && !paidPending && !data?.orders.some((order) => order.status === "manual_review") && business.membership === "enabled" && ["approved", "pending"].includes(business.verification) && business.canRenew;
  const checking = data?.orders.find((order) => order.status === "manual_review");
  const refused = !checking && data?.orders[0]?.status === "rejected" ? data.orders[0] : null;
  // The same key is used again for the same choice, so a double tap never makes two orders.
  const attempt = async (planId, orderId, work) => {
    setError("");
    const code = orderId ? "" : promoCode;
    const keyName = `${planId}|${code}`;
    if (!keys.current.has(keyName)) keys.current.set(keyName, crypto.randomUUID());
    try { return await work(code, keys.current.get(keyName)); }
    catch (failure) {
      if (failure?.status === 409) { keys.current.clear(); refetch(); }
      throw failure;
    }
  };
  const payByCard = (planId, orderId) => attempt(planId, orderId, async (code, key) =>
    openSafepay((await checkout({ planId, orderId, promoCode: code, key }).unwrap()).url));
  const payByReceipt = (planId, orderId, { method, reference, receipt }) => attempt(planId, orderId, async (code, key) => {
    const body = new FormData();
    Object.entries({ planId, orderId, promoCode: code, method, reference }).forEach(([name, value]) => { if (value) body.append(name, value); });
    body.append("receipt", receipt);
    await sendReceipt({ key, body }).unwrap();
    keys.current.clear();
    setPaymentOpen(false);
    toast.success("Receipt sent. SELLO will check the money and notify you.");
  });
  return (
    <section className="min-w-0 space-y-5 rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-sm sm:p-6 [&_label]:text-sm [&_label]:font-medium">
      <h2 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
        Business Membership {business?.verification === "approved" && <VerifiedBusinessBadge size="sm" />}
      </h2>
      {isLoading && <p role="status">Checking membership…</p>}
      {isError && <button type="button" onClick={() => refetch()} className="underline">Could not load membership. Retry</button>}
      {data && <p className="inline-flex rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold capitalize text-slate-700">{status}</p>}
      {checkoutReturn === "cancelled" && !business?.badge && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm">Payment was cancelled. You were not charged by SELLO, and you can try again below.</p>}
      {checkoutReturn === "returned" && returnedOrder && <p role="status" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">{returnedOrder.fulfillment?.status === "active"
        ? "Payment successful. Your membership is active." : returnedOrder.status === "paid" ? "Payment successful." : returnedOrder.status === "awaiting_payment"
          ? "We are confirming your payment with Safepay. This page updates by itself; please do not pay twice." : `Payment ${returnedOrder.status.replaceAll("_", " ")}.`}</p>}
      {data && !stopped && <MembershipSteps business={business} paidPending={paidPending} />}
      {data && !business && (
        <form className="space-y-3" onSubmit={async (event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          try { await apply({ kind, name: values.get("name"), providerType: values.get("providerType") || undefined }).unwrap(); setError("");
            toast.success("Application submitted. Business verification is pending Admin review.");
            navigate(`/${kind}/dashboard?tab=membership`, { replace: true }); }
          catch (failure) { setError(failure?.data?.message || "Could not create the application."); }
        }}>
          <label>Business name<input name="name" maxLength={120} required className={businessInput} /></label>
          {kind === "garage" && <label className="block">Business type<select name="providerType" defaultValue="" className={businessInput}>
            <option value="">Garage or workshop</option><option value="professional">Professional inspection provider</option></select></label>}
          <p className="text-sm text-slate-600">{kind === "dealer" ? "SELLO checks your business documents first. After approval you buy the membership, unless SELLO gives you a free membership." : "SELLO checks your documents first. After approval you buy the membership, unless SELLO gives you a free membership."}</p>
          <button disabled={applying} className={businessButton}>Request {kind === "garage" ? "Garage" : "Business"} Membership</button>
        </form>
      )}
      {business && (
        <>
          {business.badge && <p className="text-sm">{business.noExpiry ? "Free membership with no expiry date. You do not need to pay or renew." :
            `${business.free ? "Free membership" : business.planSnapshot?.name || "Membership"} from ${formatDate(business.startsAt)} to ${formatDate(business.expiresAt)}.`}</p>}
          {!business.badge && business.expiresAt && new Date(business.expiresAt) <= new Date() && <p className="text-sm">Your membership ended on {formatDate(business.expiresAt)}.</p>}
          {business.verification !== "approved" && business.verification !== "pending" && <p className="text-sm">Documents <strong>{business.verification}</strong>{business.verificationReason && `: ${business.verificationReason}`}</p>}
          {(business.verification === "approved" || data.eligibility?.auctions) && <ul className="grid gap-3 sm:grid-cols-2">{[["auctions", "Auctions"], ["inspections", "Vehicle inspections"]].map(([key, label]) => {
            const feature = featureStatus(key, data);
            return <li key={key} className="rounded-xl border border-slate-200 p-3 text-sm"><p className="font-semibold">{label} <span className={feature.open ? "text-emerald-700" : "text-slate-600"}>· {feature.open ? "Available" : "Locked"}</span></p>
              {!feature.open && <p className="mt-1 text-slate-600">{feature.reason}</p>}</li>;
          })}</ul>}
          {["pending", "rejected"].includes(business.verification) && <InspectionEvidenceForm business={business} />}
          {business.verification === "approved" && <DocumentRenewals business={business} />}
          {paymentStatus && <p role="status" className="rounded-xl border border-primary-200 bg-primary-50 px-4 py-3 text-sm">{paymentStatus}</p>}
          {checking && <p role="status" className="rounded-xl border border-primary-200 bg-primary-50 px-4 py-3 text-sm">SELLO is checking your {checking.manualPayment?.method?.replace("_", " ")} payment of {businessPrice(checking.amountPaisas)} (transaction {checking.manualPayment?.reference}). Your membership starts after the check. Please do not pay again.</p>}
          {refused && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">Your last payment could not be confirmed. {refused.manualPayment?.reason}</p>}
          {pending && business.canRenew && <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
            <p>Pending payment · {pending.productSnapshot?.name} · {businessPrice(pending.amountPaisas)}</p>
            <p>If you already paid, check payment status before trying again.</p>
            <button type="button" className={businessButton} disabled={checkingPayment || paying} onClick={async () => {
              setError("");
              try { await refreshPayment(pending._id).unwrap(); await refetch(); }
              catch (failure) { setError(failure?.data?.message || "Could not verify payment status. Please do not pay again until it is confirmed."); }
            }}>{checkingPayment ? "Checking payment…" : "Check payment status"}</button>
            {pending.product && business.membership === "enabled" && ["pending", "approved"].includes(business.verification) &&
              <button type="button" className={businessButton} disabled={checkingPayment || paying} onClick={() => setPaymentOpen((open) => !open)}>{paymentOpen ? "Hide payment options" : "Resume payment"}</button>}
            {paymentOpen && pending.product && <PaymentOptions amountText={businessPrice(pending.amountPaisas)} onSafepay={() => payByCard(pending.product, pending._id)} onManual={(payment) => payByReceipt(pending.product, pending._id, payment)} />}
          </div>}
          {business.badge && !business.noExpiry && business.canRenew && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm">Your membership ends on {formatDate(business.expiresAt)}. Renew now to keep auctions and inspections open.</p>}
          {offerPlan && data.checkoutEnabled === false && !pending && <p>New membership checkout is paused.</p>}
          {offerPlan && (plan ? <article className="space-y-3 rounded-xl border border-slate-200 p-4 sm:max-w-md sm:p-5">
            <h3 className="font-semibold">{plan.name} · {plan.durationDays} days</h3>
            {plan.discountPaisas > 0 && <p className="text-sm">{businessPrice(plan.pricePaisas)} less {businessPrice(plan.discountPaisas)}</p>}
            <p className="text-2xl font-bold tracking-tight">{businessPrice(plan.pricePaisas - plan.discountPaisas)}</p>
            {(plan.benefits || []).length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm">{plan.benefits.map((benefit) => <li key={benefit}>{benefit}</li>)}</ul>}
            {!canPay && <p className="text-sm text-slate-600">You can pay after SELLO approves your documents.</p>}
            {canPay && !pending && data.checkoutEnabled !== false && <PromoCodeField product="membership" amount={(plan.pricePaisas - plan.discountPaisas) / 100} disabled={paying} onChange={(code, amount) => { setPromoCode(code); setPrice(amount ?? null); }} />}
            {!pending && !checking && canPay && data.checkoutEnabled !== false && (paymentOpen
              ? <PaymentOptions amountText={businessPrice(promoCode && price != null ? Math.round(price * 100) : plan.pricePaisas - plan.discountPaisas)} onSafepay={() => payByCard(plan._id)} onManual={(payment) => payByReceipt(plan._id, null, payment)} />
              : <button type="button" className={businessButton + " w-full"} onClick={() => setPaymentOpen(true)}>{business.badge ? "Renew membership" : "Continue to payment"}</button>)}
          </article> : <p className="text-sm text-slate-600">The paid plan is not on sale right now. Contact SELLO about your membership.</p>)}
          <details className="group/accordion rounded-xl border border-slate-200 p-4"><AccordionSummary>Membership payment history</AccordionSummary><div className="mt-3 divide-y divide-slate-100">
          {data.orders.map((order) => <p className="break-words py-3 text-sm" key={order._id}>{order.productSnapshot.name} · {businessPrice(order.amountPaisas)} · {order.status.replaceAll("_", " ")}</p>)}
          {data.orders.length === 0 && <p className="text-sm text-slate-500">No payments yet.</p>}</div></details>
        </>
      )}
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </section>
  );
}
