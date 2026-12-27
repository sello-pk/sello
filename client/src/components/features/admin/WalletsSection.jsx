import { useState } from "react";
import toast from "react-hot-toast";
import { useAdminDecideWalletAdjustmentMutation, useAdminGetAllWalletsQuery, useAdminUpdateWalletBalanceMutation, useAdminWalletAdjustmentsQuery } from "../../../redux/services/adminApi";
import { useGetMeQuery } from "../../../redux/services/api";
import { hasRolePermission } from "../../../utils/roleAccess";
import Pagination from "./Pagination";
import { AdminTabs, EmptyState, LoadError, StatusBadge, adminButton, adminCard, adminField, pkDateTime, pkr, useConfirm } from "./AdminUI";

const th = "px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide";
const small = `${adminButton.secondary} !px-3`;

/** Wallet balances and manual changes. A change needs a reason, and a second person unless the Super Admin set a limit. */
const WalletsSection = () => {
  const { data: me } = useGetMeQuery();
  const canChange = hasRolePermission(me, "managePayments");
  const [view, setView] = useState("wallets");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [changesPage, setChangesPage] = useState(1);
  const [target, setTarget] = useState(null);
  const wallets = useAdminGetAllWalletsQuery({ page, limit: 20, search: search.trim() });
  const changes = useAdminWalletAdjustmentsQuery({ page: changesPage, limit: 20 });
  const waiting = useAdminWalletAdjustmentsQuery({ status: "pending", limit: 1 });
  const [update, { isLoading: saving }] = useAdminUpdateWalletBalanceMutation();
  const [decide] = useAdminDecideWalletAdjustmentMutation();
  const [ask, dialog] = useConfirm();

  const send = async (body) => {
    try { const result = await update(body).unwrap(); toast.success(result.message, { duration: 6000 }); return true; }
    catch (error) { toast.error(error?.data?.message || "The wallet was not changed"); return false; }
  };
  const submit = async (event) => {
    event.preventDefault();
    if (await send({ userId: target.user._id, type: target.type, amount: Number(target.amount), reason: target.reason.trim() })) setTarget(null);
  };
  const freeze = async (wallet) => {
    const frozen = wallet.isActive === false;
    const reason = await ask({ title: `${frozen ? "Unfreeze" : "Freeze"} the wallet of ${wallet.user?.name}?`, danger: !frozen, input: { label: "Reason", min: 10 }, confirmText: frozen ? "Unfreeze" : "Freeze" });
    if (reason) send({ userId: wallet.user._id, isActive: frozen, reason });
  };
  const answer = async (row, action) => {
    const mine = String(row.requested?.by) === String(me?._id);
    const note = action === "approve"
      ? await ask({ title: "Confirm this wallet change?", message: `${row.type === "credit" ? "Add" : "Take"} ${pkr(row.amount)} ${row.type === "credit" ? "to" : "from"} the wallet of ${row.user?.name}. Reason: ${row.reason}`, confirmText: "Confirm" })
      : await ask({ title: mine ? "Withdraw your request?" : "Reject this wallet change?", danger: true, input: { label: "Why?", min: 5 }, confirmText: mine ? "Withdraw" : "Reject" });
    if (!note) return;
    try { toast.success((await decide({ id: row._id, action, note: note === true ? "" : note }).unwrap()).message); } catch (error) { toast.error(error?.data?.message || "Nothing was changed"); }
  };

  return (
    <section>
      {dialog}
      <AdminTabs label="Wallet pages" value={view} onChange={setView} tabs={[{ id: "wallets", label: "Wallets" }, { id: "changes", label: "Manual changes", count: waiting.data?.pagination?.total }]} />
      <p className="mb-4 text-sm text-gray-700 dark:text-gray-200">Every manual change needs a second staff member before money moves. Nobody can change their own wallet.</p>

      {view === "wallets" && <>
        <label className="mb-4 block text-sm font-semibold">Search a customer
          <input type="search" className={`mt-1 ${adminField}`} placeholder="Name, email or phone" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></label>
        {wallets.isError ? <LoadError error={wallets.error} what="wallets" onRetry={wallets.refetch} />
          : wallets.isLoading ? <p role="status" className="py-8 text-center">Loading wallets…</p>
            : !wallets.data?.wallets?.length ? <EmptyState>No wallet found.</EmptyState>
              : <div className={`${adminCard} overflow-x-auto !p-0`}><table className="w-full text-sm">
                <thead className="bg-[#EEEDFE] text-[#0B1736]"><tr>{["Customer", "Balance", "Held for bids", "Security deposits held", "Status", "Last activity", ...(canChange ? ["Actions"] : [])].map((text) => <th key={text} scope="col" className={th}>{text}</th>)}</tr></thead>
                <tbody className="divide-y divide-gray-200 dark:divide-gray-700">{wallets.data.wallets.map((wallet) => <tr key={wallet._id}>
                  <td className="px-4 py-3"><strong className="block">{wallet.user?.name || "Deleted account"}</strong><span className="text-gray-600 dark:text-gray-300">{wallet.user?.email}</span></td>
                  <td className="whitespace-nowrap px-4 py-3 font-bold">{pkr(wallet.balance)}</td><td className="whitespace-nowrap px-4 py-3">{pkr(wallet.totalBidHeld)}</td><td className="whitespace-nowrap px-4 py-3">{pkr(wallet.totalDepositHeld)}</td>
                  <td className="px-4 py-3"><StatusBadge tone={wallet.isActive === false ? "bad" : "good"}>{wallet.isActive === false ? "Frozen" : "Active"}</StatusBadge></td>
                  <td className="whitespace-nowrap px-4 py-3">{pkDateTime(wallet.lastTransactionAt)}</td>
                  {canChange && <td className="px-4 py-3">{!wallet.user || wallet.user._id === me?._id ? <span className="text-gray-600">{wallet.user ? "Your own wallet" : "—"}</span> : <div className="flex flex-wrap gap-2">
                    <button type="button" className={small} onClick={() => setTarget({ ...wallet, type: "credit", amount: "", reason: "" })}>Add money</button>
                    <button type="button" className={small} onClick={() => setTarget({ ...wallet, type: "debit", amount: "", reason: "" })}>Take money</button>
                    <button type="button" className={small} onClick={() => freeze(wallet)}>{wallet.isActive === false ? "Unfreeze" : "Freeze"}</button></div>}</td>}
                </tr>)}</tbody></table></div>}
        <Pagination currentPage={page} totalPages={Math.ceil((wallets.data?.pagination?.total || 0) / 20)} totalItems={wallets.data?.pagination?.total || 0} onPageChange={setPage} />
      </>}

      {view === "changes" && (changes.isError ? <LoadError error={changes.error} what="wallet changes" onRetry={changes.refetch} />
        : !changes.data?.adjustments?.length ? <EmptyState>No manual wallet change yet.</EmptyState>
          : <><ul className="space-y-3">{changes.data.adjustments.map((row) => {
            const mine = String(row.requested?.by) === String(me?._id);
            return <li key={row._id} className={adminCard}>
              <div className="flex flex-wrap items-center gap-2"><strong>{row.type === "credit" ? "Add" : "Take"} {pkr(row.amount)}</strong><span>{row.type === "credit" ? "to" : "from"} {row.user?.name} ({row.user?.email})</span>
                <StatusBadge tone={{ pending: "warn", applied: "good", rejected: "bad" }[row.status]}>{{ pending: "Waiting for a second person", applied: "Done", rejected: "Rejected" }[row.status]}</StatusBadge></div>
              <p className="mt-2 text-sm">Reason: {row.reason}</p>
              <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">Asked by {row.requested?.name} ({row.requested?.role || "Admin"}) on {pkDateTime(row.requested?.at)}{row.decided?.name && `. ${row.status === "applied" ? "Confirmed" : "Rejected"} by ${row.decided.name} on ${pkDateTime(row.decided.at)}${row.decided.note ? `: ${row.decided.note}` : ""}`}</p>
              {row.status === "pending" && canChange && <div className="mt-3 flex flex-wrap items-center gap-2">
                {!mine && row.user?._id !== me?._id && <button type="button" className={adminButton.primary} onClick={() => answer(row, "approve")}>Confirm</button>}
                <button type="button" className={adminButton.secondary} onClick={() => answer(row, "reject")}>{mine ? "Withdraw" : "Reject"}</button>
                {mine && <span className="text-sm text-gray-600 dark:text-gray-300">Another staff member must confirm your request.</span>}</div>}
            </li>;
          })}</ul><Pagination currentPage={changesPage} totalPages={changes.data.pagination.pages} totalItems={changes.data.pagination.total} onPageChange={setChangesPage} /></>)}

      {target && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
        <form onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="wallet-title" className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl bg-white p-6 shadow-xl dark:bg-gray-800">
          <h2 id="wallet-title" className="text-lg font-bold text-[#0B1736] dark:text-white">{target.type === "credit" ? "Add money to" : "Take money from"} the wallet of {target.user.name}</h2>
          <p className="mt-1 text-sm">Balance now: <strong>{pkr(target.balance)}</strong></p>
          <label className="mt-4 block text-sm font-semibold">Amount (PKR)<input type="number" min="1" step="1" required className={`mt-1 ${adminField}`} value={target.amount} onChange={(event) => setTarget({ ...target, amount: event.target.value })} /></label>
          <label className="mt-4 block text-sm font-semibold">Reason<textarea rows={3} required minLength={10} maxLength={300} className={`mt-1 ${adminField}`} placeholder="Example: cash received at the Lahore office, receipt 214" value={target.reason} onChange={(event) => setTarget({ ...target, reason: event.target.value })} /></label>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">The customer sees this reason. Your name is saved with the change.</p>
          <div className="mt-6 flex justify-end gap-3"><button type="button" className={adminButton.secondary} onClick={() => setTarget(null)}>Cancel</button><button type="submit" disabled={saving} className={adminButton.primary}>{saving ? "Saving…" : "Save"}</button></div>
        </form></div>}
    </section>
  );
};

export default WalletsSection;
