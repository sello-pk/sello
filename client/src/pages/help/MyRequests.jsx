import { useState } from "react";
import { useLocation } from "react-router-dom";
import toast from "react-hot-toast";
import SEO from "../../components/common/SEO";
import { useMyRequestsQuery, useOpenRequestMutation, useReplyToRequestMutation } from "../../redux/services/api";

const types = { support: "I need help", complaint: "A complaint", dispute: "A dispute with another person", bug_report: "Something does not work", inquiry: "A question", feature_request: "An idea", other: "Something else" };
const areas = { listing: "A vehicle advert", auction: "An auction", payment: "A payment or refund", inspection: "A vehicle inspection", membership: "A membership", account: "My account", other: "Something else" };
const states = { open: "Waiting for SELLO", in_progress: "SELLO is working on it", resolved: "Solved", closed: "Closed" };
const field = "mt-1 min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500";
const button = "min-h-11 rounded-lg bg-primary-500 px-5 font-semibold text-[#0B1736] hover:opacity-90 disabled:opacity-50";
const time = (value) => new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });

const Request = ({ row, onChange }) => {
  const [message, setMessage] = useState("");
  const [reply, { isLoading }] = useReplyToRequestMutation();
  const send = async (event) => {
    event.preventDefault();
    try { await reply({ id: row._id, message: message.trim() }).unwrap(); setMessage(""); onChange(); toast.success("Message sent"); } catch (error) { toast.error(error?.data?.message || "The message was not sent"); }
  };
  return (
    <li className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold text-[#0B1736]">{row.subject}</h2><span className="rounded-full bg-[#EEEDFE] px-3 py-1 text-sm font-semibold text-[#0B1736]">{states[row.status]}</span></div>
      <p className="mt-1 text-sm text-gray-600">{types[row.type] || "Request"}, sent on {time(row.createdAt)}{row.reference && `. About: ${row.reference}`}</p>
      <p className="mt-3 whitespace-pre-line break-words text-gray-800">{row.description}</p>
      {row.responses.length > 0 && <ul className="mt-4 space-y-2">{row.responses.map((answer, i) => <li key={i} className={`rounded-xl p-3 text-sm ${answer.mine ? "bg-slate-100" : "bg-[#EEEDFE]"}`}><strong>{answer.mine ? "You" : "SELLO"}</strong> <span className="text-gray-600">{time(answer.createdAt)}</span><p className="mt-1 whitespace-pre-line break-words">{answer.message}</p></li>)}</ul>}
      {row.status !== "closed" && <form onSubmit={send} className="mt-4"><label className="block text-sm font-semibold">Write a message<textarea required minLength={2} maxLength={2000} rows={2} className={field} value={message} onChange={(event) => setMessage(event.target.value)} /></label><button type="submit" disabled={isLoading || message.trim().length < 2} className={`mt-2 ${button}`}>Send</button></form>}
    </li>
  );
};

/** One place for help, complaints and disputes. Staff see the same request in the Admin Panel. */
const MyRequests = () => {
  const { state } = useLocation();
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, refetch } = useMyRequestsQuery({ page, limit: 10 }, { refetchOnMountOrArgChange: true });
  const [create, { isLoading: saving }] = useOpenRequestMutation();
  const empty = { type: "support", area: areas[state?.area] ? state.area : "other", subject: "", description: "", reference: typeof state?.reference === "string" ? state.reference.slice(0, 200) : "" };
  const [form, setForm] = useState(empty);
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const submit = async (event) => {
    event.preventDefault();
    try { await create({ ...form, subject: form.subject.trim(), description: form.description.trim() }).unwrap(); setForm({ ...empty, area: "other", reference: "" }); setPage(1); refetch(); toast.success("We received your request"); } catch (error) { toast.error(error?.data?.message || "The request was not sent"); }
  };
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-10">
      <SEO title="My requests | Sello.pk" description="Ask SELLO for help and follow your requests." noindex />
      <h1 className="text-3xl font-bold text-[#0B1736]">Help requests</h1>
      <p className="mt-2 text-gray-700">Ask for help, make a complaint or report a dispute. You see every answer here.</p>
      <form onSubmit={submit} className="mt-6 grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-sm font-semibold sm:grid-cols-2">
        <label>What is it?<select className={field} value={form.type} onChange={set("type")}>{Object.entries(types).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>What is it about?<select className={field} value={form.area} onChange={set("area")}>{Object.entries(areas).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="sm:col-span-2">Advert, auction or payment number, or its link (optional)<input maxLength={200} className={field} value={form.reference} onChange={set("reference")} /></label>
        <label className="sm:col-span-2">Subject<input required minLength={5} maxLength={150} className={field} value={form.subject} onChange={set("subject")} /></label>
        <label className="sm:col-span-2">What happened?<textarea required minLength={10} maxLength={4000} rows={4} className={field} value={form.description} onChange={set("description")} /><span className="mt-1 block font-normal text-gray-600">Never write a password, a code or card details here.</span></label>
        <div className="sm:col-span-2"><button type="submit" disabled={saving} className={button}>{saving ? "Sending…" : "Send request"}</button></div>
      </form>
      <h2 className="mt-10 text-xl font-bold text-[#0B1736]">Your requests</h2>
      {isError ? <p role="alert" className="mt-4 rounded-lg bg-red-50 p-4 text-red-900">Your requests could not be loaded. <button type="button" className="underline" onClick={refetch}>Try again</button></p>
        : isLoading ? <p role="status" className="mt-4">Loading…</p> : !data?.data?.length ? <p className="mt-4 text-gray-600">You have no request yet.</p>
          : <><ul className="mt-4 space-y-4">{data.data.map((row) => <Request key={row._id} row={row} onChange={refetch} />)}</ul>
            {data.pagination.pages > 1 && <div className="mt-4 flex items-center justify-between"><button type="button" className={button} disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</button><span className="text-sm">Page {page} of {data.pagination.pages}</span><button type="button" className={button} disabled={page >= data.pagination.pages} onClick={() => setPage(page + 1)}>Older</button></div>}</>}
    </main>
  );
};

export default MyRequests;
