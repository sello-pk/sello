import { useEffect, useId, useState } from "react";
import toast from "react-hot-toast";
import { FiCheckCircle, FiCopy, FiCreditCard, FiHome, FiSmartphone } from "react-icons/fi";
import { useGetPaymentMethodsQuery } from "../../redux/services/api";

const icons = { safepay: FiCreditCard, jazzcash: FiSmartphone, easypaisa: FiSmartphone, bank_transfer: FiHome };
const primary = "inline-flex min-h-12 w-full items-center justify-center rounded-lg bg-primary-500 px-5 py-3 font-semibold text-[#0B1736] disabled:opacity-50";
const input = "mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900";
const maxReceipt = 2 * 1024 * 1024;

/** A phone photo is often larger than 2 MB, so it is made smaller here. A PDF is sent as it is. */
export const prepareReceipt = async (file) => {
  if (file.type === "application/pdf") {
    if (file.size > maxReceipt) throw new Error("The PDF must be smaller than 2 MB.");
    return file;
  }
  if (["image/jpeg", "image/png"].includes(file.type) && file.size <= maxReceipt) return file;
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob || blob.size > maxReceipt) throw new Error();
    return new File([blob], "receipt.jpg", { type: "image/jpeg" });
  } catch {
    throw new Error("This file could not be read. Use a JPG, PNG or PDF receipt up to 2 MB.");
  } finally { URL.revokeObjectURL(url); }
};

/** Token and wallet payments send the receipt inside the request. */
export const receiptDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error("The receipt could not be read."));
  reader.readAsDataURL(file);
});

export const openSafepay = (url) => {
  const next = new URL(url);
  if (!["https://sandbox.api.getsafepay.com", "https://api.getsafepay.com"].includes(next.origin)) throw new Error("Invalid checkout address.");
  window.location.assign(next.href);
};

const Copy = ({ value, label }) => (
  <button type="button" aria-label={`Copy ${label}`} className="grid size-11 shrink-0 place-items-center rounded-lg border border-slate-300 text-slate-700"
    onClick={() => navigator.clipboard?.writeText(value).then(() => toast.success("Copied"), () => toast.error("Could not copy"))}><FiCopy aria-hidden /></button>
);

/**
 * The same payment choice for every paid service on SELLO. Safepay, JazzCash, Easypaisa and Bank Transfer are always shown;
 * one that is not open yet is shown but cannot be chosen. A receipt stays pending until an Admin has checked the money.
 */
const PaymentOptions = ({ methods: given, amountText, disabled = false, onSafepay, onManual, children }) => {
  const { data = [], isLoading, isError, refetch } = useGetPaymentMethodsQuery(undefined, { skip: Boolean(given), refetchOnMountOrArgChange: true });
  const methods = given || data;
  const [method, setMethod] = useState("");
  const [reference, setReference] = useState("");
  const [receipt, setReceipt] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const name = useId();
  const chosen = methods.find((item) => item.id === method && item.available);
  const manual = chosen && chosen.id !== "safepay";
  const open = methods.filter((item) => item.available);
  useEffect(() => { setError(""); }, [method]);

  if (isLoading) return <p role="status" className="text-sm">Loading payment methods…</p>;
  if (isError) return <p role="alert" className="text-sm">Could not load the payment methods. <button type="button" className="font-semibold underline" onClick={refetch}>Try again</button></p>;

  const pay = async () => {
    if (!chosen || busy) return;
    if (manual && (reference.trim().length < 4 || !receipt)) return setError("Enter the transaction ID and add your receipt.");
    setBusy(true); setError("");
    try {
      if (manual) await onManual({ method: chosen.id, reference: reference.trim(), receipt: await prepareReceipt(receipt) });
      else await onSafepay();
    } catch (failure) { setError(failure?.data?.message || failure?.message || "The payment could not be started. Please try again."); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-4 text-left text-slate-900">
      <fieldset disabled={busy || disabled} className="min-w-0">
        <legend className="mb-2 font-semibold">Choose how to pay</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {methods.map((item) => {
            const Icon = icons[item.id];
            const active = chosen?.id === item.id;
            return (
              <label key={item.id} className={`flex min-h-16 items-center gap-3 rounded-xl border p-3 ${active ? "border-primary-500 bg-primary-50 ring-1 ring-primary-500" : "border-slate-300 bg-white"} ${item.available ? "cursor-pointer" : "cursor-not-allowed bg-slate-50 text-slate-500"}`}>
                <input type="radio" name={name} value={item.id} checked={active} disabled={!item.available} onChange={() => setMethod(item.id)} className="size-5 shrink-0 accent-[#FFA602]" />
                {Icon && <Icon aria-hidden className="shrink-0" size={20} />}
                <span className="min-w-0"><span className="block font-semibold">{item.name}</span>
                  <span className="block text-sm">{item.available ? item.detail || "Send the money, then add your receipt" : item.message}</span></span>
              </label>
            );
          })}
        </div>
      </fieldset>
      {open.length === 0 && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">No payment method is open right now. Please do not send money to any account you saw earlier. Contact SELLO support.</p>}
      {manual && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
          <ol className="list-decimal space-y-1 pl-5">
            <li>Send {amountText ? <strong>exactly {amountText}</strong> : "the exact amount"} with {chosen.name} to the account below.</li>
            <li>Enter the transaction ID from your payment message.</li>
            <li>Add a screenshot or photo of the receipt.</li>
          </ol>
          {chosen.accountValue && (
            <dl className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white px-3">
              {[["Account title", chosen.accountName], ...chosen.accountValue.split("|").map((part) => part.trim()).filter(Boolean)
                .map((part, index) => [index ? "" : chosen.accountLabel, part])].map(([label, value]) => (
                <div key={value} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">{label && <dt className="text-slate-600">{label}</dt>}<dd className="break-all font-semibold">{value}</dd></div>
                  <Copy value={value.replace(/^(A\/C|IBAN)\s*:\s*/i, "")} label={label || value} />
                </div>
              ))}
            </dl>
          )}
          {chosen.instructions && <p className="whitespace-pre-wrap">{chosen.instructions}</p>}
          <label className="block font-medium">Transaction ID<input className={input} maxLength={64} autoComplete="off" value={reference} disabled={busy} onChange={(event) => setReference(event.target.value)} /></label>
          <label className="block font-medium">Payment receipt (photo, screenshot or PDF)
            <input className={input} type="file" accept="image/*,application/pdf" disabled={busy} onChange={(event) => setReceipt(event.target.files?.[0] || null)} /></label>
          <p className="flex gap-2 text-slate-700"><FiCheckCircle aria-hidden className="mt-0.5 shrink-0" />Your payment stays pending until SELLO checks the money. We will notify you.</p>
        </div>
      )}
      {children}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {open.length > 0 && <button type="button" className={primary} disabled={!chosen || busy || disabled} onClick={pay}>
        {busy ? "Please wait…" : !chosen ? "Choose a payment method" : manual ? "Send receipt for checking" : `Pay ${amountText || ""} by card`.replace("  ", " ")}</button>}
    </div>
  );
};

export default PaymentOptions;
