import { useState } from "react";
import toast from "react-hot-toast";
import { FiPlus } from "react-icons/fi";
import AdminLayout from "../../components/features/admin/AdminLayout";
import Pagination from "../../components/features/admin/Pagination";
import NewsletterSubscribers from "../../components/features/admin/NewsletterSubscribers";
import { AdminTabs, EmptyState, LoadError, PageHeader, StatusBadge, adminButton, adminCard, adminField, pkDateTime, useConfirm } from "../../components/features/admin/AdminUI";
import { useCreateNotificationMutation, useDeleteNotificationMutation, useGetAllNotificationsQuery } from "../../redux/services/adminApi";
import { useGetMeQuery } from "../../redux/services/api";
import { hasRolePermission } from "../../utils/roleAccess";

const audiences = { all: "Everyone", individual: "Normal Users", dealer: "Dealers", admin: "Staff", person: "One person" };
const types = { info: "Information", success: "Good news", warning: "Important", promotion: "Offer", system: "System" };
const empty = { title: "", message: "", type: "info", audience: "all", recipientEmail: "", actionUrl: "", actionText: "", scheduledFor: "", expiresAt: "" };
const states = { scheduled: ["Planned", "warn"], sent: ["Sent", "good"], cancelled: ["Cancelled", "quiet"] };
/** The date box has no time zone. The person writes Pakistan time. */
const fromPakistan = (value) => value ? new Date(`${value}:00+05:00`).toISOString() : undefined;

const Notifications = () => {
  const { data: me } = useGetMeQuery();
  const canSend = hasRolePermission(me, "createNotifications") || hasRolePermission(me, "sendPushNotifications");
  const canDelete = hasRolePermission(me, "deleteNotifications") || hasRolePermission(me, "manageUsers");
  const [view, setView] = useState("all");
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, error, refetch } = useGetAllNotificationsQuery({ page, limit: 20, ...(view !== "all" && { delivery: view }) }, { skip: view === "newsletter", pollingInterval: 60000 });
  const [create, { isLoading: saving }] = useCreateNotificationMutation();
  const [remove] = useDeleteNotificationMutation();
  const [form, setForm] = useState(null);
  const [ask, dialog] = useConfirm();
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });

  const send = async (event) => {
    event.preventDefault();
    const when = fromPakistan(form.scheduledFor);
    const who = form.audience === "person" ? form.recipientEmail : audiences[form.audience];
    if (!await ask({ title: when ? "Plan this notification?" : "Send it now?", message: `To: ${who}. ${when ? `It is sent on ${pkDateTime(when)}, Pakistan time.` : "They see it at once. It cannot be called back unread."}`, confirmText: when ? "Plan" : "Send now" })) return;
    try {
      const result = await create({ ...form, scheduledFor: when, expiresAt: fromPakistan(form.expiresAt) }).unwrap();
      toast.success(result.message || "Saved"); setForm(null); setPage(1);
    } catch (reason) { toast.error(reason?.data?.message || "The notification was not saved"); }
  };
  const drop = async (row) => {
    const planned = row.delivery === "scheduled";
    if (!await ask({ title: planned ? "Cancel this notification?" : "Delete this notification?", message: planned ? "It will not be sent." : "It disappears from the list of everyone who got it.", danger: true, confirmText: planned ? "Cancel it" : "Delete", cancelText: "Keep it" })) return;
    try { toast.success((await remove(row._id).unwrap()).message); } catch (reason) { toast.error(reason?.data?.message || "Nothing was changed"); }
  };
  const rows = data?.data || [];
  return (
    <AdminLayout>
      {dialog}
      <PageHeader title="Notifications" description="Messages from SELLO staff to customers. All times are Pakistan time.">
        {canSend && !form && view !== "newsletter" && <button type="button" className={adminButton.primary} onClick={() => setForm(empty)}><FiPlus aria-hidden="true" /> New notification</button>}
      </PageHeader>
      <AdminTabs label="Show" value={view} onChange={(id) => { setView(id); setPage(1); }} tabs={[{ id: "all", label: "All" }, { id: "scheduled", label: "Planned", count: data?.waiting }, { id: "sent", label: "Sent" }, { id: "cancelled", label: "Cancelled" }, ...(hasRolePermission(me, "viewInquiries") || hasRolePermission(me, "manageUsers") ? [{ id: "newsletter", label: "Newsletter subscribers" }] : [])]} />
      {view === "newsletter" ? <NewsletterSubscribers /> : <>
        {form && <form onSubmit={send} className={`${adminCard} mb-6`}>
          <h2 className="text-lg font-bold text-[#0B1736] dark:text-white">New notification</h2>
          <div className="mt-4 grid gap-4 text-sm font-semibold md:grid-cols-2">
            <label>Title<input required minLength={3} maxLength={120} className={`mt-1 ${adminField}`} value={form.title} onChange={set("title")} /></label>
            <label>Type<select className={`mt-1 ${adminField}`} value={form.type} onChange={set("type")}>{Object.entries(types).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label className="md:col-span-2">Message<textarea required minLength={3} maxLength={1000} rows={3} className={`mt-1 ${adminField}`} value={form.message} onChange={set("message")} /></label>
            <label>Who gets it<select className={`mt-1 ${adminField}`} value={form.audience} onChange={set("audience")}>{Object.entries(audiences).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            {form.audience === "person" && <label>Email of their account<input type="email" required className={`mt-1 ${adminField}`} value={form.recipientEmail} onChange={set("recipientEmail")} /></label>}
            <label>Send on (leave empty to send now)<input type="datetime-local" className={`mt-1 ${adminField}`} value={form.scheduledFor} onChange={set("scheduledFor")} /></label>
            <label>Stop showing on (optional)<input type="datetime-local" className={`mt-1 ${adminField}`} value={form.expiresAt} onChange={set("expiresAt")} /></label>
            <label>Link (optional)<input className={`mt-1 ${adminField}`} placeholder="/auctions or https://…" value={form.actionUrl} onChange={set("actionUrl")} /></label>
            <label>Text of the link<input maxLength={60} className={`mt-1 ${adminField}`} value={form.actionText} onChange={set("actionText")} /></label>
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-3"><button type="button" className={adminButton.secondary} onClick={() => setForm(null)}>Cancel</button><button type="submit" disabled={saving} className={adminButton.primary}>{form.scheduledFor ? "Plan notification" : "Send now"}</button></div>
        </form>}
        {isError ? <LoadError error={error} what="notifications" onRetry={refetch} /> : isLoading ? <p role="status" className="py-10 text-center text-gray-600">Loading…</p>
          : !rows.length ? <EmptyState>No notification here.</EmptyState> : <ul className="space-y-3">{rows.map((row) => {
            const [label, tone] = states[row.delivery] || states.sent;
            return <li key={row._id} className={adminCard}>
              <div className="flex flex-wrap items-center gap-2"><h2 className="font-bold text-[#0B1736] dark:text-white">{row.title}</h2><StatusBadge tone={tone}>{label}</StatusBadge><StatusBadge tone="info">{row.recipient ? row.recipient.email || "One person" : audiences[row.targetRole || "all"]}</StatusBadge></div>
              <p className="mt-2 whitespace-pre-line break-words text-sm">{row.message}</p>
              <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">{row.delivery === "scheduled" ? `Will be sent on ${pkDateTime(row.scheduledFor)}` : row.delivery === "cancelled" ? "Never sent" : `Sent on ${pkDateTime(row.deliveredAt || row.createdAt)}. Read by ${row.readCount || 0}`}{row.expiresAt && `. Shown until ${pkDateTime(row.expiresAt)}`}{row.createdBy?.name && `. By ${row.createdBy.name}`}</p>
              {canDelete && row.delivery !== "cancelled" && <button type="button" className={`mt-3 ${adminButton.secondary}`} onClick={() => drop(row)}>{row.delivery === "scheduled" ? "Cancel" : "Delete"}</button>}
            </li>;
          })}</ul>}
        <Pagination currentPage={page} totalPages={data?.pagination?.pages || 1} totalItems={data?.pagination?.total || 0} onPageChange={setPage} />
      </>}
    </AdminLayout>
  );
};

export default Notifications;
