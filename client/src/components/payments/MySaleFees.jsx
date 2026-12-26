import { useGetMySaleFeesQuery } from "../../redux/services/api";
import { feeChannels, feeStates } from "../../utils/saleFee";

const money = (value) => value == null ? "Waiting for the sale amount" : `PKR ${Number(value).toLocaleString("en-PK")}`;
const day = (value) => new Date(value).toLocaleDateString("en-PK", { dateStyle: "medium", timeZone: "Asia/Karachi" });

/** The signed-in seller's own fees. The same screen serves Dealers and Normal Users; the server decides which fees apply. */
export default function MySaleFees() {
  const { data, isLoading, isError, refetch } = useGetMySaleFeesQuery(undefined, { refetchOnMountOrArgChange: true });
  if (isError) return <p role="alert" className="text-sm">Could not load your fees. <button type="button" className="font-semibold underline" onClick={refetch}>Try again</button></p>;
  if (isLoading || !data) return <p role="status" className="text-sm text-slate-600">Loading…</p>;
  return <div className="space-y-4">
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
      {data.current.length ? <><p className="font-semibold text-slate-900">Fees for your account</p>
        <ul className="mt-2 space-y-1 text-slate-700">{data.current.map((rule) => <li key={rule.channel}>{feeChannels[rule.channel]}: <strong>{rule.fee}</strong></li>)}</ul>
        <p className="mt-2 text-slate-600">You always see the fee and agree to it before a sale is recorded.</p></>
        : <p className="text-slate-700">No seller fee applies to your account right now.</p>}
      <p className="mt-2 text-slate-600">Auction deposits and memberships are separate and are not listed here.</p>
    </div>
    {data.rows.length ? <ul className="divide-y divide-slate-100">{data.rows.map((row) => <li key={row._id} className="flex flex-wrap items-start justify-between gap-3 py-4 first:pt-0">
      <div className="min-w-0"><p className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">{row.vehicle}
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${feeStates[row.status][1]}`}>{feeStates[row.status][0]}</span></p>
        <p className="text-sm text-slate-600">{feeChannels[row.channel]} · {day(row.createdAt)}{row.saleAmount ? ` · Sold for ${money(row.saleAmount)}` : ""}</p>
        <p className="break-all text-xs text-slate-500">Reference {row._id}{row.paymentReference ? ` · Paid with ${row.paymentReference}` : ""}</p></div>
      <p className="font-semibold tabular-nums text-slate-900">{money(row.amount)}</p></li>)}</ul>
      : <p className="rounded-xl bg-slate-50 px-4 py-8 text-center text-sm text-slate-600">You have no seller fees.</p>}
  </div>;
}
