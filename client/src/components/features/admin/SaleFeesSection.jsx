import { useState } from "react";
import toast from "react-hot-toast";
import {
  useAdminChangeSaleFeeMutation, useAdminGetSaleFeesQuery,
} from "../../../redux/services/adminApi";
import { feeChannels, feeStates } from "../../../utils/saleFee";

const field = "mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100";
const button = "min-h-11 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50";
const main = `${button} bg-primary-500 text-slate-950`, plain = `${button} border border-slate-300 text-slate-800 dark:border-slate-600 dark:text-slate-100`;
const box = "rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 sm:p-5";
const money = (value) => value == null ? "Not set" : `PKR ${Number(value).toLocaleString("en-PK")}`;
const time = (value) => value ? new Date(value).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" }) : "";
const amountOf = (rule) => rule.model === "percent" && rule.percent ? `${rule.percent}%` : rule.model === "fixed" && rule.fixedPkr ? money(rule.fixedPkr) : "No amount entered";
const steps = { pending: [["payable", "Confirm amount"], ["waived", "Waive"], ["reversed", "Cancel"]], payable: [["paid", "Mark paid"], ["waived", "Waive"], ["reversed", "Cancel"]], paid: [["reversed", "Reverse"]], waived: [["reversed", "Cancel"]], reversed: [] };

function FeeAction({ row, status, close }) {
  const [change, { isLoading }] = useAdminChangeSaleFeeMutation();
  const submit = async (event) => {
    event.preventDefault();
    try { await change({ id: row._id, status, ...Object.fromEntries(new FormData(event.currentTarget)) }).unwrap(); toast.success("Fee updated"); close(); }
    catch (error) { toast.error(error?.data?.message || "Could not update the fee"); }
  };
  return <form onSubmit={submit} className="mt-3 flex flex-wrap items-end gap-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-800">
    {status === "payable" && <label className="text-sm font-medium">Confirmed sale price in PKR<input name="saleAmount" type="number" min="1" step="1" required defaultValue={row.saleAmount ?? ""} className={field} /></label>}
    {status === "paid" && <label className="text-sm font-medium">Payment reference<input name="paymentReference" required minLength={3} maxLength={100} className={field} /></label>}
    <label className="min-w-0 flex-1 text-sm font-medium">{["waived", "reversed"].includes(status) ? "Reason" : "Note (optional)"}<input name="note" required={["waived", "reversed"].includes(status)} minLength={3} maxLength={500} className={field} /></label>
    <button className={main} disabled={isLoading}>{isLoading ? "Saving…" : "Save"}</button><button type="button" className={plain} onClick={close}>Close</button>
  </form>;
}

/** One account type at a time: its own settings, its own ledger and its own totals. */
export default function SaleFeesSection({ accountType }) {
  const label = accountType === "dealer" ? "Dealer" : "Normal User";
  const [filters, setFilters] = useState({ status: "", channel: "", search: "", page: 1 });
  const [action, setAction] = useState(null);
  const ledger = useAdminGetSaleFeesQuery({ accountType, limit: 25, ...filters });
  const { rows = [], totals = {} } = ledger.data?.data || {}, pages = ledger.data?.pagination?.pages || 1;
  return <section className="space-y-5">
    <div><h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">{label} fees</h2>
      <p className="mt-1 max-w-3xl text-sm text-slate-600 dark:text-slate-300">These records are only for {accountType === "dealer" ? "approved Dealers" : "Normal Users, and to dealers who are not approved yet"}. A fee is recorded as money owed. It is never taken from a wallet, a deposit or a payout. Each sale is charged once: a vehicle sold in an auction follows the auction fee only. Only the Super Admin can set the fees, in Auction Financial Settings.</p></div>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5">{Object.entries(feeStates).map(([key, [name]]) => <div key={key} className={box}><p className="text-sm text-slate-600 dark:text-slate-300">{name}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{money(totals[key]?.amount || 0)}</p><p className="text-xs text-slate-500 dark:text-slate-400">{totals[key]?.count || 0} records</p></div>)}</div>
    <div className={`${box} space-y-4`}>
      <h3 className="font-semibold">{label} fee records</h3>
      <form className="grid gap-3 sm:grid-cols-4" onSubmit={(event) => { event.preventDefault(); setFilters({ ...Object.fromEntries(new FormData(event.currentTarget)), page: 1 }); }}>
        <label className="text-sm font-medium">Name or email<input name="search" className={field} maxLength={100} /></label>
        <label className="text-sm font-medium">Status<select name="status" className={field}><option value="">All</option>{Object.entries(feeStates).map(([key, [name]]) => <option key={key} value={key}>{name}</option>)}</select></label>
        <label className="text-sm font-medium">Sale type<select name="channel" className={field}><option value="">All</option>{Object.entries(feeChannels).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
        <button className={`${plain} self-end`}>Search</button>
      </form>
      {ledger.isError ? <p role="alert" className="text-sm">Could not load the records.</p> : ledger.isLoading ? <p role="status" className="text-sm">Loading…</p> : !rows.length ? <p className="py-6 text-center text-sm text-slate-600 dark:text-slate-300">No fee records.</p>
        : <ul className="divide-y divide-slate-200 dark:divide-slate-700">{rows.map((row) => <li key={row._id} className="py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0"><p className="flex flex-wrap items-center gap-2 font-semibold">{row.vehicle}<span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${feeStates[row.status][1]}`}>{feeStates[row.status][0]}</span></p>
              <p className="break-words text-sm text-slate-600 dark:text-slate-300">{row.account?.name || "Account removed"} · {row.account?.email} · {feeChannels[row.channel]}</p>
              <p className="text-sm text-slate-600 dark:text-slate-300">Sale price {money(row.saleAmount)} · Fee {amountOf(row)}</p>
              <p className="break-all text-xs text-slate-500 dark:text-slate-400">Reference {row._id}{row.paymentReference ? ` · Paid with ${row.paymentReference}` : ""}</p></div>
            <div className="text-right"><p className="text-lg font-semibold tabular-nums">{money(row.amount)}</p>
              <div className="mt-2 flex flex-wrap justify-end gap-2">{steps[row.status].map(([status, name]) => <button key={status} type="button" className={plain} onClick={() => setAction({ id: row._id, status })}>{name}</button>)}</div></div>
          </div>
          {action?.id === row._id && <FeeAction key={action.status} row={row} status={action.status} close={() => setAction(null)} />}
          <ol className="mt-2 space-y-0.5 text-xs text-slate-500 dark:text-slate-400">{row.history.map((step, index) => <li key={index}>{time(step.at)} · {feeStates[step.status][0]}{step.by?.name ? ` by ${step.by.name}` : ""}{step.note ? ` · ${step.note}` : ""}</li>)}</ol>
        </li>)}</ul>}
      {pages > 1 && <div className="flex items-center justify-center gap-3"><button type="button" className={plain} disabled={filters.page === 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous</button><span className="text-sm">Page {filters.page} of {pages}</span><button type="button" className={plain} disabled={filters.page >= pages} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next</button></div>}
    </div>
  </section>;
}
