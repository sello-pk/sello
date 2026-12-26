import { useGetMyAuctionMoneyQuery } from "../../redux/services/api";

const money = (value) => `PKR ${Number(value || 0).toLocaleString("en-PK")}`;
const time = (value) => value ? new Date(value).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" }) : "";
const name = ({ auctionCar } = {}) => auctionCar?.car ? [auctionCar.car.year, auctionCar.car.make, auctionCar.car.model].filter(Boolean).join(" ") : "Vehicle no longer listed";
const deposits = {
  none: ["No deposit", "bg-slate-200 text-slate-800"], held: ["Held", "bg-amber-100 text-amber-900"], returned: ["Returned", "bg-emerald-100 text-emerald-800"],
  used: ["Closed: payment was not made in time", "bg-slate-200 text-slate-800"], review: ["Being reviewed by SELLO", "bg-sky-100 text-sky-900"],
};
const fees = { payable: ["To pay", "bg-sky-100 text-sky-900"], paid: ["Paid", "bg-emerald-100 text-emerald-800"], cancelled: ["Cancelled", "bg-slate-200 text-slate-800"], refunded: ["Returned", "bg-slate-200 text-slate-800"] };
const penalties = { applied: ["Applied", "bg-rose-100 text-rose-900"], review: ["Being reviewed by SELLO", "bg-sky-100 text-sky-900"], closed: ["Closed", "bg-slate-200 text-slate-800"], reversed: ["Reversed", "bg-emerald-100 text-emerald-800"] };

function Group({ title, rows, empty, render }) {
  if (!rows.length && !empty) return null;
  return <section><h3 className="font-semibold text-slate-900">{title}</h3>
    {rows.length ? <ul className="mt-1 divide-y divide-slate-100">{rows.map((row) => {
      const { badge, amount, lines, more } = render(row);
      return <li key={row._id} className="flex flex-wrap items-start justify-between gap-3 py-3">
        <div className="min-w-0 flex-1 basis-60"><p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">{name(row)}{badge && <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge[1]}`}>{badge[0]}</span>}</p>
          {lines.filter(Boolean).map((line) => <p key={line} className="text-sm text-slate-600">{line}</p>)}{more}</div>
        <p className="font-semibold tabular-nums text-slate-900">{amount}</p></li>;
    })}</ul> : <p className="mt-2 rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-600">{empty}</p>}
  </section>;
}

/** One person's own auction money. Buyers and Dealers share it; each group shows only when it has records. */
export default function MyAuctionMoney() {
  const { data, isLoading, isError, refetch } = useGetMyAuctionMoneyQuery(undefined, { refetchOnMountOrArgChange: true });
  if (isError) return <p role="alert" className="text-sm">Could not load your auction money. <button type="button" className="font-semibold underline" onClick={refetch}>Try again</button></p>;
  if (isLoading || !data) return <p role="status" className="text-sm text-slate-600">Loading…</p>;
  return <div className="space-y-6">
    <p className={`rounded-xl border p-4 text-sm ${data.block ? "border-rose-200 bg-rose-50 text-rose-900" : "border-slate-200 bg-slate-50 text-slate-700"}`}>{data.block ? data.block.message : "Your account can bid in SELLO Auctions. No block is active."}</p>
    <Group title="Security deposits" rows={data.participations} empty="You have not joined an auction with these terms yet." render={(row) => ({
      badge: deposits[row.depositStatus], amount: row.deposit ? money(row.deposit) : "No deposit",
      lines: [`Terms accepted ${time(row.acceptedAt)}`, row.depositSettledAt && row.depositStatus !== "held" && `Updated ${time(row.depositSettledAt)}`],
      more: <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-slate-500">{row.terms.map((line) => <li key={line}>{line}</li>)}</ul>,
    })} />
    <Group title="Buyer fees" rows={data.buyerFees} render={(row) => ({
      badge: fees[row.status], amount: money(row.amount),
      lines: [row.status === "payable" && row.dueAt && `Pay before ${time(row.dueAt)}, together with the winning payment`, row.paidAt && `Paid ${time(row.paidAt)}${row.reference ? `, reference ${row.reference}` : ""}`],
    })} />
    <Group title="Penalties for unpaid wins" rows={data.penalties} render={(row) => ({
      badge: penalties[row.status], amount: money(row.deducted),
      lines: [`Winning bid ${money(row.winningBid)}, deposit ${money(row.deposit)}`, row.remaining > 0 && (row.remainingReturned ? `${money(row.remaining)} returned to your wallet` : `${money(row.remaining)} is waiting for a decision`),
        row.outstanding > 0 && `${money(row.outstanding)} was not covered by the deposit. SELLO will contact you.`, time(row.createdAt)],
    })} />
    <Group title="Compensation for unpaid sales of your vehicles" rows={data.compensation} render={(row) => ({
      badge: row.status === "reversed" ? penalties.reversed : ["Added to your wallet", "bg-emerald-100 text-emerald-800"], amount: money(row.dealerShare), lines: [time(row.createdAt)],
    })} />
  </div>;
}
