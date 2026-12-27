import { useState } from "react";
import toast from "react-hot-toast";
import { FiPlus } from "react-icons/fi";
import AdminLayout from "../../components/features/admin/AdminLayout";
import Pagination from "../../components/features/admin/Pagination";
import { EmptyState, LoadError, PageHeader, StatusBadge, adminButton, adminCard, adminField, pkDate, pkr, useConfirm } from "../../components/features/admin/AdminUI";
import { useCreatePromotionMutation, useDeletePromotionMutation, useGetAllPromotionsQuery, useUpdatePromotionMutation } from "../../redux/services/adminApi";
import { useGetMeQuery } from "../../redux/services/api";
import { hasRolePermission } from "../../utils/roleAccess";

const products = { featured: "Featured listings", membership: "Business membership" };
const audiences = { all: "Everyone", dealers: "Dealers only", buyers: "Normal Users only", sellers: "Normal Users only" };
const states = { active: ["Active now", "good"], planned: ["Starts later", "info"], ended: ["Ended", "quiet"], off: ["Off", "bad"] };
/** Dates are whole days in Pakistan. */
const day = (value) => value ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date(value)) : "";
const empty = { title: "", description: "", promoCode: "", discountType: "percentage", discountValue: "", maxDiscountAmount: "", minPurchaseAmount: 0, usageLimit: 100, startDate: day(Date.now()), endDate: "", targetAudience: "all", appliesTo: [], status: "active" };
const small = `${adminButton.secondary} !px-3`;

const Promotions = () => {
  const { data: me } = useGetMeQuery();
  const can = (right) => hasRolePermission(me, right) || hasRolePermission(me, "managePromotions");
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, error, refetch } = useGetAllPromotionsQuery({ page, limit: 20 });
  const [create, { isLoading: creating }] = useCreatePromotionMutation();
  const [update, { isLoading: updating }] = useUpdatePromotionMutation();
  const [remove] = useDeletePromotionMutation();
  const [form, setForm] = useState(null);
  const [ask, dialog] = useConfirm();
  const rows = data?.promotions || [];
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const edit = (row) => setForm({ ...empty, ...row, startDate: day(row.startDate), endDate: day(row.endDate), maxDiscountAmount: row.maxDiscountAmount || "", appliesTo: row.appliesTo || [] });

  const save = async (event) => {
    event.preventDefault();
    if (!form.appliesTo.length) return toast.error("Choose where the code can be used.");
    const body = {
      title: form.title.trim(), description: form.description.trim(), promoCode: form.promoCode.trim().toUpperCase(), discountType: form.discountType, targetAudience: form.targetAudience, appliesTo: form.appliesTo, status: form.status === "expired" ? "active" : form.status,
      discountValue: Number(form.discountValue), usageLimit: Number(form.usageLimit), minPurchaseAmount: Number(form.minPurchaseAmount) || 0, maxDiscountAmount: form.maxDiscountAmount ? Number(form.maxDiscountAmount) : null,
      startDate: `${form.startDate}T00:00:00+05:00`, endDate: `${form.endDate}T23:59:59+05:00`,
    };
    try {
      await (form._id ? update({ promotionId: form._id, ...body }) : create(body)).unwrap();
      toast.success("Promotion saved"); setForm(null);
    } catch (reason) { toast.error(reason?.data?.message || "The promotion was not saved"); }
  };
  const turn = async (row) => {
    const off = row.state !== "off";
    if (!await ask({ title: `${off ? "Turn off" : "Turn on"} ${row.promoCode}?`, message: off ? "Customers can no longer use it." : `Customers can use it for: ${(row.appliesTo || []).map((key) => products[key]).join(", ") || "nothing yet, edit it first"}.`, danger: off, confirmText: off ? "Turn off" : "Turn on" })) return;
    try { await update({ promotionId: row._id, status: off ? "inactive" : "active" }).unwrap(); toast.success("Saved"); } catch (reason) { toast.error(reason?.data?.message || "Nothing was changed"); }
  };
  const destroy = async (row) => {
    if (!await ask({ title: `Delete ${row.promoCode}?`, message: "Only a code that nobody used can be deleted.", danger: true, confirmText: "Delete" })) return;
    try { await remove(row._id).unwrap(); toast.success("Promotion deleted"); } catch (reason) { toast.error(reason?.data?.message || "Nothing was deleted"); }
  };

  return (
    <AdminLayout>
      {dialog}
      <PageHeader title="Promotions" description="Promo codes that customers enter before they pay. A use counts only when the payment is confirmed.">
        {can("createPromotions") && !form && <button type="button" className={adminButton.primary} onClick={() => setForm(empty)}><FiPlus aria-hidden="true" /> New promotion</button>}
      </PageHeader>
      {form && <form onSubmit={save} className={`${adminCard} mb-6`}>
        <h2 className="text-lg font-bold text-[#0B1736] dark:text-white">{form._id ? `Edit ${form.promoCode}` : "New promotion"}</h2>
        <div className="mt-4 grid gap-4 text-sm font-semibold md:grid-cols-2">
          <label>Title<input required maxLength={120} className={`mt-1 ${adminField}`} value={form.title} onChange={set("title")} /></label>
          <label>Promo code<input required pattern="[A-Za-z0-9_\-]{3,40}" title="3 to 40 letters or numbers" className={`mt-1 uppercase ${adminField}`} value={form.promoCode} onChange={set("promoCode")} /></label>
          <label className="md:col-span-2">Description<textarea rows={2} maxLength={500} className={`mt-1 ${adminField}`} value={form.description} onChange={set("description")} /></label>
          <label>Discount type<select className={`mt-1 ${adminField}`} value={form.discountType} onChange={set("discountType")}><option value="percentage">Percentage</option><option value="fixed">Fixed amount in PKR</option></select></label>
          <label>{form.discountType === "percentage" ? "Discount (1 to 90 percent)" : "Discount (PKR)"}<input type="number" required min="1" max={form.discountType === "percentage" ? 90 : undefined} className={`mt-1 ${adminField}`} value={form.discountValue} onChange={set("discountValue")} /></label>
          {form.discountType === "percentage" && <label>Highest discount in PKR (optional)<input type="number" min="1" className={`mt-1 ${adminField}`} value={form.maxDiscountAmount} onChange={set("maxDiscountAmount")} /></label>}
          <label>Smallest purchase in PKR<input type="number" min="0" className={`mt-1 ${adminField}`} value={form.minPurchaseAmount} onChange={set("minPurchaseAmount")} /></label>
          <label>How many times it can be used<input type="number" required min="1" className={`mt-1 ${adminField}`} value={form.usageLimit} onChange={set("usageLimit")} /></label>
          <label>Who can use it<select className={`mt-1 ${adminField}`} value={form.targetAudience === "sellers" ? "buyers" : form.targetAudience} onChange={set("targetAudience")}>{["all", "dealers", "buyers"].map((key) => <option key={key} value={key}>{audiences[key]}</option>)}</select></label>
          <label>First day<input type="date" required className={`mt-1 ${adminField}`} value={form.startDate} onChange={set("startDate")} /></label>
          <label>Last day<input type="date" required min={form.startDate} className={`mt-1 ${adminField}`} value={form.endDate} onChange={set("endDate")} /></label>
          <fieldset className="md:col-span-2"><legend>Where it can be used</legend><div className="mt-1 flex flex-wrap gap-4 font-normal">{Object.entries(products).map(([key, label]) =>
            <label key={key} className="flex min-h-11 items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={form.appliesTo.includes(key)} onChange={() => setForm({ ...form, appliesTo: form.appliesTo.includes(key) ? form.appliesTo.filter((item) => item !== key) : [...form.appliesTo, key] })} />{label}</label>)}</div></fieldset>
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-3"><button type="button" className={adminButton.secondary} onClick={() => setForm(null)}>Cancel</button><button type="submit" disabled={creating || updating} className={adminButton.primary}>Save promotion</button></div>
      </form>}
      {isError ? <LoadError error={error} what="promotions" onRetry={refetch} /> : isLoading ? <p role="status" className="py-10 text-center text-gray-600">Loading…</p>
        : !rows.length ? <EmptyState>No promotion yet.</EmptyState> : <ul className="grid gap-4 lg:grid-cols-2">{rows.map((row) => {
          const [label, tone] = states[row.state] || states.off;
          return <li key={row._id} className={adminCard}>
            <div className="flex flex-wrap items-center gap-2"><h2 className="font-bold text-[#0B1736] dark:text-white">{row.title}</h2><StatusBadge tone={tone}>{label}</StatusBadge>{!row.appliesTo?.length && <StatusBadge tone="warn">Works nowhere yet</StatusBadge>}</div>
            <p className="mt-2 text-sm"><strong className="rounded bg-[#EEEDFE] px-2 py-1 text-[#0B1736]">{row.promoCode}</strong> gives {row.discountType === "percentage" ? `${row.discountValue}% off${row.maxDiscountAmount ? `, up to ${pkr(row.maxDiscountAmount)}` : ""}` : `${pkr(row.discountValue)} off`}</p>
            {row.description && <p className="mt-2 text-sm text-gray-700 dark:text-gray-200">{row.description}</p>}
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">{[["For", (row.appliesTo || []).map((key) => products[key]).join(", ") || "—"], ["Who", audiences[row.targetAudience]], ["Days", `${pkDate(row.startDate)} to ${pkDate(row.endDate)}`], ["Used", `${row.usedCount} of ${row.usageLimit}`], ["Discount given", pkr(row.discountGivenPkr)], ["Smallest purchase", pkr(row.minPurchaseAmount)]].map(([name, value]) => <div key={name}><dt className="text-gray-600 dark:text-gray-300">{name}</dt><dd className="font-semibold">{value}</dd></div>)}</dl>
            <div className="mt-4 flex flex-wrap gap-2">{can("editPromotions") && <><button type="button" className={small} onClick={() => { edit(row); window.scrollTo?.(0, 0); }}>Edit</button><button type="button" className={small} onClick={() => turn(row)}>{row.state === "off" ? "Turn on" : "Turn off"}</button></>}
              {can("deletePromotions") && row.usedCount === 0 && <button type="button" className={small} onClick={() => destroy(row)}>Delete</button>}</div>
          </li>;
        })}</ul>}
      <Pagination currentPage={page} totalPages={data?.pagination?.pages || 1} totalItems={data?.pagination?.total || 0} onPageChange={setPage} />
    </AdminLayout>
  );
};

export default Promotions;
