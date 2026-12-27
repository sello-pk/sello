import { useState } from "react";
import { useCheckPromoCodeMutation } from "../../redux/services/api";

const pkr = (value) => `PKR ${Number(value).toLocaleString("en-PK")}`;

/** Optional promo code before a payment. The server decides the price again when the order is made. */
const PromoCodeField = ({ product, amount, disabled, onChange }) => {
  const [code, setCode] = useState("");
  const [applied, setApplied] = useState(null);
  const [error, setError] = useState("");
  const [check, { isLoading }] = useCheckPromoCodeMutation();
  const current = applied?.amount === amount ? applied : null;
  const clear = () => { setApplied(null); setError(""); onChange(""); };
  const apply = async () => {
    setError("");
    const promoCode = code.trim().toUpperCase();
    try {
      const result = await check({ promoCode, product, amount }).unwrap();
      setApplied({ ...result, amount }); onChange(promoCode, result.finalAmount);
    } catch (reason) { clear(); setError(reason?.data?.message || "The code could not be checked."); }
  };
  return (
    <div className="rounded-xl border border-slate-200 p-3 text-sm">
      <label className="block font-medium">Promo code (optional)
        <span className="mt-1 flex gap-2">
          <input value={code} maxLength={40} disabled={disabled || isLoading} autoComplete="off" onChange={(event) => { setCode(event.target.value); if (applied) clear(); }}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); if (code.trim()) apply(); } }}
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-gray-300 px-3 uppercase text-gray-900" />
          <button type="button" disabled={disabled || isLoading || !code.trim()} onClick={apply} className="min-h-11 rounded-lg border border-[#0B1736] px-4 font-semibold text-[#0B1736] disabled:opacity-50">{isLoading ? "Checking…" : "Apply"}</button>
        </span></label>
      {current && <p role="status" className="mt-2 text-emerald-800">Code applied: {pkr(current.discount)} off. You pay {pkr(current.finalAmount)}.</p>}
      {applied && !current && <p role="status" className="mt-2">The price changed. Apply the code again.</p>}
      {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
    </div>
  );
};

export default PromoCodeField;
