import { Link } from "react-router-dom";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { FiBriefcase, FiCreditCard, FiFileText, FiInbox, FiList, FiShoppingBag, FiUsers } from "react-icons/fi";
import { useGetDashboardStatsQuery } from "../../redux/services/adminApi";
import AdminLayout from "../../components/features/admin/AdminLayout";
import { LoadError, PageHeader, adminCard, pkr } from "../../components/features/admin/AdminUI";

const icons = { users: FiUsers, dealers: FiBriefcase, listings: FiList, blogs: FiFileText, requests: FiInbox, sold: FiShoppingBag, revenue: FiCreditCard };
const links = { users: "/admin/users", dealers: "/admin/dealers", listings: "/admin/listings", blogs: "/admin/blogs", requests: "/admin/customer-requests", sold: "/admin/listings?status=sold", revenue: "/admin/analytics" };
const axis = { stroke: "#6B7280", tickLine: false, style: { fontSize: 12 } };

/** Small bars of the last seven months. The numbers come from the database. */
const MonthBars = ({ values }) => {
  const top = Math.max(...values, 1);
  return <div aria-hidden="true" className="mt-3 flex h-8 items-end gap-1">{values.map((value, i) =>
    <span key={i} className={`flex-1 rounded-sm ${i === values.length - 1 ? "bg-primary-500" : "bg-[#0B1736]/25 dark:bg-white/30"}`} style={{ height: `${Math.max(6, (value / top) * 100)}%` }} />)}</div>;
};

const Dashboard = () => {
  const { data, isLoading, isError, error, refetch } = useGetDashboardStatsQuery();
  const metrics = data?.metrics || [];
  return (
    <AdminLayout>
      <PageHeader title="Dashboard" description="Totals now, and what was added in the last seven months. Pakistan time." />
      {isError && <LoadError error={error} what="the dashboard" onRetry={refetch} />}
      {isLoading && <p role="status" className="py-10 text-center text-gray-600">Loading…</p>}
      {data && <>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{metrics.map((metric) => {
          const Icon = icons[metric.icon] || FiUsers;
          const show = (value) => metric.currency ? pkr(value) : Number(value || 0).toLocaleString("en-PK");
          return <li key={metric.icon}><Link to={links[metric.icon] || "/admin/dashboard"} className={`${adminCard} block h-full transition hover:border-primary-500`}>
            <span className="flex items-center justify-between gap-3 text-sm font-semibold text-gray-700 dark:text-gray-200">{metric.title}<span className="grid h-10 w-10 place-items-center rounded-lg bg-[#EEEDFE] text-[#0B1736]"><Icon aria-hidden="true" size={20} /></span></span>
            <strong className="mt-1 block text-2xl text-[#0B1736] dark:text-white">{show(metric.value)}</strong>
            <MonthBars values={metric.series} />
            <span className="mt-2 block text-sm text-gray-600 dark:text-gray-300">{show(metric.latest)} {metric.what} this month, {show(metric.previous)} last month</span>
          </Link></li>;
        })}</ul>
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <section className={adminCard}><h2 className="mb-4 font-bold text-[#0B1736] dark:text-white">Vehicles marked as sold</h2>
            <ResponsiveContainer width="100%" height={260}><AreaChart data={data.salesTrends} margin={{ left: -20, right: 10 }}>
              <CartesianGrid stroke="#e5e7eb" vertical={false} /><XAxis dataKey="month" {...axis} /><YAxis allowDecimals={false} {...axis} /><Tooltip />
              <Area type="monotone" dataKey="sales" name="Sold" stroke="#FFA602" strokeWidth={3} fill="#FFA602" fillOpacity={0.25} /></AreaChart></ResponsiveContainer></section>
          <section className={adminCard}><h2 className="mb-4 font-bold text-[#0B1736] dark:text-white">New accounts</h2>
            <ResponsiveContainer width="100%" height={260}><BarChart data={data.userGrowth} margin={{ left: -20, right: 10 }}>
              <CartesianGrid stroke="#e5e7eb" vertical={false} /><XAxis dataKey="month" {...axis} /><YAxis allowDecimals={false} {...axis} /><Tooltip /><Legend />
              <Bar dataKey="newUsers" name="Customers" fill="#0B1736" radius={[4, 4, 0, 0]} maxBarSize={32} /><Bar dataKey="newDealers" name="Dealers" fill="#FFA602" radius={[4, 4, 0, 0]} maxBarSize={32} /></BarChart></ResponsiveContainer></section>
        </div>
      </>}
    </AdminLayout>
  );
};

export default Dashboard;
