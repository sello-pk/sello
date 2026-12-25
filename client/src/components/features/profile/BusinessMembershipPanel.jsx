import toast from "react-hot-toast";
import { useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { FaCheckCircle } from "react-icons/fa";
import { businessMembershipApi as api } from "../../../redux/services/businessMembershipApi";
import { exportToCSV } from "../../../utils/exportUtils";
import AccordionSummary from "../../common/AccordionSummary";
import { businessPrice, businessInput, businessButton } from "../../../utils/businessMembershipFormat";
const formatDate = (value) => new Date(value).toLocaleDateString("en-PK", { timeZone: "Asia/Karachi" });

/** One line of progress, so a dealer always sees where they are and what is next. */
function MembershipSteps({ business, paidPending }) {
  const submitted = Boolean(business?.inspectionApplication) && !business.inspectionApplication.requestedDocuments && business.verification !== "rejected";
  const approved = business?.verification === "approved";
  const done = [Boolean(business), submitted || approved, approved, Boolean(business?.badge || paidPending), Boolean(business?.badge)];
  const current = done.findIndex((value) => !value);
  const help = ["Enter your business name to begin.", "Upload your business documents below.", "SELLO is reviewing your documents. You will get a notification.",
    "Your documents are approved. Choose a plan and pay.", "Payment received. Your membership is being activated."];
  return <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
    <ol aria-label="Membership steps" className="grid grid-cols-5 gap-1 text-center text-xs sm:text-sm">
      {["Business", "Documents", "Approval", "Payment", "Active"].map((label, index) => <li key={label} aria-current={index === current ? "step" : undefined} className="min-w-0">
        <span aria-hidden className={`mx-auto mb-1 grid size-8 place-items-center rounded-full font-semibold ${done[index] ? "bg-emerald-600 text-white" : index === current ? "bg-primary-500 text-slate-950" : "bg-slate-200 text-slate-600"}`}>{done[index] ? "✓" : index + 1}</span>
        <span className={index === current ? "font-semibold" : "text-slate-600"}>{label}</span><span className="sr-only">{done[index] ? " done" : ""}</span>
      </li>)}
    </ol>
    <p className="text-sm font-medium">{current === -1 ? "Your membership is active. Auctions and inspections follow your business type." : help[current]}</p>
  </div>;
}

function InspectionEvidenceForm({ business }) {
  const navigate = useNavigate();
  const [path, setPath] = useState(business.inspectionApplication?.path || "secp");
  const [message, setMessage] = useState("");
  const [submit, { isLoading }] = api.useSubmitInspectionEvidenceMutation();
  return <details className="group/accordion rounded-lg border p-4">
    <AccordionSummary>Business verification documents</AccordionSummary>
    {business.inspectionApplication?.requestedDocuments && <p role="status">Admin requested additional evidence. {business.inspectionApplication.requestedDocuments}</p>}
    <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={async (event) => {
      event.preventDefault();
      try {
        await submit(new FormData(event.currentTarget)).unwrap();
        toast.success("Evidence submitted. Business verification is pending Admin review.");
        navigate(business.kind === "dealer" ? "/dealer/dashboard?tab=membership" : "/business-membership", { replace: true });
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
      {path === "unregistered" && <label>Video of the business<input name="video" type="file" className={businessInput} required accept="video/mp4" /></label>}
      <label>{path === "unregistered" ? "Legal document, such as a rent agreement, property paper or trade licence" : "Supporting document (optional)"}<input name="support" type="file" className={businessInput} required={path === "unregistered"} accept=".pdf,.jpg,.jpeg,.png" /></label>
      <p className="text-sm text-slate-500 sm:col-span-2">Evidence is private. Each file may be up to 6 MB, with 10 MB total.</p>
      <button disabled={isLoading} className={businessButton}>Submit evidence</button>
      {message && <p role="status">{message}</p>}
    </form>
  </details>;
}

function GarageMediaForm({ media }) {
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

const BusinessProfileForm = ({ profile }) => {
  const [save, { isLoading }] = api.useUpdateBusinessProfileMutation();
  const [message, setMessage] = useState("");
  return (
    <details className="group/accordion">
      <AccordionSummary>Edit public business details</AccordionSummary>
      <form className="mt-3 space-y-3" onSubmit={async (event) => {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(event.currentTarget));
        body.services = body.services.split("\n").map((value) => value.trim()).filter(Boolean);
        try { await save(body).unwrap(); setMessage("Business profile saved."); }
        catch (error) { setMessage(error?.data?.message || "Could not save the business profile."); }
      }}>
        {Object.entries({ city: "City", address: "Business address", contact: "Public contact" }).map(([field, label]) => (
          <label key={field} className="block">{label}<input className={businessInput} name={field} defaultValue={profile?.[field] || ""} /></label>
        ))}
        <label className="block">Description<textarea className={businessInput} name="description" maxLength={1500} defaultValue={profile?.description || ""} /></label>
        <label className="block">Services (one per line)<textarea className={businessInput} name="services" defaultValue={profile?.services?.join("\n") || ""} /></label>
        <button className={businessButton} disabled={isLoading}>Save details</button>
        {message && <p role="status">{message}</p>}
      </form>
    </details>
  );
};

export function BusinessResaleTool() {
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
  const exportInventory = () => {
    const columns = ["make", "model", "year", "condition", "pricePKR", "city", "status", "views"];
    const rows = currentData.inventory.map(({ price, ...vehicle }) => Object.fromEntries(columns.map((column) => {
      const value = column === "pricePKR" ? price : vehicle[column];
      return [column, typeof value === "string" && /^[\s=+@-]/.test(value) ? "'" + value : value];
    })));
    exportToCSV(rows, columns, "business-inventory");
  };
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
      {currentData.limited && <p>Showing and exporting the 100 most recently updated listings.</p>}
      <button type="button" className="underline" onClick={exportInventory}>Download inventory report (CSV)</button>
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

function BusinessTools({ disabledTools }) {
  const allow = (tool) => !disabledTools.includes(tool);
  const { currentData: overview } = api.useBusinessOverviewQuery(undefined, { skip: !allow("overview") });
  const { currentData: customers, isError } = api.useBusinessCustomersQuery(undefined, { skip: !allow("customers") });
  const [save, { isLoading }] = api.useSaveBusinessCustomerMutation();
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");
  return (
    <div className="space-y-4">
      {allow("overview") && overview && <div className="rounded-lg border p-4">
        <h3 className="font-semibold">Inventory performance</h3>
        {overview.inventory.map((entry) => <p key={entry._id} className="capitalize">{entry._id} · {entry.listings} listings · {entry.views} views</p>)}
        {allow("customers") && <p>{overview.customers} customer records</p>}
        <Link className="mr-4 underline" to="/my-listings">Manage inventory</Link>
        <Link className="underline" to="/my-chats">Customer inquiries</Link>
      </div>}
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

export default function BusinessMembershipPanel({ kind = "dealer", onManage }) {
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = api.useMyBusinessMembershipQuery(undefined, {
    refetchOnMountOrArgChange: true, pollingInterval: 30000,
  });
  const { data: plans = [] } = api.useBusinessPlansQuery(undefined, { skip: Boolean(onManage) });
  const [apply, { isLoading: applying }] = api.useApplyBusinessMembershipMutation();
  const [checkout, { isLoading: paying }] = api.useBusinessCheckoutMutation();
  const [refreshPayment, { isLoading: checkingPayment }] = api.useRefreshBusinessPaymentMutation();
  const [error, setError] = useState("");
  const [searchParams] = useSearchParams();
  const keys = useRef(new Map());
  const [showAllPlans, setShowAllPlans] = useState(false);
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
      : business.requiresActivationApproval ? "Payment received. Contact support to activate your existing membership application."
        : "Payment received. Membership activation is in progress.";
  const status = !business ? "No Membership" : business.membership !== "enabled" ? business.membership :
    business.badge ? "Active" : paidPending ? (business.verification === "approved" ? "Activation pending" : "Verification pending") : pending ? "Payment Pending" : business.expiresAt && new Date(business.expiresAt) <= new Date()
      ? "Expired" : business.verification !== "approved" ? "Verification Pending" : "No Membership";
  if (onManage) {
    return (
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:px-5" aria-label="Business membership status">
        <div>
          <h2 className="font-semibold text-slate-900">Business Membership</h2>
          {isLoading && <p className="mt-1 text-sm text-slate-600" role="status">Checking membership…</p>}
          {isError && <button type="button" className="mt-1 text-sm text-slate-700 underline" onClick={refetch}>Could not load membership. Retry</button>}
          {data && !isError && (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
              <span className={`rounded-full px-2.5 py-0.5 font-medium capitalize ${business?.badge ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>{status}</span>
              {business?.badge && business.expiresAt && <span>Expires {formatDate(business.expiresAt)}</span>}
              {paymentStatus && <p role="status" className="rounded-xl border border-primary-200 bg-primary-50 px-4 py-3 text-sm">{paymentStatus}</p>}
            </div>
          )}
        </div>
        <button type="button" onClick={onManage} className="inline-flex min-h-11 items-center rounded-lg border border-slate-200 px-3.5 text-sm font-semibold text-slate-800 hover:border-primary-300 hover:bg-primary-50 focus-visible:outline-2 focus-visible:outline-primary-500">
          Manage membership
        </button>
      </section>
    );
  }
  const pay = async (plan, orderId) => {
    setError("");
    try {
      if (!keys.current.has(plan._id)) keys.current.set(plan._id, crypto.randomUUID());
      const { url } = await checkout({ planId: plan._id, orderId, key: keys.current.get(plan._id) }).unwrap();
      const next = new URL(url);
      if (!["https://sandbox.api.getsafepay.com", "https://api.getsafepay.com"].includes(next.origin)) throw Error("Invalid checkout URL.");
      window.location.assign(next.href);
    } catch (failure) {
      if (failure?.status === 409) {
        keys.current.delete(plan._id);
        refetch();
      }
      setError(failure?.data?.message || failure.message || "Could not start checkout.");
    }
  };
  return (
    <section className="min-w-0 space-y-5 rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-sm sm:p-6 [&_label]:text-sm [&_label]:font-medium">
      <h2 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
        Business Membership {business?.badge && <span className="inline-flex items-center gap-1 text-sm text-blue-700"><FaCheckCircle /> Verified Business</span>}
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
            navigate(kind === "dealer" ? "/dealer/dashboard?tab=membership" : "/business-membership", { replace: true }); }
          catch (failure) { setError(failure?.data?.message || "Could not create the application."); }
        }}>
          <label>Business name<input name="name" maxLength={120} required className={businessInput} /></label>
          {kind === "garage" && <label className="block">Business type<select name="providerType" defaultValue="" className={businessInput}>
            <option value="">Garage or workshop</option><option value="professional">Professional inspection provider</option></select></label>}
          <p className="text-sm text-slate-600">{kind === "dealer" ? "Your account is already a Dealer. Request Business Membership and business verification here." : "SELLO checks your documents first. After approval you pay for a plan, unless Admin gives you a free membership."}</p>
          <button disabled={applying} className={businessButton}>Request {kind === "garage" ? "Garage" : "Business"} Membership</button>
        </form>
      )}
      {business && (
        <>
          <p className="text-sm text-slate-600">Business verification · {business.verification}</p>
          {business.verificationReason && <p>{business.verificationReason}</p>}
          {["pending", "rejected"].includes(business.verification) && <InspectionEvidenceForm business={business} />}
          {paymentStatus && <p role="status" className="rounded-xl border border-primary-200 bg-primary-50 px-4 py-3 text-sm">{paymentStatus}</p>}
          {business.planSnapshot && <p>{business.planSnapshot.name} · {business.complimentaryUntil === business.expiresAt
            ? "Free membership" : businessPrice(business.planSnapshot.pricePaisas - (business.planSnapshot.discountPaisas ?? 0))}</p>}
          {pending && <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
            <p>Pending payment · {pending.productSnapshot?.name} · {businessPrice(pending.amountPaisas)}</p>
            <p>If you already paid, check payment status before trying again.</p>
            <button type="button" className={businessButton} disabled={checkingPayment || paying} onClick={async () => {
              setError("");
              try { await refreshPayment(pending._id).unwrap(); await refetch(); }
              catch (failure) { setError(failure?.data?.message || "Could not verify payment status. Please do not pay again until it is confirmed."); }
            }}>{checkingPayment ? "Checking payment…" : "Check payment status"}</button>
            {pending.product && business.membership === "enabled" && ["pending", "approved"].includes(business.verification) &&
              <button type="button" className={businessButton} disabled={checkingPayment || paying || data.checkoutAvailable === false} onClick={() => pay({ _id: pending.product }, pending._id)}>Resume payment</button>}
          </div>}
          {business.startsAt && <p>Started {formatDate(business.startsAt)} · Expires {formatDate(business.expiresAt)}</p>}
          {business.badge && new Date(business.expiresAt) - Date.now() < 7 * 86400000 && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm">Renew before {formatDate(business.expiresAt)}. Auctions and inspections stop on that date.</p>}
          {business.planSnapshot?.benefits?.map((benefit) => <p key={benefit}>{benefit}</p>)}
          <BusinessProfileForm key={business.id} profile={business.profile} />
          {business.kind === "garage" && business.badge && <GarageMediaForm media={business.garageMedia} />}
          {business.badge && <><Link to={`/businesses/${business.id}`} className="text-blue-700 underline">View public business profile</Link><BusinessTools disabledTools={business.disabledTools || []} /></>}
          {data.checkoutEnabled === false && !pending && <p>New membership checkout is paused.</p>}
          {data.checkoutAvailable === false && <p role="status">Online payment is currently unavailable. Please contact support or try again later.</p>}
          {!paidPending && business.membership === "enabled" && ["approved", "pending"].includes(business.verification) && (
            <div className="grid gap-4 sm:grid-cols-2">
              <h3 className="text-base font-semibold sm:col-span-2">Membership plans</h3>
              {!canPay && <p className="text-sm text-slate-600 sm:col-span-2">You can pay after SELLO approves your documents.</p>}
              {plans.length === 0 && <p className="text-sm text-slate-600 sm:col-span-2">No plans are available right now. Please contact support.</p>}
              {plans.slice(0, showAllPlans ? plans.length : 4).map((plan) => (
                <article className="flex min-w-0 flex-col gap-3 rounded-xl border border-slate-200 p-4 sm:p-5" key={plan._id}>
                  <h3 className="font-semibold">{plan.name} · {plan.durationDays} days</h3>
                  {plan.discountPaisas > 0 && <p>{businessPrice(plan.pricePaisas)} less {businessPrice(plan.discountPaisas)}</p>}
                  <p className="text-2xl font-bold tracking-tight">{businessPrice(plan.pricePaisas - plan.discountPaisas)}</p>
                  {(plan.benefits || []).map((benefit) => <p key={benefit}>{benefit}</p>)}
                  <button type="button" className={businessButton + " mt-auto w-full"} disabled={paying || !canPay || Boolean(pending) || data.checkoutEnabled === false || data.checkoutAvailable === false} onClick={() => pay(plan)}> {business.badge ? "Renew with Safepay" : "Continue to Safepay"}</button>
                </article>
              ))}
              {plans.length > 4 && <button type="button" aria-expanded={showAllPlans} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-50 sm:col-span-2" onClick={() => setShowAllPlans(!showAllPlans)}>
                {showAllPlans ? "Show fewer plans" : `Show all ${plans.length} plans`}
              </button>}
            </div>
          )}
          <details className="group/accordion rounded-xl border border-slate-200 p-4"><AccordionSummary>Payment history</AccordionSummary><div className="mt-3 divide-y divide-slate-100">
          {data.orders.map((order) => <p className="break-words py-3 text-sm" key={order._id}>{order.productSnapshot.name} · {businessPrice(order.amountPaisas)} · {order.status.replaceAll("_", " ")}</p>)}
          {data.orders.length === 0 && <p className="text-sm text-slate-500">No payments yet.</p>}</div></details>
        </>
      )}
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </section>
  );
}
