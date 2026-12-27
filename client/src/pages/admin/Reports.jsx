import { useState } from "react";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { FiDownload } from "react-icons/fi";
import jsPDF from "jspdf";
import { autoTable } from "jspdf-autotable";
import AdminLayout from "../../components/features/admin/AdminLayout";
import { useGetAnalyticsQuery } from "../../redux/services/adminApi";
import { AdminTabs, EmptyState, LoadError, PageHeader, adminButton, adminCard, pkDateTime, pkr } from "../../components/features/admin/AdminUI";

const periods = [{ id: "30", label: "Last 30 days" }, { id: "90", label: "Last 90 days" }, { id: "365", label: "Last 12 months" }, { id: "all", label: "All time" }];
const count = (value) => Number(value || 0).toLocaleString("en-PK");
const monthName = (month) => new Date(`${month}-15T00:00:00Z`).toLocaleString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
const carName = (car) => car.title || [car.make, car.model, car.year].filter(Boolean).join(" ");

const Reports = () => {
  const [period, setPeriod] = useState("30");
  const { data, isLoading, isFetching, isError, error, refetch } = useGetAnalyticsQuery({ period });
  const label = periods.find(({ id }) => id === period).label;
  const money = data?.money;
  const held = money?.heldForCustomers;
  const facts = data ? [
    ["Users", data.users.total, `${count(data.users.new)} new`], ["Dealers", data.dealers.total, `${count(data.dealers.new)} new`],
    ["Live listings", data.listings.live, `${count(data.listings.waiting)} waiting for approval`], ["Vehicles sold", data.listings.sold, label.toLowerCase()],
    ["Featured listings now", data.listings.featured, "active"], ["Listing views", data.views.total, "all time"],
    ["Promo codes active now", data.promotions.active, `used ${count(data.promotions.used)} times in all`],
  ] : [];

  const exportPdf = () => {
    const doc = new jsPDF();
    doc.setFontSize(18); doc.text("SELLO report", 14, 18);
    doc.setFontSize(10); doc.text(`${label}. Made on ${pkDateTime(new Date())} (Pakistan time).`, 14, 25);
    const table = (head, body) => autoTable(doc, { startY: (doc.lastAutoTable?.finalY || 25) + 7, head: [head], body, headStyles: { fillColor: [11, 23, 54] }, styles: { fontSize: 9 } });
    if (money) {
      table(["SELLO income", "Payments", "Amount"], [...money.sources.map((row) => [row.label, count(row.count), pkr(row.total)]), ["Total", "", pkr(money.earned)]]);
      table(["Money that belongs to customers now", "Amount"], [["Wallet balances", pkr(held.walletBalances)], ["Held for bids", pkr(held.bids)], ["Security deposits", pkr(held.securityDeposits)], ["Vehicle payments held", pkr(held.vehiclePayments)]]);
    }
    table(["Marketplace", "Total", ""], facts.map(([name, value, note]) => [name, count(value), note]));
    if (data.mostViewed.length) table(["Most viewed", "Views", "Price"], data.mostViewed.map((car) => [carName(car), count(car.views), pkr(car.price)]));
    doc.save(`sello-report-${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  return (
    <AdminLayout>
      <PageHeader title="Reports & Analytics" description="Every number is counted from saved records. Pakistan time.">
        {data && <button type="button" onClick={exportPdf} className={adminButton.primary}><FiDownload aria-hidden="true" /> Download PDF</button>}
      </PageHeader>
      <AdminTabs label="Period" tabs={periods} value={period} onChange={setPeriod} />
      {isError && <LoadError error={error} what="the report" onRetry={refetch} />}
      {isLoading && <p role="status" className="py-10 text-center text-gray-600">Loading…</p>}
      {data && !isError && <div className={`space-y-6 ${isFetching ? "opacity-60" : ""}`}>
        {money && <div className="grid gap-6 lg:grid-cols-2">
          <section className={adminCard}>
            <h2 className="font-bold text-[#0B1736] dark:text-white">SELLO income</h2>
            <p className="mt-1 text-3xl font-bold text-[#0B1736] dark:text-white">{pkr(money.earned)}</p>
            <table className="mt-4 w-full text-sm"><thead className="sr-only"><tr><th scope="col">Source</th><th scope="col">Payments</th><th scope="col">Amount</th></tr></thead>
              <tbody className="divide-y divide-gray-200 dark:divide-gray-700">{money.sources.map((row) => <tr key={row.key}><th scope="row" className="py-2 pr-2 text-left font-normal">{row.label}</th><td className="py-2 pr-2 text-right text-gray-600 dark:text-gray-300">{count(row.count)}</td><td className="whitespace-nowrap py-2 text-right font-semibold">{pkr(row.total)}</td></tr>)}</tbody></table>
            <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">Months are counted whole. Refunded and disputed payments are left out.{money.partialRefundsToCheck > 0 && ` ${count(money.partialRefundsToCheck)} partly refunded payment(s) need a check in Payments.`}{money.oldCardSubscriptions.map((row) => ` Old card subscriptions: ${row.currency} ${count(row.total)}, not included.`)}</p>
          </section>
          <section className={adminCard}>
            <h2 className="font-bold text-[#0B1736] dark:text-white">Money that belongs to customers</h2>
            <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">SELLO holds this money now. It is never income.</p>
            <dl className="mt-3 divide-y divide-gray-200 text-sm dark:divide-gray-700">{[["Wallet balances", held.walletBalances], ["Held for bids", held.bids], ["Auction security deposits", held.securityDeposits], ["Vehicle payments held", held.vehiclePayments], ["Vehicle money already passed to sellers", money.vehicleMoneyPaidToSellers]].map(([name, value]) =>
              <div key={name} className="flex justify-between gap-3 py-2"><dt>{name}</dt><dd className="whitespace-nowrap font-semibold">{pkr(value)}</dd></div>)}</dl>
          </section>
          <section className={`${adminCard} lg:col-span-2`}><h2 className="mb-4 font-bold text-[#0B1736] dark:text-white">SELLO income by month (PKR)</h2>
            <ResponsiveContainer width="100%" height={240}><BarChart data={money.months.map((row) => ({ ...row, name: monthName(row.month) }))} margin={{ left: 10, right: 10 }}>
              <CartesianGrid stroke="#e5e7eb" vertical={false} /><XAxis dataKey="name" stroke="#6B7280" tickLine={false} style={{ fontSize: 12 }} /><YAxis stroke="#6B7280" tickLine={false} style={{ fontSize: 12 }} tickFormatter={count} /><Tooltip formatter={(value) => pkr(value)} />
              <Bar dataKey="total" name="Income" fill="#FFA602" radius={[4, 4, 0, 0]} maxBarSize={44} /></BarChart></ResponsiveContainer></section>
        </div>}
        <section><h2 className="mb-3 font-bold text-[#0B1736] dark:text-white">Marketplace</h2>
          <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{facts.map(([name, value, note]) => <div key={name} className={adminCard}><dt className="text-sm text-gray-700 dark:text-gray-200">{name}</dt><dd><strong className="block text-2xl text-[#0B1736] dark:text-white">{count(value)}</strong><span className="text-sm text-gray-600 dark:text-gray-300">{note}</span></dd></div>)}</dl></section>
        <section><h2 className="mb-3 font-bold text-[#0B1736] dark:text-white">Most viewed listings (all time)</h2>
          {!data.mostViewed.length ? <EmptyState>No listing has been viewed yet.</EmptyState> : <div className={`${adminCard} overflow-x-auto !p-0`}><table className="w-full text-sm">
            <thead className="bg-[#EEEDFE] text-left text-[#0B1736]"><tr>{["Vehicle", "Price", "Views", "Status"].map((text) => <th key={text} scope="col" className="px-4 py-3">{text}</th>)}</tr></thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">{data.mostViewed.map((car) => <tr key={car._id}><td className="px-4 py-3"><Link className="font-semibold underline" to={`/cars/${car.slug || car._id}`}>{carName(car)}</Link></td><td className="whitespace-nowrap px-4 py-3">{pkr(car.price)}</td><td className="px-4 py-3">{count(car.views)}</td><td className="px-4 py-3 capitalize">{car.status}</td></tr>)}</tbody></table></div>}</section>
      </div>}
    </AdminLayout>
  );
};

export default Reports;
