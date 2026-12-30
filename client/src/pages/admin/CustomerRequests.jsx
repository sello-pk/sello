import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import AdminLayout from "../../components/features/admin/AdminLayout";
import Pagination from "../../components/features/admin/Pagination";
import { AdminTabs, EmptyState, LoadError, PageHeader, StatusBadge, adminButton, adminCard, adminField, pkDate, pkDateTime, useConfirm } from "../../components/features/admin/AdminUI";
import {
  useAddCustomerRequestResponseMutation, useConvertToChatMutation, useDeleteContactFormMutation, useDeleteCustomerRequestMutation, useGetAllContactFormsQuery,
  useGetAllCustomerRequestsQuery, useGetCustomerRequestStatisticsQuery, useRequestOwnersQuery, useUpdateContactFormStatusMutation, useUpdateCustomerRequestMutation,
} from "../../redux/services/adminApi";
import { useGetMeQuery } from "../../redux/services/api";
import { hasRolePermission } from "../../utils/roleAccess";
import { ROUTES } from "../../routes";

const states = { open: ["New", "warn"], in_progress: ["In progress", "info"], resolved: ["Solved", "good"], closed: ["Closed", "quiet"] };
const types = { support: "Help", inquiry: "Question", complaint: "Complaint", dispute: "Dispute", feature_request: "Idea", bug_report: "Problem on the site", other: "Other" };
const areas = { listing: "Advert", auction: "Auction", payment: "Payment", inspection: "Inspection", membership: "Membership", account: "Account", other: "Other" };
const priorities = { low: "Low", medium: "Normal", high: "High", urgent: "Urgent" };
const decidedIn = { escrow: ["/admin/auctions?tab=escrows", "Decide in Auction Management, Sale payments"], inspection: ["/admin/inspection-marketplace?tab=bookings", "Decide in Vehicle Inspections, Bookings"] };
const day = (value) => value ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date(value)) : "";
const small = `${adminButton.secondary} !px-3`;
const done = (row) => ["resolved", "closed"].includes(row.status);

const RequestCard = ({ row, owners, canEdit, canAnswer, canDelete, ask }) => {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [update, { isLoading: saving }] = useUpdateCustomerRequestMutation();
  const [answer, { isLoading: sending }] = useAddCustomerRequestResponseMutation();
  const [remove] = useDeleteCustomerRequestMutation();
  const [label, tone] = states[row.status] || states.open;
  const late = !done(row) && row.dueAt && new Date(row.dueAt) < new Date();
  const change = async (body) => { try { await update({ requestId: row._id, ...body }).unwrap(); toast.success("Saved"); } catch (error) { toast.error(error?.data?.message || "Nothing was changed"); } };
  const finish = async (status) => {
    const note = await ask({ title: status === "resolved" ? "Mark as solved?" : "Close this request?", message: status === "resolved" ? "The customer gets a message and can still write again." : "The customer cannot write in it any more.", input: { label: row.responses.length ? "Internal note (optional)" : "Why is no answer needed?", min: row.responses.length ? 0 : 5 }, confirmText: status === "resolved" ? "Solved" : "Close" });
    if (note !== false) change({ status, note });
  };
  const send = async (event) => {
    event.preventDefault();
    try { await answer({ requestId: row._id, message: message.trim() }).unwrap(); setMessage(""); toast.success("Answer sent"); } catch (error) { toast.error(error?.data?.message || "The answer was not sent"); }
  };
  const destroy = async () => {
    if (!await ask({ title: "Delete this request?", message: "Use this only for spam. It cannot be undone.", danger: true, confirmText: "Delete" })) return;
    try { await remove(row._id).unwrap(); toast.success("Deleted"); } catch (error) { toast.error(error?.data?.message || "Nothing was deleted"); }
  };
  return (
    <li className={adminCard}>
      <div className="flex flex-wrap items-center gap-2"><h2 className="font-bold text-[#0B1736] dark:text-white">{row.subject}</h2><StatusBadge tone={tone}>{label}</StatusBadge><StatusBadge tone="info">{types[row.type]}</StatusBadge>{["high", "urgent"].includes(row.priority) && <StatusBadge tone="bad">{priorities[row.priority]}</StatusBadge>}{late && <StatusBadge tone="bad">Late</StatusBadge>}</div>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{row.user?.name || "Deleted account"} ({row.user?.email || "no email"}), {pkDateTime(row.createdAt)}. About: {areas[row.about?.kind === "escrow" ? "auction" : row.about?.kind === "inspection" ? "inspection" : row.area] || "Other"}. {row.assignedTo ? `Owner: ${row.assignedTo.name}` : "No owner yet"}{row.dueAt && `. Due ${pkDate(row.dueAt)}`}</p>
      <p className="mt-3 whitespace-pre-line break-words text-sm">{row.description}</p>
      {row.reference && <p className="mt-2 break-words text-sm"><strong>Number or link from the customer:</strong> {row.reference}</p>}
      {row.chat && <p className="mt-2 text-sm">Opened from a chat. <Link className="font-semibold underline" to={ROUTES.admin.supportChatWithId(row.chat)}>Open the chat</Link></p>}
      {row.about?.kind && <p className="mt-2 text-sm"><Link className="font-semibold underline" to={decidedIn[row.about.kind][0]}>{decidedIn[row.about.kind][1]}</Link>. This request closes by itself after the decision.</p>}
      <button type="button" aria-expanded={open} className={`mt-3 ${small}`} onClick={() => setOpen(!open)}>{open ? "Hide details" : `Open${row.responses.length ? ` (${row.responses.length} messages)` : ""}`}</button>
      {open && <div className="mt-4 border-t border-gray-200 pt-4 dark:border-gray-700">
        <ul className="space-y-2">{row.responses.map((item) => {
          const customer = item.responder?._id === row.user?._id;
          return <li key={item._id} className={`rounded-lg p-3 text-sm ${customer ? "bg-gray-100 dark:bg-gray-700" : "bg-[#EEEDFE] text-[#0B1736]"}`}><strong>{customer ? row.user?.name : `SELLO, ${item.responder?.name || "staff"}`}</strong> {pkDateTime(item.createdAt)}<p className="mt-1 whitespace-pre-line break-words">{item.message}</p></li>;
        })}</ul>
        {canAnswer && row.status !== "closed" && <form onSubmit={send} className="mt-3"><label className="block text-sm font-semibold">Answer to the customer<textarea required minLength={2} maxLength={2000} rows={3} className={`mt-1 ${adminField}`} value={message} onChange={(event) => setMessage(event.target.value)} /></label><button type="submit" disabled={sending || message.trim().length < 2} className={`mt-2 ${adminButton.primary}`}>Send answer</button></form>}
        {canEdit && <div className="mt-4 grid gap-3 text-sm font-semibold sm:grid-cols-3">
          <label>Owner<select disabled={saving} className={`mt-1 ${adminField}`} value={row.assignedTo?._id || ""} onChange={(event) => change({ assignedTo: event.target.value })}><option value="">Nobody</option>{owners.map((person) => <option key={person._id} value={person._id}>{person.name}</option>)}</select></label>
          <label>Priority<select disabled={saving} className={`mt-1 ${adminField}`} value={row.priority} onChange={(event) => change({ priority: event.target.value })}>{Object.entries(priorities).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>
          <label>Due date<input type="date" disabled={saving} className={`mt-1 ${adminField}`} defaultValue={day(row.dueAt)} onBlur={(event) => event.target.value !== day(row.dueAt) && change({ dueAt: event.target.value ? `${event.target.value}T23:59:59+05:00` : "" })} /></label>
        </div>}
        {row.history?.some((item) => item.note) && <ul className="mt-3 text-sm text-gray-600 dark:text-gray-300">{row.history.filter((item) => item.note).map((item, i) => <li key={i}>{pkDateTime(item.at)}, {item.by?.name || "SELLO"}: {item.note}</li>)}</ul>}
        {canEdit && <div className="mt-4 flex flex-wrap gap-2">
          {!done(row) && <button type="button" disabled={saving} className={adminButton.primary} onClick={() => finish("resolved")}>Mark as solved</button>}
          {row.status !== "closed" ? <button type="button" disabled={saving} className={adminButton.secondary} onClick={() => finish("closed")}>Close</button> : <button type="button" disabled={saving} className={adminButton.secondary} onClick={() => change({ status: "in_progress" })}>Open again</button>}
          {canDelete && !row.about?.kind && <button type="button" className={adminButton.secondary} onClick={destroy}>Delete</button>}</div>}
      </div>}
    </li>
  );
};

const ContactMessages = ({ canEdit, ask }) => {
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, error, refetch } = useGetAllContactFormsQuery({ status, search, page, limit: 20 });
  const [update] = useUpdateContactFormStatusMutation();
  const [remove] = useDeleteContactFormMutation();
  const [toChat, { isLoading: opening }] = useConvertToChatMutation();
  const run = async (work, text) => { try { await work.unwrap(); toast.success(text); } catch (reason) { toast.error(reason?.data?.message || "Nothing was changed"); } };
  const rows = data?.contactForms || [];
  const names = { new: ["New", "warn"], in_progress: ["In progress", "info"], resolved: ["Solved", "good"] };
  return <>
    <div className={`${adminCard} mb-4 grid gap-4 text-sm font-semibold sm:grid-cols-2`}><label>Search<input type="search" className={`mt-1 ${adminField}`} placeholder="Name, email or subject" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></label>
      <label>Status<select className={`mt-1 ${adminField}`} value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option value="">All</option>{Object.entries(names).map(([key, [text]]) => <option key={key} value={key}>{text}</option>)}</select></label></div>
    {isError ? <LoadError error={error} what="contact messages" onRetry={refetch} /> : isLoading ? <p role="status" className="py-8 text-center">Loading…</p> : !rows.length ? <EmptyState>No contact message here.</EmptyState>
      : <ul className="space-y-3">{rows.map((row) => { const chat = row.chatId?._id || row.chatId; const [text, tone] = names[row.status] || names.new; return <li key={row._id} className={adminCard}>
        <div className="flex flex-wrap items-center gap-2"><h2 className="font-bold text-[#0B1736] dark:text-white">{row.subject}</h2><StatusBadge tone={tone}>{text}</StatusBadge></div>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{row.firstName} {row.lastName}, <a className="underline" href={`mailto:${row.email}`}>{row.email}</a>, {pkDateTime(row.createdAt)}</p><p className="mt-2 whitespace-pre-line break-words text-sm">{row.message}</p>
        {canEdit && <div className="mt-3 flex flex-wrap gap-2">{chat ? <Link className={small} to={ROUTES.admin.supportChatWithId(chat)}>Open chat</Link> : <button type="button" disabled={opening} className={small} onClick={() => run(toChat(row._id), "Chat opened")}>Answer in a chat</button>}
          {row.status !== "resolved" ? <button type="button" className={small} onClick={() => run(update({ id: row._id, status: "resolved" }), "Marked as solved")}>Mark as solved</button> : <button type="button" className={small} onClick={() => run(update({ id: row._id, status: "in_progress" }), "Opened again")}>Open again</button>}
          <button type="button" className={small} onClick={async () => { if (await ask({ title: "Delete this message?", danger: true, confirmText: "Delete" })) run(remove(row._id), "Deleted"); }}>Delete</button></div>}</li>; })}</ul>}
    <Pagination currentPage={page} totalPages={data?.pagination?.pages || 1} totalItems={data?.pagination?.total || 0} onPageChange={setPage} />
  </>;
};

const CustomerRequests = () => {
  const [params, setParams] = useSearchParams();
  const view = params.get("tab") === "contact" ? "contact" : "requests";
  const { data: me } = useGetMeQuery();
  const can = (...rights) => rights.some((right) => hasRolePermission(me, right));
  const canEdit = can("editInquiries", "respondToInquiries");
  const [filters, setFilters] = useState({ status: "", type: "", assignedTo: "", search: params.get("search") || "" });
  const [page, setPage] = useState(1);
  const { data: stats } = useGetCustomerRequestStatisticsQuery(undefined, { pollingInterval: 60000, skipPollingIfUnfocused: true });
  const query = Object.fromEntries(Object.entries({ ...filters, page, limit: 20 }).filter(([, value]) => value));
  const { data, isLoading, isError, error, refetch } = useGetAllCustomerRequestsQuery(query, { skip: view !== "requests", pollingInterval: 60000, skipPollingIfUnfocused: true });
  const { data: owners = [] } = useRequestOwnersQuery(undefined, { skip: !canEdit });
  const [ask, dialog] = useConfirm();
  const set = (key) => (event) => { setFilters({ ...filters, [key]: event.target.value }); setPage(1); };
  const rows = data?.requests || [];
  return (
    <AdminLayout>
      {dialog}
      <PageHeader title="Customer Requests" description="Help requests, complaints and disputes in one list. Auction disputes and inspection complaints arrive here by themselves." />
      <AdminTabs label="Request lists" value={view} onChange={(id) => setParams(id === "requests" ? {} : { tab: id })} tabs={[{ id: "requests", label: "Requests", count: stats?.open }, { id: "contact", label: "Contact page messages", count: stats?.contactNew }]} />
      {view === "contact" ? <ContactMessages canEdit={canEdit} ask={ask} /> : <>
        {stats && <dl className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">{[["New", stats.open], ["In progress", stats.working], ["Without an owner", stats.unowned], ["Late", stats.overdue], ["Finished", stats.resolved]].map(([name, value]) => <div key={name} className={`${adminCard} !p-4`}><dt className="text-sm text-gray-700 dark:text-gray-200">{name}</dt><dd className="text-2xl font-bold text-[#0B1736] dark:text-white">{value}</dd></div>)}</dl>}
        <div className={`${adminCard} mb-4 grid gap-4 text-sm font-semibold sm:grid-cols-2 xl:grid-cols-4`}>
          <label>Search<input type="search" className={`mt-1 ${adminField}`} placeholder="Subject, text, name or email" value={filters.search} onChange={set("search")} /></label>
          <label>Status<select className={`mt-1 ${adminField}`} value={filters.status} onChange={set("status")}><option value="">All</option>{Object.entries(states).map(([key, [text]]) => <option key={key} value={key}>{text}</option>)}<option value="overdue">Late</option></select></label>
          <label>Type<select className={`mt-1 ${adminField}`} value={filters.type} onChange={set("type")}><option value="">All</option>{Object.entries(types).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>
          <label>Owner<select className={`mt-1 ${adminField}`} value={filters.assignedTo} onChange={set("assignedTo")}><option value="">Everyone</option><option value="me">Me</option><option value="nobody">Nobody yet</option></select></label>
        </div>
        {isError ? <LoadError error={error} what="requests" onRetry={refetch} /> : isLoading ? <p role="status" className="py-10 text-center text-gray-600">Loading…</p>
          : !rows.length ? <EmptyState>No request here.</EmptyState> : <ul className="space-y-3">{rows.map((row) => <RequestCard key={row._id} row={row} owners={owners} canEdit={canEdit} canAnswer={can("respondToInquiries", "manageSupportTickets")} canDelete={can("deleteInquiries", "manageSupportTickets")} ask={ask} />)}</ul>}
        <Pagination currentPage={page} totalPages={data?.pagination?.pages || 1} totalItems={data?.pagination?.total || 0} onPageChange={setPage} />
      </>}
    </AdminLayout>
  );
};

export default CustomerRequests;
