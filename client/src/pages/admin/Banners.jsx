import { useState } from "react";
import toast from "react-hot-toast";
import { FiPlus } from "react-icons/fi";
import AdminLayout from "../../components/features/admin/AdminLayout";
import { EmptyState, LoadError, PageHeader, StatusBadge, adminButton, adminCard, adminField, pkDate, useConfirm } from "../../components/features/admin/AdminUI";
import { useCreateBannerMutation, useDeleteBannerMutation, useGetAllBannersQuery, useUpdateBannerMutation } from "../../redux/services/adminApi";

const day = (value) => value ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date(value)) : "";
const empty = () => ({ title: "", linkUrl: "", order: 0, startDate: day(Date.now()), endDate: "", isActive: true, placement: "home", image: null });
const stateOf = (row) => {
  const now = Date.now();
  if (!row.isActive) return ["Off", "quiet"];
  if (row.placement !== "home") return ["Not on the website", "warn"];
  if (new Date(row.startDate) > now) return ["Starts later", "info"];
  if (row.endDate && new Date(row.endDate) < now) return ["Ended", "quiet"];
  return ["On the homepage", "good"];
};
const small = `${adminButton.secondary} !px-3`;

const Banners = () => {
  const { data, isLoading, isError, error, refetch } = useGetAllBannersQuery({ limit: 100 });
  const [create, { isLoading: creating }] = useCreateBannerMutation();
  const [update, { isLoading: updating }] = useUpdateBannerMutation();
  const [remove] = useDeleteBannerMutation();
  const [form, setForm] = useState(null);
  const [ask, dialog] = useConfirm();
  const rows = Array.isArray(data) ? data : [];
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const send = async (row, image) => {
    const body = new FormData();
    for (const key of ["title", "linkUrl", "order", "isActive", "placement"]) body.append(key, row[key] ?? "");
    body.append("startDate", `${row.startDate}T00:00:00+05:00`);
    if (row.endDate) body.append("endDate", `${row.endDate}T23:59:59+05:00`);
    if (image) body.append("image", image);
    await (row._id ? update({ bannerId: row._id, formData: body }) : create(body)).unwrap();
  };
  const asForm = (row) => ({ ...empty(), ...row, linkUrl: row.linkUrl || "", startDate: day(row.startDate), endDate: day(row.endDate), image: null });
  const save = async (event) => {
    event.preventDefault();
    try { await send(form, form.image); toast.success("Banner saved"); setForm(null); refetch(); } catch (reason) { toast.error(reason?.data?.message || "The banner was not saved"); }
  };
  const turn = async (row) => {
    try { await send({ ...asForm(row), placement: "home", isActive: !(row.isActive && row.placement === "home") }); toast.success("Saved"); refetch(); } catch (reason) { toast.error(reason?.data?.message || "Nothing was changed"); }
  };
  const destroy = async (row) => {
    if (!await ask({ title: `Delete the banner "${row.title}"?`, danger: true, confirmText: "Delete" })) return;
    try { await remove(row._id).unwrap(); toast.success("Banner deleted"); refetch(); } catch (reason) { toast.error(reason?.data?.message || "Nothing was deleted"); }
  };
  return (
    <AdminLayout>
      {dialog}
      <PageHeader title="Banners" description="Pictures near the top of the homepage. Customers see a banner only while it is on and inside its dates.">
        {!form && <button type="button" className={adminButton.primary} onClick={() => setForm(empty())}><FiPlus aria-hidden="true" /> New banner</button>}
      </PageHeader>
      {form && <form onSubmit={save} className={`${adminCard} mb-6`}>
        <h2 className="text-lg font-bold text-[#0B1736] dark:text-white">{form._id ? "Edit banner" : "New banner"}</h2>
        <div className="mt-4 grid gap-4 text-sm font-semibold md:grid-cols-2">
          <label>Title (read aloud to people who cannot see the picture)<input required maxLength={120} className={`mt-1 ${adminField}`} value={form.title} onChange={set("title")} /></label>
          <label>Link when clicked (optional)<input className={`mt-1 ${adminField}`} placeholder="/auctions or https://…" value={form.linkUrl} onChange={set("linkUrl")} /></label>
          <label>Picture {form._id && "(leave empty to keep the current one)"}<input type="file" accept="image/png,image/jpeg,image/webp" required={!form._id} className={`mt-1 ${adminField}`} onChange={(event) => setForm({ ...form, image: event.target.files[0] || null })} /><span className="mt-1 block font-normal text-gray-600 dark:text-gray-300">Best size: 1600 by 400 pixels. Phones show the middle part.</span></label>
          <label>Order (smaller comes first)<input type="number" min="0" className={`mt-1 ${adminField}`} value={form.order} onChange={set("order")} /></label>
          <label>First day<input type="date" required className={`mt-1 ${adminField}`} value={form.startDate} onChange={set("startDate")} /></label>
          <label>Last day (optional)<input type="date" min={form.startDate} className={`mt-1 ${adminField}`} value={form.endDate} onChange={set("endDate")} /></label>
          <label className="flex min-h-11 items-center gap-2 font-normal"><input type="checkbox" className="h-5 w-5" checked={form.isActive} onChange={(event) => setForm({ ...form, isActive: event.target.checked })} /> Show this banner</label>
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-3"><button type="button" className={adminButton.secondary} onClick={() => setForm(null)}>Cancel</button><button type="submit" disabled={creating || updating} className={adminButton.primary}>{creating || updating ? "Saving…" : "Save banner"}</button></div>
      </form>}
      {isError ? <LoadError error={error} what="banners" onRetry={refetch} /> : isLoading ? <p role="status" className="py-10 text-center text-gray-600">Loading…</p>
        : !rows.length ? <EmptyState>No banner yet.</EmptyState> : <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{rows.map((row) => {
          const [label, tone] = stateOf(row);
          return <li key={row._id} className={adminCard}>
            <img src={row.image} alt="" loading="lazy" className="aspect-[4/1] w-full rounded-lg object-cover" />
            <div className="mt-3 flex flex-wrap items-center gap-2"><h2 className="font-bold text-[#0B1736] dark:text-white">{row.title}</h2><StatusBadge tone={tone}>{label}</StatusBadge></div>
            <p className="mt-1 text-sm text-gray-700 dark:text-gray-200">{pkDate(row.startDate)} to {row.endDate ? pkDate(row.endDate) : "no end"}. Order {row.order}.</p>
            {row.linkUrl && <p className="mt-1 break-all text-sm text-gray-600 dark:text-gray-300">{row.linkUrl}</p>}
            <div className="mt-3 flex flex-wrap gap-2"><button type="button" className={small} onClick={() => setForm(asForm(row))}>Edit</button><button type="button" className={small} onClick={() => turn(row)}>{row.isActive && row.placement === "home" ? "Turn off" : "Show on homepage"}</button><button type="button" className={small} onClick={() => destroy(row)}>Delete</button></div>
          </li>;
        })}</ul>}
    </AdminLayout>
  );
};

export default Banners;
