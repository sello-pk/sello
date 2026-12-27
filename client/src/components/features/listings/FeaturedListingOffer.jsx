import PromoCodeField from "../../payments/PromoCodeField";
import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  useCreateFeaturedOrderMutation,
  useGetFeaturedPackagesQuery,
  useStartFeaturedCheckoutMutation,
  useSubmitFeaturedReceiptMutation,
} from "../../../redux/services/api";

export const featuredCheckoutEnabled = import.meta.env.VITE_FEATURED_CHECKOUT === "true" ||
  (import.meta.env.DEV && import.meta.env.VITE_FEATURED_SANDBOX_CHECKOUT === "true");

const priceFormat = new Intl.NumberFormat("en-PK", { style: "currency", currency: "PKR" });
const methodLabels = { safepay: "Safepay", jazzcash: "JazzCash", easypaisa: "Easypaisa", bank_transfer: "Bank transfer" };
const placementLabels = { homepage: "Homepage", search: "Search results", category: "Category pages" };
const formatPrice = (paisas) => priceFormat.format(paisas / 100);
const formatDuration = (days) => `${days} ${days === 1 ? "day" : "days"}`;

const FeaturedListingOffer = ({ car, initiallyOpen = false }) => {
  const [open, setOpen] = useState(initiallyOpen);
  const [packageId, setPackageId] = useState("");
  const [paymentOrder, setPaymentOrder] = useState(null);
  const [method, setMethod] = useState("");
  const [receipt, setReceipt] = useState(null);
  const [reference, setReference] = useState("");
  const [error, setError] = useState("");
  const [promo, setPromo] = useState({ code: "", price: null });
  const orderKeys = useRef(new Map());
  const submitting = useRef(false);
  const dialog = useRef(null);
  const titleId = useId();
  const selectId = useId();
  const methodId = useId();
  const navigate = useNavigate();
  const eligible = featuredCheckoutEnabled && car?.status === "active" &&
    car.isApproved !== false && !car.isSold && !car.saleInProgress && !car.featured;
  const { data, isLoading, isError, refetch } = useGetFeaturedPackagesQuery(undefined, {
    skip: !eligible || !open,
    refetchOnMountOrArgChange: true,
  });
  const [createOrder, { isLoading: creating }] = useCreateFeaturedOrderMutation();
  const [startCheckout, { isLoading: starting }] = useStartFeaturedCheckoutMutation();
  const [submitReceipt, { isLoading: uploading }] = useSubmitFeaturedReceiptMutation();
  const busy = creating || starting || uploading;
  const packages = data?.packages || [];
  const methods = data?.paymentMethods || [];
  const selectedMethod = methods.find((item) => item.id === method);
  const selected = packages.find((pkg) => pkg._id === packageId);
  const details = paymentOrder?.productSnapshot || selected;
  const discount = details?.discountPaisas ?? 0;
  const payable = paymentOrder?.amountPaisas ?? (details ? details.pricePaisas - discount : 0);

  useEffect(() => {
    if (open && eligible && !dialog.current?.open) dialog.current?.showModal();
  }, [open, eligible]);

  const close = () => dialog.current?.close();

  const continueToPayment = async () => {
    if (!selected || methods.length === 0 || submitting.current) return;
    submitting.current = true;
    setError("");
    try {
      const key = `${packageId}|${promo.code}`;
      const expected = promo.code ? Math.round(promo.price * 100) : selected.pricePaisas - discount;
      if (!orderKeys.current.has(key)) {
        orderKeys.current.set(key, window.crypto.randomUUID());
      }
      const order = await createOrder({
        carId: car._id,
        packageId,
        promoCode: promo.code || undefined,
        idempotencyKey: orderKeys.current.get(key),
      }).unwrap();
      if (["cancelled", "expired", "rejected"].includes(order.status)) {
        orderKeys.current.delete(`${packageId}|${promo.code}`);
        setError("This order has closed. Submit again to start a new order.");
        return;
      }
      if (order.status === "manual_review") {
        navigate(`/profile?checkout=manual&orderId=${order._id}`);
        return;
      }
      if (order.currency !== "PKR" || order.amountPaisas !== expected ||
          order.productSnapshot?.durationDays !== selected.durationDays) {
        orderKeys.current.delete(`${packageId}|${promo.code}`);
        await refetch();
        setError("The package terms changed. Review the updated duration and price before continuing.");
        return;
      }
      setPaymentOrder(order);
    } catch (err) {
      setError(err?.data?.message || "Could not prepare your order. Please try again.");
    } finally {
      submitting.current = false;
    }
  };

  const backToPackages = () => {
    setPaymentOrder(null);
    setMethod("");
    setReceipt(null);
    setReference("");
    setError("");
  };

  const pay = async () => {
    if (!paymentOrder || !selectedMethod || submitting.current) return;
    if (method !== "safepay" && (!receipt || !reference.trim())) return;
    submitting.current = true;
    setError("");
    try {
      if (method !== "safepay") {
        const body = new FormData();
        body.append("method", method);
        body.append("reference", reference.trim());
        body.append("receipt", receipt);
        await submitReceipt({ orderId: paymentOrder._id, body }).unwrap();
        navigate(`/profile?checkout=manual&orderId=${paymentOrder._id}`);
        return;
      }
      const { url } = await startCheckout(paymentOrder._id).unwrap();
      const checkoutUrl = new URL(url);
      if (!["https://sandbox.api.getsafepay.com", "https://api.getsafepay.com"].includes(checkoutUrl.origin)) {
        throw new Error("Unexpected Safepay checkout URL");
      }
      window.location.assign(checkoutUrl.href);
    } catch (err) {
      setError(err?.data?.message || "Checkout is unavailable. Please try again.");
    } finally {
      submitting.current = false;
    }
  };

  if (!eligible) return null;

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="rounded-lg border border-primary-500 px-4 py-2 text-sm font-semibold text-gray-900 hover:bg-gray-50"
      >
        Make Featured
      </button>
      {open && (
        <dialog
          ref={dialog}
          aria-labelledby={titleId}
          onClose={() => { setOpen(false); backToPackages(); }}
          onCancel={(event) => { if (submitting.current) event.preventDefault(); }}
          onKeyDown={(event) => event.stopPropagation()}
          className="m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/55 sm:p-6"
        >
          <h2 id={titleId} className="mb-2 text-xl font-bold">Make Your Vehicle Featured</h2>
          <div className="space-y-4 text-sm">
            <p className="text-slate-600">Give your listing more visibility in the placements included with your package. Featured placement starts after payment is verified.</p>
            {!paymentOrder && isLoading ? (
              <p role="status">Loading Featured packages…</p>
            ) : isError ? (
              <div role="alert">
                Could not load packages.{" "}
                <button type="button" className="underline" onClick={refetch}>Retry</button>
              </div>
            ) : !paymentOrder && packages.length === 0 ? (
              <p role="status">This app has no active Featured packages. You can keep your standard listing and check back later.</p>
            ) : (
              <>
                {!paymentOrder && (
                  <div className="space-y-2">
                    <label htmlFor={selectId} className="block font-medium">Featured duration</label>
                    <select
                      id={selectId}
                      value={packageId}
                      disabled={busy}
                      onChange={(event) => { setPackageId(event.target.value); setPromo({ code: "", price: null }); setError(""); }}
                      className="w-full rounded-lg border border-gray-300 bg-white p-2.5 text-gray-900"
                    >
                      <option value="">Select a duration</option>
                      {packages.map((pkg) => (
                        <option key={pkg._id} value={pkg._id}>
                          {formatDuration(pkg.durationDays)} · {pkg.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {details && (
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4" aria-live="polite" aria-atomic="true">
                    <p className="font-semibold">{details.name} · {formatDuration(details.durationDays)}</p>
                    {details.placements?.length > 0 && <p>Placement: {details.placements.map((placement) => placementLabels[placement] || placement).join(", ")}</p>}
                    {details.benefits?.length > 0 && (
                      <ul className="list-disc space-y-1 pl-5">
                        {details.benefits.map((benefit, index) => <li key={index}>{benefit}</li>)}
                      </ul>
                    )}
                    <dl className="space-y-2">
                      {discount > 0 && (
                        <>
                          <div className="flex justify-between gap-3"><dt>Original price</dt><dd>{formatPrice(details.pricePaisas)}</dd></div>
                          <div className="flex justify-between gap-3 text-emerald-700"><dt>Discount</dt><dd>−{formatPrice(discount)}</dd></div>
                        </>
                      )}
                      {paymentOrder?.promotion && <div className="flex justify-between gap-3 text-emerald-700"><dt>Promo code {paymentOrder.promotion.code}</dt><dd>−{formatPrice(paymentOrder.promotion.discountPaisas)}</dd></div>}
                      <div className="flex items-baseline justify-between gap-3 border-t border-slate-200 pt-2">
                        <dt className="font-semibold">Total payable</dt>
                        <dd className="text-lg font-bold tabular-nums">{formatPrice(payable)}</dd>
                      </div>
                    </dl>
                  </div>
                )}
                {selected && !paymentOrder && <PromoCodeField key={packageId} product="featured" amount={payable / 100} disabled={busy} onChange={(code, price) => { setPromo({ code, price }); setError(""); }} />}
                {methods.length === 0 && <p role="status">No payment methods are currently available.</p>}
                {paymentOrder && methods.length > 0 && (
                  <>
                    <label htmlFor={methodId} className="block font-medium">Payment method</label>
                    <select id={methodId} value={method} onChange={(event) => setMethod(event.target.value)} disabled={busy}
                      className="w-full rounded-lg border border-gray-300 bg-white p-2 text-gray-900">
                      <option value="">Select a payment method</option>
                      {methods.map(({ id }) => <option key={id} value={id}>{methodLabels[id]}</option>)}
                    </select>
                    {selectedMethod?.instructions && (
                      <div className="space-y-3">
                        <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3">{selectedMethod.instructions}</p>
                        <label className="block">Transaction reference
                          <input className="mt-1 w-full rounded-lg border border-gray-300 p-2" maxLength={120} value={reference} onChange={(event) => setReference(event.target.value)} disabled={busy} />
                        </label>
                        <label className="block">Receipt (JPEG or PNG, up to 2 MB)
                          <input className="mt-1 block w-full" type="file" accept="image/jpeg,image/png" onChange={(event) => setReceipt(event.target.files?.[0] || null)} disabled={busy} />
                        </label>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
            {error && <p role="alert" className="text-red-700">{error}</p>}
          </div>
          <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4 text-sm">
            <button type="button" onClick={paymentOrder ? backToPackages : close} disabled={busy} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold disabled:opacity-50">
              {paymentOrder ? "Back" : "Close"}
            </button>
            {!paymentOrder && packages.length > 0 && !isError && (
              <button
                type="button"
                disabled={!selected || busy || methods.length === 0}
                onClick={continueToPayment}
                className="rounded-lg bg-primary-500 px-4 py-2 font-semibold text-white disabled:opacity-50"
              >
                {creating ? "Preparing order…" : "Continue to Payment"}
              </button>
            )}
            {paymentOrder && selectedMethod && !isError && (
              <button
                type="button"
                disabled={!selected || busy || (method !== "safepay" && (!receipt || !reference.trim()))}
                onClick={pay}
                className="rounded-lg bg-primary-500 px-4 py-2 font-semibold text-white disabled:opacity-50"
              >
                {busy ? "Submitting…" : method === "safepay" ? "Continue to Safepay" : "Submit receipt"}
              </button>
            )}
          </div>
        </dialog>
      )}
    </>
  );
};

export default FeaturedListingOffer;
