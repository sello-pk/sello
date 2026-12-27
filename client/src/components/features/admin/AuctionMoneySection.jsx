import { useState } from "react";
import { useSelector } from "react-redux";
import toast from "react-hot-toast";
import { useBlockBidderMutation, useDecideAuctionPenaltyMutation, useGetAuctionMoneyQuery, useRecordBuyerFeeMutation, useUnblockBidderMutation } from "../../../redux/services/adminApi";
import { useGetMeQuery } from "../../../redux/services/api";
import { canChangeAuctionFinance, hasRolePermission } from "../../../utils/roleAccess";

const field = "mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100";
const button = "min-h-11 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50";
const main = `${button} bg-primary-500 text-slate-950`, plain = `${button} border border-slate-300 text-slate-800 dark:border-slate-600 dark:text-slate-100`;
const box = "rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 sm:p-5";
const soft = "text-sm text-slate-600 dark:text-slate-300";
const money = (value) => `PKR ${Number(value || 0).toLocaleString("en-PK")}`;
const time = (value) => value ? new Date(value).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" }) : "";
const vehicle = ({ auctionCar }) => auctionCar?.car ? [auctionCar.car.year, auctionCar.car.make, auctionCar.car.model].filter(Boolean).join(" ") : "Vehicle removed";
const tone = { applied: "bg-rose-100 text-rose-900", review: "bg-amber-100 text-amber-900", payable: "bg-sky-100 text-sky-900", paid: "bg-emerald-100 text-emerald-800" };
const words = { applied: "Applied", review: "Needs review", closed: "Closed", reversed: "Reversed", payable: "To pay", paid: "Paid", cancelled: "Cancelled", refunded: "Returned",
  return_rest: "Rest of deposit returned", close_outstanding: "Outstanding amount closed" };
const Badge = ({ status }) => <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone[status] || "bg-slate-200 text-slate-800"}`}>{words[status] || status}</span>;
const History = ({ rows = [] }) => <ol className="mt-2 space-y-0.5 text-xs text-slate-500 dark:text-slate-400">{rows.map((step, index) => <li key={index}>{time(step.at)} · {words[step.status] || step.status}{step.by?.name ? ` by ${step.by.name}` : ""}{step.note ? ` · ${step.note}` : ""}</li>)}</ol>;

/** A small form that opens under one record. Every decision needs a written reason or reference. */
function Ask({ label, extra, send, close, action }) {
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try { const result = await send(Object.fromEntries(new FormData(event.currentTarget))); toast.success(result?.message || "Saved"); close(); }
    catch (error) { toast.error(error?.data?.message || "Could not save"); setBusy(false); }
  };
  return <form onSubmit={submit} className="mt-3 flex flex-wrap items-end gap-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-800">
    {extra}<label className="min-w-0 flex-1 basis-56 text-sm font-medium">{label}<input name={label === "Payment reference" ? "reference" : "reason"} required minLength={label === "Payment reference" ? 3 : 5} maxLength={500} className={field} /></label>
    <button className={main} disabled={busy}>{busy ? "Saving…" : action}</button><button type="button" className={plain} onClick={close}>Close</button>
  </form>;
}

function BlockForm({ user, close }) {
  const [block] = useBlockBidderMutation();
  const [kind, setKind] = useState("temporary");
  return <Ask label="Reason" action="Stop bidding" close={close} send={(body) => block({ user, ...body }).unwrap()} extra={<>
    <label className="text-sm font-medium">Block<select name="kind" className={field} value={kind} onChange={(event) => setKind(event.target.value)}><option value="temporary">Temporary</option><option value="permanent">Permanent</option></select></label>
    {kind === "temporary" && <label className="text-sm font-medium">Days<input name="days" type="number" min="1" max="730" step="1" required className={`${field} max-w-28`} /></label>}</>} />;
}

const List = ({ title, hint, rows, empty, children }) => <section className={box}><h3 className="font-semibold">{title}</h3>{hint && <p className={`mt-1 ${soft}`}>{hint}</p>}
  {rows.length ? <ul className="mt-2 divide-y divide-slate-200 dark:divide-slate-700">{rows.map(children)}</ul> : <p className={`py-6 text-center ${soft}`}>{empty}</p>}</section>;

/** What happened with auction deposits, buyer fees, penalties and blocks. Amounts and rules are set elsewhere, by the Super Admin only. */
export default function AuctionMoneySection() {
  const { data: me } = useGetMeQuery();
  const user = useSelector((state) => state.auth?.user) || me?.user || me;
  const { data, isLoading, isError, refetch } = useGetAuctionMoneyQuery(undefined, { refetchOnMountOrArgChange: true });
  const [decide] = useDecideAuctionPenaltyMutation();
  const [recordFee] = useRecordBuyerFeeMutation();
  const [unblock] = useUnblockBidderMutation();
  const [open, setOpen] = useState(null);
  if (isError) return <p role="alert" className={box}>Could not load the records. <button type="button" className="underline" onClick={refetch}>Try again</button></p>;
  if (isLoading || !data) return <p role="status" className={soft}>Loading…</p>;
  const owner = canChangeAuctionFinance(user), canBlock = hasRolePermission(user, "manageAuctions"), canPay = hasRolePermission(user, "managePayments");
  const close = () => setOpen(null);
  const Button = ({ id, name, children }) => <button type="button" className={plain} onClick={() => setOpen({ id, name })}>{children}</button>;
  const blocked = (id) => data.blocks.some((row) => row.active && String(row.user?._id) === String(id));
  return <div className="space-y-5">
    <List title="Winners who did not pay" hint="Repeat cases come first. A block stops all bidding until it ends or is removed." rows={data.unpaidWinners} empty="No unpaid wins.">{(row) => <li key={row._id} className="py-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><p className="font-semibold">{row.user?.name || "Account removed"}</p><p className={`break-words ${soft}`}>{row.user?.email} · {row.wins} unpaid {row.wins === 1 ? "win" : "wins"} · last {time(row.last)}</p></div>
        {canBlock && row.user && (blocked(row._id) ? <span className={soft}>Bidding stopped</span> : <Button id={row._id} name="block">Stop bidding</Button>)}</div>
      {open?.id === row._id && open.name === "block" && <BlockForm user={row._id} close={close} />}</li>}</List>
    <List title="Unpaid winner penalties" hint={owner ? "Every decision needs a reason and is recorded with your name." : "Only the Super Admin can change a penalty."} rows={data.penalties} empty="No penalties.">{(row) => <li key={row._id} className="py-4">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1 basis-64"><p className="flex flex-wrap items-center gap-2 font-semibold">{vehicle(row)}<Badge status={row.status} /></p>
        <p className={`break-words ${soft}`}>{row.account?.name || "Account removed"} · {row.account?.email}</p>
        <p className={soft}>Winning bid {money(row.winningBid)} · Deposit {money(row.deposit)} · Penalty {money(row.amount)}</p>
        <p className={soft}>SELLO {money(row.selloShare)} · Dealer {row.dealer?.name || ""} {money(row.dealerShare)}</p>
        {row.remaining > 0 && <p className={soft}>Rest of the deposit {money(row.remaining)}: {row.remainingReturned ? "returned" : "waiting for a decision"}</p>}
        {row.outstanding > 0 && <p className="text-sm font-medium text-rose-700 dark:text-rose-300">{money(row.outstanding)} was not covered by the deposit</p>}</div>
        <div className="text-right"><p className="text-lg font-semibold tabular-nums">{money(row.deducted)}</p>
          {owner && row.status !== "reversed" && <div className="mt-2 flex flex-wrap justify-end gap-2">{row.remaining > 0 && !row.remainingReturned && <Button id={row._id} name="return_rest">Return the rest</Button>}
            {row.outstanding > 0 && <Button id={row._id} name="close_outstanding">Close outstanding</Button>}<Button id={row._id} name="reverse">Reverse penalty</Button></div>}</div></div>
      {open?.id === row._id && <Ask key={open.name} label="Reason" action={{ return_rest: "Return the rest", close_outstanding: "Close outstanding", reverse: "Reverse penalty" }[open.name]} close={close} send={(body) => decide({ id: row._id, action: open.name, ...body }).unwrap()} />}
      <History rows={row.history} /></li>}</List>
    <List title="Buyer fees" hint="Separate from the vehicle price, deposits, penalties and seller fees." rows={data.buyerFees} empty="No buyer fees.">{(row) => <li key={row._id} className="py-4">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="flex flex-wrap items-center gap-2 font-semibold">{vehicle(row)}<Badge status={row.status} /></p>
        <p className={`break-words ${soft}`}>{row.account ? `${row.account.name} · ${row.account.email}` : row.floorBuyer?.name ? `${row.floorBuyer.name} (yard) · ${row.floorBuyer.phone}` : "Account removed"}</p>
        {row.reference && <p className={soft}>Paid with {row.reference}</p>}</div>
        <div className="text-right"><p className="text-lg font-semibold tabular-nums">{money(row.amount)}</p>
          {canPay && row.status === "payable" && <div className="mt-2"><Button id={row._id} name="paid">Record outside payment</Button></div>}
          {canPay && row.status === "paid" && row.method === "outside" && <div className="mt-2"><Button id={row._id} name="refunded">Record return</Button></div>}</div></div>
      {open?.id === row._id && <Ask label="Payment reference" action="Save" close={close} send={(body) => recordFee({ id: row._id, status: open.name, ...body }).unwrap()} />}
      <History rows={row.history} /></li>}</List>
    <List title="Bidding blocks" rows={data.blocks} empty="No blocks.">{(row) => <li key={row._id} className="py-4">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="flex flex-wrap items-center gap-2 font-semibold">{row.user?.name || "Account removed"}<span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${row.active ? "bg-rose-100 text-rose-900" : "bg-slate-200 text-slate-800"}`}>{row.active ? (row.kind === "permanent" ? "Permanent" : `Until ${time(row.until)}`) : "Ended"}</span></p>
        <p className={`break-words ${soft}`}>{row.user?.email}</p><p className={soft}>Stopped by {row.by?.name || "staff"} on {time(row.createdAt)}: {row.reason}</p>
        {row.liftedAt && <p className={soft}>Restored by {row.liftedBy?.name || "staff"} on {time(row.liftedAt)}: {row.liftReason}</p>}</div>
        {canBlock && row.active && <Button id={row._id} name="unblock">Allow bidding again</Button>}</div>
      {open?.id === row._id && <Ask label="Reason" action="Allow bidding again" close={close} send={(body) => unblock({ id: row._id, ...body }).unwrap()} />}</li>}</List>
  </div>;
}
