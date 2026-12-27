import { useState } from "react";
import toast from "react-hot-toast";
import { useCheckSecurityEventMutation, useGetSecurityEventsQuery } from "../../../redux/services/adminApi";
import { AdminTabs, EmptyState, LoadError, StatusBadge, adminButton, adminCard, pkDateTime, useConfirm } from "./AdminUI";

const types = {
  multiple_accounts_bidding: ["Several accounts, one internet address", "Different accounts bid on the same vehicle from one address. It can be a family or an office."],
  repeat_unpaid_win: ["Won again and did not pay", "This person won more than one vehicle and did not pay in time."],
  rapid_bidding: ["Very fast bidding", "More than 5 bids in 10 seconds."],
  failed_wallet_payment: ["Wallet payment failed", "A payment for a won vehicle could not be taken."],
  many_failed_logins: ["Too many wrong passwords", "Sign-in was stopped for 15 minutes."],
};
const tones = { critical: "bad", high: "bad", medium: "warn", low: "quiet" };
const facts = (details = {}) => [details.otherAccounts && `Other accounts: ${details.otherAccounts}`, details.unpaidWins && `Unpaid wins: ${details.unpaidWins}`, details.reason, details.account].filter(Boolean).join(". ");

/** Things that staff should look at. The monitor never blocks or charges anybody by itself. */
const AuctionRiskMonitor = ({ canCheck }) => {
  const [view, setView] = useState("open");
  const { data = [], isLoading, isError, error, refetch } = useGetSecurityEventsQuery({ resolved: String(view === "done"), limit: 100 });
  const [check] = useCheckSecurityEventMutation();
  const [ask, dialog] = useConfirm();
  const done = async (row) => {
    const note = await ask({ title: "Mark as checked?", input: { label: "What did you find?", min: 5 }, confirmText: "Checked" });
    if (!note) return;
    try { await check({ id: row._id, note }).unwrap(); toast.success("Marked as checked"); } catch (reason) { toast.error(reason?.data?.message || "Nothing was changed"); }
  };
  return (
    <section>
      {dialog}
      <p className="mb-4 text-sm text-gray-700 dark:text-gray-200">SELLO writes these warnings by itself. They are hints for staff. Nobody is blocked or charged because of them.</p>
      <AdminTabs label="Warnings" value={view} onChange={setView} tabs={[{ id: "open", label: "To check" }, { id: "done", label: "Checked" }]} />
      {isError ? <LoadError error={error} what="warnings" onRetry={refetch} /> : isLoading ? <p role="status" className="py-8 text-center">Loading…</p> : !data.length ? <EmptyState>{view === "open" ? "Nothing to check." : "Nothing checked yet."}</EmptyState>
        : <ul className="space-y-3">{data.map((row) => { const [title, meaning] = types[row.type] || [row.type.replace(/_/g, " "), ""]; const car = row.auctionCarId?.car; return <li key={row._id} className={adminCard}>
          <div className="flex flex-wrap items-center gap-2"><h3 className="font-bold text-[#0B1736] dark:text-white">{title}</h3><StatusBadge tone={tones[row.severity]}>{row.severity}</StatusBadge>{row.count > 1 && <StatusBadge>{row.count} times</StatusBadge>}</div>
          <p className="mt-1 text-sm">{meaning} {facts(row.details)}</p>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{row.userId ? `${row.userId.name} (${row.userId.email})` : "Unknown person"}{car && `, ${car.title || [car.year, car.make, car.model].filter(Boolean).join(" ")}`}, {pkDateTime(row.lastAt || row.createdAt)}</p>
          {row.resolved ? <p className="mt-2 text-sm">Checked by {row.resolvedBy?.name || "staff"}: {row.note}</p> : canCheck && <button type="button" className={`mt-3 ${adminButton.secondary}`} onClick={() => done(row)}>Mark as checked</button>}
        </li>; })}</ul>}
    </section>
  );
};

export default AuctionRiskMonitor;
