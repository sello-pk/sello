import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FiX } from "react-icons/fi";
import AdminLayout from "../../components/features/admin/AdminLayout";
import Pagination from "../../components/features/admin/Pagination";
import { AdminTabs, EmptyState, LoadError, PageHeader, StatusBadge, adminButton, adminCard, adminField, pkDateTime, tabInAddress } from "../../components/features/admin/AdminUI";
import { useGetAllChatsQuery, useGetChatMessagesQuery, useSupportOverviewQuery } from "../../redux/services/adminApi";
import { useGetMeQuery } from "../../redux/services/api";
import { hasRolePermission } from "../../utils/roleAccess";
import { trapFocus } from "../../utils/keyboardNavigation";
import { ROUTES } from "../../routes";

const states = { open: ["Open", "info"], resolved: ["Solved", "good"], closed: ["Closed", "quiet"] };
const minutes = (value) => value === null || value === undefined ? "No answers yet" : value < 60 ? `${value} min` : value < 1440 ? `${Math.round(value / 6) / 10} h` : `${Math.round(value / 144) / 10} days`;
const customer = (chat) => chat.participants?.find((person) => person && person.role !== "admin")?.name || "Deleted account";
const box = "overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800";
const cell = "px-4 py-3 text-left text-sm align-top";

/** Reading a chat here is written to the Activity Log. It does not mark the messages as read. */
const Reader = ({ chat, canAnswer, onClose }) => {
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, error, refetch } = useGetChatMessagesQuery({ chatId: chat._id, page, limit: 50 }, { refetchOnMountOrArgChange: true });
  const panel = useRef(null), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => { const before = document.activeElement, release = trapFocus(panel.current, () => close.current()); return () => { release?.(); before?.focus?.(); }; }, []);
  return <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-3" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="reader-title" tabIndex={-1} className="flex max-h-[90dvh] w-full max-w-2xl flex-col rounded-xl bg-white shadow-xl dark:bg-gray-800">
      <div className="flex items-start justify-between gap-3 border-b border-gray-200 p-4 dark:border-gray-700"><div className="min-w-0"><h2 id="reader-title" className="[overflow-wrap:anywhere] font-bold text-[#0B1736] dark:text-white">{chat.chatType === "support" ? customer(chat) : chat.car?.title || "Deleted advert"}</h2><p className="text-sm text-gray-600 [overflow-wrap:anywhere] dark:text-gray-300">{chat.chatType === "support" ? chat.subject : chat.participants?.filter(Boolean).map((person) => person.name).join(" and ")}</p></div>
        <button type="button" aria-label="Close" onClick={onClose} className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700"><FiX aria-hidden /></button></div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden bg-gray-50 p-4 dark:bg-gray-900">
        {isError ? <LoadError error={error} what="the messages" onRetry={refetch} /> : isLoading ? <p role="status" className="py-8 text-center">Loading…</p> : !data?.messages?.length ? <EmptyState>No messages.</EmptyState>
          : data.messages.map((row) => { const staff = row.isAdminReply || row.isBot; return <article key={row._id} className={`flex ${staff ? "justify-end" : "justify-start"}`}><div className={`min-w-0 max-w-[88%] rounded-xl px-3 py-2 text-sm shadow-sm ${staff ? "bg-[#EEEDFE] text-[#0B1736]" : "bg-white dark:bg-gray-800"}`}><p className="text-xs font-semibold">{row.isBot ? "Automatic reply" : row.sender?.name || "Deleted account"}</p><p className="whitespace-pre-line [overflow-wrap:anywhere]">{row.message}</p><p className="mt-1 text-xs opacity-80">{pkDateTime(row.createdAt)}</p></div></article>; })}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-gray-200 p-3 dark:border-gray-700">
        {data?.pagination?.pages > page && <button type="button" className={adminButton.secondary} onClick={() => setPage(page + 1)}>Older messages</button>}{page > 1 && <button type="button" className={adminButton.secondary} onClick={() => setPage(page - 1)}>Newer messages</button>}
        {chat.chatType === "support" && canAnswer && <Link className={adminButton.primary} to={ROUTES.admin.supportChatWithId(chat._id)}>Answer in Live Chat</Link>}</div>
    </div>
  </div>;
};

const Team = ({ onOpen }) => {
  const { data, isLoading, isError, error, refetch } = useSupportOverviewQuery(undefined, { pollingInterval: 60000, skipPollingIfUnfocused: true, refetchOnMountOrArgChange: true });
  if (isError) return <LoadError error={error} what="the support figures" onRetry={refetch} />;
  if (isLoading) return <p role="status" className="py-10 text-center">Loading…</p>;
  return <>
    <dl className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">{[["Open chats", data.open], ["Waiting for an answer", data.waiting], ["Nobody answers yet", data.unowned], ["Usual answer time", minutes(data.answerMinutes)]].map(([name, value]) => <div key={name} className={`${adminCard} !p-4`}><dt className="text-sm text-gray-700 dark:text-gray-200">{name}</dt><dd className="mt-1 text-xl font-bold text-[#0B1736] dark:text-white">{value}</dd></div>)}</dl>
    <h2 className="mb-2 font-bold text-[#0B1736] dark:text-white">Customers who wait the longest</h2>
    {!data.longest.length ? <EmptyState>Nobody is waiting.</EmptyState> : <div className={box}><table className="w-full"><thead><tr>{["Customer", "Subject", "Waiting since", "Who answers", "Action"].map((name) => <th key={name} scope="col" className={cell}>{name}</th>)}</tr></thead>
      <tbody>{data.longest.map((row) => <tr key={row._id} className="border-t border-gray-200 dark:border-gray-700"><td className={cell}>{row.customer}</td><td className={`${cell} [overflow-wrap:anywhere]`}>{row.subject}</td><td className={cell}>{pkDateTime(row.since)}</td><td className={cell}>{row.owner || "Nobody yet"}</td><td className={cell}><button type="button" className={`${adminButton.secondary} !px-3`} onClick={() => onOpen({ _id: row._id, chatType: "support", subject: row.subject, participants: [{ name: row.customer }] })}>Read</button></td></tr>)}</tbody></table></div>}
    <h2 className="mb-2 mt-8 font-bold text-[#0B1736] dark:text-white">Staff in the last 30 days</h2>
    <p className="mb-2 text-sm text-gray-600 dark:text-gray-300">The answer time runs from the first message that waits to the first answer of a staff member. Half of the answers were faster than the time shown. Automatic replies do not count.</p>
    <div className={box}><table className="w-full"><thead><tr>{["Name", "Role", "Open chats", "Waiting now", "Chats answered", "Messages", "Answer time"].map((name) => <th key={name} scope="col" className={cell}>{name}</th>)}</tr></thead>
      <tbody>{data.staff.map((row) => <tr key={row._id} className="border-t border-gray-200 dark:border-gray-700"><td className={`${cell} font-semibold`}>{row.name}</td><td className={cell}>{row.role}</td><td className={cell}>{row.open}</td><td className={cell}>{row.waiting}</td><td className={cell}>{row.chats}</td><td className={cell}>{row.messages}</td><td className={cell}>{minutes(row.answerMinutes)}</td></tr>)}</tbody></table></div>
  </>;
};

const Chats = ({ type, onOpen }) => {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, error, refetch } = useGetAllChatsQuery({ type, page, limit: 20, ...(search ? { search } : {}) }, { refetchOnMountOrArgChange: true });
  const rows = data?.chats || [], support = type === "support";
  return <>
    <label className={`${adminCard} mb-4 block text-sm font-semibold`}>Search<input type="search" className={`mt-1 ${adminField}`} placeholder={support ? "Name, email or subject" : "Name, email or advert"} value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></label>
    {isError ? <LoadError error={error} what="the chats" onRetry={refetch} /> : isLoading ? <p role="status" className="py-10 text-center">Loading…</p> : !rows.length ? <EmptyState>No chat here.</EmptyState>
      : <div className={box}><table className="w-full"><thead><tr>{(support ? ["Customer", "Subject", "Status", "Who answers", "Last message", "Action"] : ["Advert", "People", "Reported", "Last message", "Action"]).map((name) => <th key={name} scope="col" className={cell}>{name}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row._id} className="border-t border-gray-200 dark:border-gray-700">
          {support ? <><td className={`${cell} font-semibold`}>{customer(row)}</td><td className={`${cell} [overflow-wrap:anywhere]`}>{row.subject || "—"}</td><td className={cell}><StatusBadge tone={(states[row.status] || states.open)[1]}>{(states[row.status] || states.open)[0]}</StatusBadge></td><td className={cell}>{row.assignedTo?.name || "Nobody yet"}</td></>
            : <><td className={`${cell} font-semibold [overflow-wrap:anywhere]`}>{row.car?.title || "Deleted advert"}</td><td className={cell}>{row.participants?.filter(Boolean).map((person) => person.name).join(", ") || "—"}</td><td className={cell}>{row.reported ? <StatusBadge tone="bad">Reported</StatusBadge> : "No"}</td></>}
          <td className={cell}>{pkDateTime(row.lastMessageAt)}</td><td className={cell}><button type="button" className={`${adminButton.secondary} !px-3`} onClick={() => onOpen(row)}>Read</button></td></tr>)}</tbody></table></div>}
    <Pagination currentPage={page} totalPages={data?.pagination?.pages || 1} totalItems={data?.pagination?.total || 0} onPageChange={setPage} />
  </>;
};

const tabs = [{ id: "team", label: "Team and waiting customers" }, { id: "support", label: "Support chats" }, { id: "car", label: "Buyer and seller chats" }];
const ChatMonitoring = () => {
  const [tab, setTab] = useState(() => { const asked = new URLSearchParams(window.location.search).get("tab"); return tabs.some(({ id }) => id === asked) ? asked : "team"; });
  const [chat, setChat] = useState(null);
  const { data: me } = useGetMeQuery();
  return (
    <AdminLayout>
      <PageHeader title="Chat Monitoring" description="For supervisors: who is waiting, who answers and how fast. Opening somebody's chat is written to the Activity Log." />
      <AdminTabs label="Chat Monitoring sections" tabs={tabs} value={tab} onChange={(id) => { setTab(id); tabInAddress(id, "team"); }} />
      {tab === "team" ? <Team onOpen={setChat} /> : <Chats key={tab} type={tab} onOpen={setChat} />}
      {chat && <Reader key={chat._id} chat={chat} canAnswer={hasRolePermission(me, "manageSupportTickets") || hasRolePermission(me, "respondToInquiries")} onClose={() => setChat(null)} />}
    </AdminLayout>
  );
};

export default ChatMonitoring;
