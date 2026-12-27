import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { io } from "socket.io-client";
import toast from "react-hot-toast";
import { FiArrowLeft, FiPaperclip, FiSend, FiZap } from "react-icons/fi";
import AdminLayout from "../../components/features/admin/AdminLayout";
import ChatReplySettings from "../../components/features/admin/ChatReplySettings";
import { AdminTabs, EmptyState, LoadError, PageHeader, StatusBadge, adminButton, adminField, pkDateTime, useConfirm } from "../../components/features/admin/AdminUI";
import {
  useAssignSupportChatMutation, useGetAllSupportChatsQuery, useGetQuickRepliesQuery, useGetSupportChatMessagesAdminQuery, useRequestFromChatMutation,
  useSendAdminResponseMutation, useSupportStaffQuery, useUpdateSupportChatStatusMutation,
} from "../../redux/services/adminApi";
import { useGetMeQuery } from "../../redux/services/api";
import { API_BASE_URL, SOCKET_BASE_URL } from "../../redux/config";

const states = { open: ["Open", "info"], resolved: ["Solved", "good"], closed: ["Closed", "quiet"] };
const types = { support: "Help", inquiry: "Question", complaint: "Complaint", dispute: "Dispute", bug_report: "Problem on the site", feature_request: "Idea", other: "Other" };
const areas = { listing: "Advert", auction: "Auction", payment: "Payment", inspection: "Inspection", membership: "Membership", account: "Account", other: "Other" };
const priorities = { low: "Low", medium: "Normal", high: "High", urgent: "Urgent" };
const icon = "grid size-11 shrink-0 place-items-center rounded-lg border border-gray-300 text-[#0B1736] hover:bg-[#EEEDFE] disabled:opacity-50 dark:border-gray-600 dark:text-gray-100";
const reason = (error, text) => error?.data?.message || text;
const inAddress = (id) => window.history.replaceState(window.history.state, "", `${window.location.pathname}${id ? `?chatId=${id}` : ""}`);
/** "5 min", "3 h" or "2 days". */
const waited = (since) => { const minutes = Math.max(1, Math.round((Date.now() - new Date(since)) / 60000)); return minutes < 60 ? `${minutes} min` : minutes < 1440 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} days`; };

const RequestForm = ({ chat, onDone }) => {
  const [form, setForm] = useState({ subject: chat.subject || "", type: "support", area: "other", priority: "medium" });
  const [create, { isLoading }] = useRequestFromChatMutation();
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const submit = async (event) => {
    event.preventDefault();
    try { const answer = await create({ chatId: chat._id, ...form }).unwrap(); toast.success(answer.message); onDone(); } catch (error) { toast.error(reason(error, "No request was opened")); }
  };
  return <form onSubmit={submit} className="mt-3 grid gap-3 border-t border-gray-200 pt-3 text-sm font-semibold dark:border-gray-700 sm:grid-cols-3">
    <p className="font-normal sm:col-span-3">The customer and the last messages are taken over. The customer sees the request under My requests.</p>
    <label className="sm:col-span-3">Subject<input required minLength={5} maxLength={150} className={`mt-1 ${adminField}`} value={form.subject} onChange={set("subject")} /></label>
    {[["type", "Type", types], ["area", "About", areas], ["priority", "Priority", priorities]].map(([key, label, options]) => <label key={key}>{label}<select className={`mt-1 ${adminField}`} value={form[key]} onChange={set(key)}>{Object.entries(options).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>)}
    <div className="flex flex-wrap gap-2 sm:col-span-3"><button disabled={isLoading} className={adminButton.primary}>Open request</button><button type="button" className={adminButton.secondary} onClick={onDone}>Cancel</button></div>
  </form>;
};

const ChatWindow = ({ chat, me, live, onBack, onChanged, ask }) => {
  const [limit, setLimit] = useState(50);
  const [text, setText] = useState("");
  const [waiting, setWaiting] = useState([]);
  const [panel, setPanel] = useState("");
  const [editing, setEditing] = useState(null);
  const list = useRef(null), picker = useRef(null), atEnd = useRef(true), height = useRef(0);
  const { data, isLoading, isError, error, refetch } = useGetSupportChatMessagesAdminQuery({ chatId: chat._id, limit }, { pollingInterval: live.connected ? 20000 : 4000, skipPollingIfUnfocused: true, refetchOnMountOrArgChange: true });
  const { data: replies = [] } = useGetQuickRepliesQuery({ isActive: true });
  const { data: staff = [] } = useSupportStaffQuery();
  const [send] = useSendAdminResponseMutation();
  const [assign, { isLoading: assigning }] = useAssignSupportChatMutation();
  const [update, { isLoading: updating }] = useUpdateSupportChatStatusMutation();
  const messages = (data?.messages || []).filter((row) => !row.isDeleted);
  const [label, tone] = states[chat.status] || states.open;

  useEffect(() => { if (live.event?.chatId === chat._id) refetch(); }, [live.event, chat._id, refetch]);
  useEffect(() => { const box = list.current; if (!box) return; if (atEnd.current) box.scrollTop = box.scrollHeight; else if (height.current) { box.scrollTop += box.scrollHeight - height.current; height.current = 0; } }, [messages.length, waiting.length, live.typing]);

  const run = async (work) => { try { const answer = await work.unwrap(); toast.success(answer.message || "Saved"); onChanged(); return true; } catch (problem) { toast.error(reason(problem, "Nothing was changed")); return false; } };
  /** A message stays on the screen as "not sent" until the server has it, so nothing is lost without notice. */
  const deliver = async (item) => {
    setWaiting((rows) => [...rows.filter((row) => row.id !== item.id), { ...item, failed: false }]); atEnd.current = true;
    try { await send({ chatId: chat._id, message: item.message, files: item.files }).unwrap(); await refetch(); setWaiting((rows) => rows.filter((row) => row.id !== item.id)); onChanged(); }
    catch (problem) { setWaiting((rows) => rows.map((row) => row.id === item.id ? { ...row, failed: reason(problem, "Not sent. Check the connection.") } : row)); }
  };
  const submit = (event) => { event.preventDefault(); if (!text.trim()) return; deliver({ id: Date.now(), message: text.trim(), files: [] }); setText(""); };
  const own = async (id, method, body) => {
    try {
      const answer = await fetch(`${API_BASE_URL}/support-chat/messages/${id}`, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const result = await answer.json(); if (!result.success) throw new Error(result.message);
      setEditing(null); refetch(); toast.success(method === "DELETE" ? "Message deleted" : "Message changed");
    } catch (problem) { toast.error(problem.message || "Nothing was changed"); }
  };

  return <section aria-label={`Chat with ${chat.customerName}`} className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
    <header className="shrink-0 border-b border-gray-200 p-3 dark:border-gray-700">
      <div className="flex items-center gap-3">
        <button type="button" aria-label="Back to all chats" className={`${icon} md:hidden`} onClick={onBack}><FiArrowLeft aria-hidden /></button>
        <div className="min-w-0 flex-1"><h2 className="truncate font-bold text-[#0B1736] dark:text-white">{chat.customerName}</h2><p className="truncate text-sm text-gray-600 dark:text-gray-300">{chat.online ? "Online now" : "Offline"}. {chat.subject}</p></div>
        <span className="hidden sm:inline"><StatusBadge tone={tone}>{label}</StatusBadge></span>
        <button type="button" aria-expanded={panel === "details"} className={`${adminButton.secondary} !px-3`} onClick={() => setPanel(panel === "details" ? "" : "details")}>{panel === "details" ? "Hide" : "Manage"}</button>
      </div>
      {panel === "details" && <div className="mt-3 max-h-[45dvh] overflow-y-auto border-t border-gray-200 pt-3 text-sm dark:border-gray-700">
        <p className="mb-3 break-words text-gray-700 dark:text-gray-200">{chat.user?.email || "No email"}. Status: {label}.</p>
        <div className="grid gap-3 font-semibold sm:grid-cols-2">
          <label>Who answers<select disabled={assigning} className={`mt-1 ${adminField}`} value={chat.assignedTo?._id || ""} onChange={(event) => run(assign({ chatId: chat._id, assignedTo: event.target.value }))}><option value="">Nobody yet</option>{staff.map((person) => <option key={person._id} value={person._id}>{person.name}{person._id === me?._id ? " (me)" : ""}</option>)}</select></label>
          <label>Priority<select disabled={updating} className={`mt-1 ${adminField}`} value={chat.priority} onChange={(event) => run(update({ chatId: chat._id, priority: event.target.value }))}>{Object.entries(priorities).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {chat.status === "open" ? <button type="button" disabled={updating} className={adminButton.secondary} onClick={() => run(update({ chatId: chat._id, status: "resolved" }))}>Mark as solved</button> : <button type="button" disabled={updating} className={adminButton.secondary} onClick={() => run(update({ chatId: chat._id, status: "open" }))}>Open again</button>}
          {chat.status !== "closed" && <button type="button" disabled={updating} className={adminButton.secondary} onClick={() => run(update({ chatId: chat._id, status: "closed" }))}>Close</button>}
          {["open", "in_progress"].includes(chat.request?.status) ? <Link className={adminButton.secondary} to={`/admin/customer-requests?search=${chat.request._id}`}>See its request</Link> : <button type="button" className={adminButton.secondary} onClick={() => setPanel("request")}>Open a customer request</button>}
        </div>
      </div>}
      {panel === "request" && <div className="max-h-[55dvh] overflow-y-auto"><RequestForm chat={chat} onDone={() => { setPanel(""); onChanged(); }} /></div>}
    </header>

    <div ref={list} tabIndex={0} role="log" aria-label="Messages" onScroll={({ currentTarget: box }) => { atEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80; }} className="min-h-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden overscroll-contain bg-gray-50 p-3 dark:bg-gray-900 sm:p-4">
      {isError ? <LoadError error={error} what="the messages" onRetry={refetch} /> : isLoading ? <p role="status" className="py-8 text-center">Loading…</p> : <>
        {data?.hasMore && <div className="text-center"><button type="button" className={adminButton.secondary} onClick={() => { atEnd.current = false; height.current = list.current.scrollHeight; setLimit(limit + 50); }}>Show older messages</button></div>}
        {!messages.length && !waiting.length && <EmptyState>No messages yet.</EmptyState>}
        {messages.map((row) => { const staffSide = row.isAdminReply || row.isBot, mine = staffSide && (row.sender?._id || row.sender) === me?._id;
          return <article key={row._id} className={`flex ${staffSide ? "justify-end" : "justify-start"}`}><div className={`min-w-0 max-w-[88%] rounded-xl px-3 py-2 text-sm shadow-sm sm:max-w-[70%] ${staffSide ? "bg-[#EEEDFE] text-[#0B1736]" : "bg-white text-gray-900 dark:bg-gray-800 dark:text-gray-100"}`}>
            <p className="text-xs font-semibold">{row.isBot ? "Automatic reply" : row.sender?.name || "Deleted account"}</p>
            {row.attachments?.map((url, i) => <a key={url} href={url} target="_blank" rel="noreferrer" className="my-1 block font-semibold underline">Open file {i + 1}</a>)}
            {editing?.id === row._id ? <form className="mt-1 space-y-2" onSubmit={(event) => { event.preventDefault(); own(row._id, "PUT", { message: editing.text.trim() }); }}><textarea aria-label="Change the message" autoFocus required rows={3} className={adminField} value={editing.text} onChange={(event) => setEditing({ ...editing, text: event.target.value })} /><div className="flex flex-wrap gap-2"><button className={adminButton.primary}>Save</button><button type="button" className={adminButton.secondary} onClick={() => setEditing(null)}>Cancel</button></div></form>
              : <p className="whitespace-pre-line [overflow-wrap:anywhere]">{row.message}</p>}
            <p className="mt-1 text-xs opacity-80">{pkDateTime(row.createdAt)}{row.isEdited ? ", edited" : ""}{staffSide && !row.isBot && (row.isRead ? ", read" : ", sent")}</p>
            {mine && !editing && <div className="mt-1 flex gap-4 text-xs font-semibold"><button type="button" className="min-h-8 underline" onClick={() => setEditing({ id: row._id, text: row.message })}>Edit</button><button type="button" className="min-h-8 underline" onClick={async () => { if (await ask({ title: "Delete this message?", message: "The customer will not see it any more.", danger: true, confirmText: "Delete" })) own(row._id, "DELETE"); }}>Delete</button></div>}
          </div></article>; })}
        {waiting.map((row) => <article key={row.id} className="flex justify-end"><div className="min-w-0 max-w-[88%] rounded-xl border border-dashed border-gray-400 bg-white px-3 py-2 text-sm dark:bg-gray-800 sm:max-w-[70%]"><p className="whitespace-pre-line [overflow-wrap:anywhere]">{row.message}</p>
          {row.failed ? <p role="alert" className="mt-1 text-xs font-semibold text-red-800 dark:text-red-300">{row.failed} <button type="button" className="min-h-8 underline" onClick={() => deliver(row)}>Try again</button> <button type="button" className="min-h-8 underline" onClick={() => setWaiting((rows) => rows.filter((item) => item.id !== row.id))}>Remove</button></p> : <p className="mt-1 text-xs">Sending…</p>}</div></article>)}
        {live.typing === chat._id && <p role="status" className="text-sm text-gray-600 dark:text-gray-300">{chat.customerName} is writing…</p>}</>}
    </div>

    <footer className="shrink-0 border-t border-gray-200 p-3 dark:border-gray-700">
      {panel === "replies" && <ul className="mb-3 max-h-48 divide-y divide-gray-200 overflow-y-auto rounded-lg border border-gray-300 dark:divide-gray-700 dark:border-gray-600">{!replies.length ? <li className="p-3 text-sm">No quick replies yet. Add them under Automatic and quick replies.</li> : replies.map((row) => <li key={row._id}><button type="button" className="min-h-11 w-full p-3 text-left text-sm hover:bg-[#EEEDFE] dark:hover:bg-gray-700" onClick={() => { setText(row.message); setPanel(""); }}><strong>{row.title}</strong><span className="block truncate text-gray-600 dark:text-gray-300">{row.message}</span></button></li>)}</ul>}
      <form onSubmit={submit} className="flex items-end gap-2">
        <input ref={picker} type="file" multiple aria-label="Choose files" className="hidden" accept=".jpg,.jpeg,.png,.webp,.pdf" onChange={(event) => { const files = [...event.target.files].slice(0, 5); event.target.value = ""; if (files.length) deliver({ id: Date.now(), message: text.trim() || files.map((file) => file.name).join(", "), files }), setText(""); }} />
        <button type="button" aria-label="Quick replies" aria-expanded={panel === "replies"} className={icon} onClick={() => setPanel(panel === "replies" ? "" : "replies")}><FiZap aria-hidden /></button>
        <button type="button" aria-label="Send files" className={icon} onClick={() => picker.current?.click()}><FiPaperclip aria-hidden /></button>
        <textarea aria-label="Write an answer" rows={1} maxLength={4000} placeholder="Answer" className={`${adminField} max-h-32 min-w-0 flex-1 resize-none`} value={text} onChange={(event) => { setText(event.target.value); live.write(chat._id); }} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event); }} />
        <button aria-label="Send" disabled={!text.trim()} className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary-500 text-[#0B1736] disabled:opacity-50"><FiSend aria-hidden /></button>
      </form>
    </footer>
  </section>;
};

/** One connection for the whole page. It only says that something changed. The saved messages always come from the server. */
const useLive = (chatId, onChange) => {
  const [connected, setConnected] = useState(false);
  const [event, setEvent] = useState(null);
  const [typing, setTyping] = useState("");
  const socket = useRef(null), last = useRef(0), change = useRef(onChange), current = useRef(chatId);
  change.current = onChange; current.current = chatId;
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return undefined;
    const link = io(SOCKET_BASE_URL, { auth: { token }, transports: ["websocket", "polling"], reconnectionDelay: 2000, reconnectionDelayMax: 30000 });
    let quiet;
    const changed = (data) => { setTyping(""); setEvent({ chatId: String(data?.chatId || ""), at: Date.now() }); change.current(); };
    link.on("connect", () => { setConnected(true); if (current.current) link.emit("join-support-chat", current.current); });
    link.on("disconnect", () => setConnected(false));
    for (const name of ["new-support-message", "new-support-chat", "support-chat-changed", "new-message", "message-deleted", "message-seen"]) link.on(name, changed);
    link.on("typing", (data) => { if (data.isAdmin) return; setTyping(String(data.chatId)); clearTimeout(quiet); quiet = setTimeout(() => setTyping(""), 4000); });
    link.on("stop-typing", () => setTyping(""));
    socket.current = link;
    return () => { clearTimeout(quiet); link.close(); socket.current = null; };
  }, []);
  useEffect(() => { setTyping(""); if (chatId && socket.current?.connected) socket.current.emit("join-support-chat", chatId); }, [chatId]);
  const write = (id) => { if (Date.now() - last.current < 2500) return; last.current = Date.now(); socket.current?.emit("typing", { chatId: id, isAdmin: true }); };
  return { connected, event, typing, write };
};

const SupportChat = () => {
  const [params] = useSearchParams();
  const [tab, setTab] = useState("chats");
  const [selected, setSelected] = useState(params.get("chatId") || "");
  const [filters, setFilters] = useState({ status: "open", owner: "", search: "" });
  const [page, setPage] = useState(1);
  const [ask, dialog] = useConfirm();
  const { data: me } = useGetMeQuery();
  const query = Object.fromEntries(Object.entries({ ...filters, page, limit: 20 }).filter(([, value]) => value));
  const { data, isLoading, isError, error, refetch } = useGetAllSupportChatsQuery(query, { pollingInterval: 20000, skipPollingIfUnfocused: true, refetchOnMountOrArgChange: true });
  const chats = data?.chats || [];
  // A chat opened from a notice or a request is found by its number, whatever the filters say.
  const listed = chats.find((row) => row._id === selected);
  const { data: single, refetch: refetchSingle, isFetching } = useGetAllSupportChatsQuery({ chatId: selected }, { skip: !selected || Boolean(listed) });
  const chat = listed || (selected && single?.chats?.find((row) => row._id === selected));
  const refresh = () => { refetch(); if (selected && !listed) refetchSingle(); };
  const live = useLive(selected, refresh);
  const open = (id) => { setSelected(id); inAddress(id); };
  const set = (key) => (event) => { setFilters({ ...filters, [key]: event.target.value }); setPage(1); };
  return (
    <AdminLayout>
      {dialog}
      <div className={selected && tab === "chats" ? "hidden md:block" : ""}>
        <PageHeader title="Live Chat" description="Chats between customers and SELLO staff. Longer cases belong in Customer Requests, and you can open one from a chat." />
        <AdminTabs label="Live Chat sections" value={tab} onChange={setTab} tabs={[{ id: "chats", label: "Chats" }, { id: "replies", label: "Automatic and quick replies" }]} />
      </div>
      {tab === "replies" ? <ChatReplySettings /> : <div className={`flex min-h-[26rem] min-w-0 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800 md:h-[calc(100dvh-15rem)] ${selected ? "h-[calc(100dvh-7rem)]" : ""}`}>
        <section aria-label="All chats" className={`${selected ? "hidden md:flex" : "flex"} min-w-0 w-full flex-col md:w-80 md:shrink-0 md:border-r md:border-gray-200 md:dark:border-gray-700 lg:w-96`}>
          <div className="grid shrink-0 grid-cols-2 gap-2 border-b border-gray-200 p-3 text-sm font-semibold dark:border-gray-700">
            <label className="col-span-2">Search<input type="search" placeholder="Name, email or subject" className={`mt-1 ${adminField}`} value={filters.search} onChange={set("search")} /></label>
            <label>Status<select className={`mt-1 ${adminField}`} value={filters.status} onChange={set("status")}><option value="">All</option>{Object.entries(states).map(([key, [name]]) => <option key={key} value={key}>{name}</option>)}</select></label>
            <label>Who answers<select className={`mt-1 ${adminField}`} value={filters.owner} onChange={set("owner")}><option value="">Everyone</option><option value="me">Me</option><option value="nobody">Nobody yet</option></select></label>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {isError ? <LoadError error={error} what="the chats" onRetry={refetch} /> : isLoading ? <p role="status" className="p-8 text-center">Loading…</p> : !chats.length ? <p className="p-8 text-center text-sm text-gray-600 dark:text-gray-300">No chat here.</p>
              : <ul className="divide-y divide-gray-200 dark:divide-gray-700">{chats.map((row) => <li key={row._id}><button type="button" aria-current={row._id === selected ? "true" : undefined} onClick={() => open(row._id)} className={`w-full p-3 text-left text-sm hover:bg-[#EEEDFE] dark:hover:bg-gray-700 ${row._id === selected ? "bg-[#EEEDFE] dark:bg-gray-700" : ""}`}>
                <span className="flex items-center gap-2"><strong className="min-w-0 flex-1 truncate text-[#0B1736] dark:text-white">{row.customerName}</strong>{row.online && <span className="shrink-0 text-xs font-semibold text-emerald-800 dark:text-emerald-300">Online</span>}<StatusBadge tone={(states[row.status] || states.open)[1]}>{(states[row.status] || states.open)[0]}</StatusBadge></span>
                <span className="mt-1 block truncate text-gray-700 dark:text-gray-200">{row.lastMessage || row.subject}</span>
                <span className="mt-1 block text-xs text-gray-600 dark:text-gray-300">{pkDateTime(row.lastMessageAt)}. {row.assignedTo?.name || "Nobody answers yet"}</span>
                {row.waitingSince && <span className="mt-1 inline-block"><StatusBadge tone="warn">Waiting {waited(row.waitingSince)}</StatusBadge></span>}
              </button></li>)}</ul>}
          </div>
          {data?.pagination?.pages > 1 && <nav aria-label="Pages" className="flex shrink-0 items-center justify-between gap-2 border-t border-gray-200 p-2 text-sm dark:border-gray-700"><button type="button" disabled={page <= 1} className={`${adminButton.secondary} !px-3`} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page} of {data.pagination.pages}</span><button type="button" disabled={page >= data.pagination.pages} className={`${adminButton.secondary} !px-3`} onClick={() => setPage(page + 1)}>Next</button></nav>}
        </section>
        <div className={`${selected ? "flex" : "hidden md:flex"} min-h-0 min-w-0 flex-1`}>
          {chat ? <ChatWindow key={chat._id} chat={chat} me={me} live={live} ask={ask} onBack={() => open("")} onChanged={refresh} />
            : <div className="grid flex-1 place-items-center p-6 text-center text-sm text-gray-600 dark:text-gray-300"><div>{!selected ? "Choose a chat from the list." : isFetching || isLoading ? "Loading…" : "This chat does not exist any more."}{selected && !isFetching && !isLoading && <p className="mt-3"><button type="button" className={adminButton.secondary} onClick={() => open("")}>All chats</button></p>}</div></div>}
        </div>
      </div>}
    </AdminLayout>
  );
};

export default SupportChat;
