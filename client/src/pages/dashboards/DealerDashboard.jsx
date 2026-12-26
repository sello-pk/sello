import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
  FiActivity, FiBarChart2, FiBriefcase, FiHome, FiList, FiLogOut, FiMenu, FiMessageSquare, FiPlus, FiSettings, FiTool, FiX,
} from "react-icons/fi";
import {
  useGetMeQuery, useGetMyCarsQuery, useGetSubscriptionPlansQuery, useLogoutMutation, useUpdateDealerProfileMutation, useUpdateProfileMutation,
} from "../../redux/services/api";
import { businessMembershipApi } from "../../redux/services/businessMembershipApi";
import { clearAuthSession } from "../../utils/tokenManager.js";
import { businessButton, businessInput, featureStatus } from "../../utils/businessMembershipFormat";
import { mapUserToDealerForm } from "../../components/features/profile/dealerFormUtils";
import { inspectionDanger, inspectionSecondary } from "../../components/features/CarInspection/inspectionStyles";
import AccordionSummary from "../../components/common/AccordionSummary";
import AccountDeletionRequest from "../../components/features/profile/AccountDeletionRequest";
import BusinessMembershipPanel, { BusinessProfileForm, GarageMediaForm } from "../../components/features/profile/BusinessMembershipPanel";
import DealerProfileEditSection from "../../components/sections/profile/DealerProfileEditSection";
import InspectionProviderBookings from "../../components/features/CarInspection/InspectionProviderBookings";
import SubscriptionManagement from "../../components/subscriptions/SubscriptionManagement";
import SellerChats from "../seller/SellerChats";
import DealerAnalytics from "./dealer/DealerAnalytics";
import DealerAuctions from "./dealer/DealerAuctions";
import DealerListings, { ListingCard } from "./dealer/DealerListings";

const tabs = [
  ["overview", "Overview", FiHome, "Your business at a glance"],
  ["listings", "My Listings", FiList, "Search, edit, sell or delete your ads"],
  ["auctions", "Auctions", FiActivity, "Submissions, results, live events, won cars, tokens and SELLO fees"],
  ["inspections", "Vehicle Inspections", FiTool, "Manage inspection bookings, reports and earnings"],
  ["messages", "Messages", FiMessageSquare, "Conversations with buyers"],
  ["analytics", "Analytics", FiBarChart2, "Numbers from all of your SELLO records"],
  ["membership", "Business Membership", FiBriefcase, "Documents, membership, payments and listing package"],
  ["settings", "Profile & Settings", FiSettings, "Business profile, public page and account"],
];
// Links sent before this menu existed keep working.
const oldTabs = { dashboard: "overview", payments: "membership", "post-ad": "listings" };
const card = "min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6";
const number = (value) => Number(value || 0).toLocaleString("en-PK");

/** The only status card on the dashboard: four facts and one next step. */
function AccountStatus({ data, open }) {
  const { business } = data;
  const documents = business?.verification === "approved" ? "Approved" : !business ? "Not started" : business.inspectionApplication?.requestedDocuments ? "More documents needed"
    : business.verification !== "pending" ? business.verification : business.inspectionApplication ? "Under review" : "Not sent";
  const paid = data.orders.some((order) => order.status === "paid" && !order.fulfillment?.status);
  const membership = !business ? "None" : business.membership !== "enabled" ? business.membership
    : business.noExpiry ? "Free, no expiry" : business.expiresAt && new Date(business.expiresAt) > new Date()
      ? `${business.free ? "Free" : "Active"} until ${new Date(business.expiresAt).toLocaleDateString("en-PK", { timeZone: "Asia/Karachi" })}`
      : paid ? "Payment received" : business.expiresAt ? "Expired" : "None";
  const stopped = business && (business.membership !== "enabled" || ["suspended", "revoked"].includes(business.verification));
  const next = stopped ? null : !business ? "Start membership" : business.inspectionApplication?.requestedDocuments || business.verification === "rejected" || (business.verification === "pending" && !business.inspectionApplication)
    ? "Send documents" : business.verification === "approved" && !paid && business.canRenew ? (business.badge || business.expiresAt ? "Renew membership" : "Get membership") : null;
  return <section aria-label="Account status" className={card}>
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Account status</h2>
      {stopped ? <Link className={businessButton} to="/contact">Contact support</Link> : next && <button type="button" className={businessButton} onClick={() => open("membership")}>{next}</button>}</div>
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm lg:grid-cols-4">
      {[["Documents", documents], ["Membership", membership], ["Auctions", featureStatus("auctions", data).open ? "Available" : "Locked"], ["Vehicle inspections", featureStatus("inspections", data).open ? "Available" : "Locked"]].map(([label, value]) =>
        <div key={label}><dt className="text-slate-600">{label}</dt><dd className="mt-0.5 font-semibold first-letter:uppercase">{value}</dd></div>)}
    </dl>
  </section>;
}

function Overview({ data, summary, summaryFailed, retry, open }) {
  const recent = useGetMyCarsQuery({ page: 1, limit: 6 }, { refetchOnMountOrArgChange: true });
  const figures = summary && [
    ["Active listings", number(summary.listings.active), "listings"], ["Pending approval", number(summary.listings.pending), "listings"], ["Sold", number(summary.listings.sold), "listings"],
    ["Total views", number(summary.views), "analytics"], ["Buyer inquiries", number(summary.inquiries), "messages"], ["In auction now", number(summary.auctions.active), "auctions"],
  ];
  const cars = recent.data?.cars || [];
  return <div className="space-y-5">
    {data && <AccountStatus data={data} open={open} />}
    {summaryFailed && !summary && <p role="alert" className={card}>Could not load your numbers. <button type="button" className="font-semibold underline" onClick={retry}>Try again</button></p>}
    {figures && <ul aria-label="Your numbers" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">{figures.map(([label, value, tab]) => <li key={label}>
      <button type="button" onClick={() => open(tab)} className="h-full w-full rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm hover:border-primary-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500">
        <span className="block text-sm text-slate-600">{label}</span><span className="mt-1 block text-2xl font-semibold tabular-nums text-slate-950">{value}</span></button></li>)}</ul>}
    {summary && summary.profile.percent < 100 && <section aria-label="Profile completion" className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Profile {summary.profile.percent}% complete</h2><button type="button" className={inspectionSecondary} onClick={() => open("settings")}>Complete profile</button></div>
      <div aria-hidden className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-primary-500" style={{ width: `${summary.profile.percent}%` }} /></div>
      <p className="text-sm text-slate-600">Missing: {summary.profile.missing.join(", ")}</p>
    </section>}
    <section className={card}>
      <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">Recent Listings</h2>{cars.length > 0 && <button type="button" className={inspectionSecondary} onClick={() => open("listings")}>View All</button>}</div>
      {recent.isError ? <p role="alert" className="text-sm">Could not load your listings. <button type="button" className="font-semibold underline" onClick={recent.refetch}>Try again</button></p>
        : recent.isLoading ? <p role="status" className="text-sm text-slate-600">Loading…</p>
          : cars.length === 0 ? <p className="rounded-xl bg-slate-50 px-4 py-8 text-center text-sm text-slate-600">You have no listings yet. Use Post New Ad to add your first vehicle.</p>
            : <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{cars.map((car) => <ListingCard key={car._id} car={car} />)}</div>}
    </section>
  </div>;
}

/** Read-only for most accounts. The older package keeps its own dates and payments. */
function ListingPackage({ user }) {
  const { data: plans } = useGetSubscriptionPlansQuery();
  const current = user.subscription;
  const holds = Boolean(current?.plan && current.plan !== "free");
  const visible = plans?.showSubscriptionTab !== false && (plans?.salesEnabled === true || holds);
  return <details className="group/accordion rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
    <AccordionSummary>Listing package and history</AccordionSummary>
    <div className="mt-4 text-sm">{visible ? <SubscriptionManagement /> : <p className="text-slate-600">{holds ? `Package: ${current.plan}${current.endDate ? ` · ${new Date(current.endDate) > new Date() ? "ends" : "ended"} ${new Date(current.endDate).toLocaleDateString("en-PK", { timeZone: "Asia/Karachi" })}` : ""}` : "You have no separate listing package."}</p>}</div>
  </details>;
}

function AccountForm({ user }) {
  const [save, { isLoading }] = useUpdateProfileMutation();
  return <form className="grid gap-4 text-sm font-medium sm:grid-cols-2" onSubmit={async (event) => {
    event.preventDefault();
    const body = new FormData(event.currentTarget);
    if (!body.get("avatar")?.size) body.delete("avatar");
    try { await save(body).unwrap(); toast.success("Account saved."); }
    catch (failure) { toast.error(failure?.data?.message || "Could not save your account."); }
  }}>
    <label>Your name<input name="name" required maxLength={100} defaultValue={user.name || ""} className={businessInput} autoComplete="name" /></label>
    <label>Phone number<input name="phone" type="tel" maxLength={20} defaultValue={user.phone || ""} className={businessInput} autoComplete="tel" /></label>
    <label>Email<input value={user.email || ""} readOnly disabled className={businessInput} /></label>
    <label>Profile photo<input name="avatar" type="file" accept="image/png,image/jpeg,image/webp" className={businessInput} /></label>
    <div className="sm:col-span-2"><button className={businessButton} disabled={isLoading}>{isLoading ? "Saving…" : "Save account"}</button></div>
  </form>;
}

const noFiles = { avatar: null, businessLicense: null, showroomImages: [] };
function ShowroomProfile({ user, refetch }) {
  const [form, setForm] = useState(() => mapUserToDealerForm(user));
  const [files, setFiles] = useState(noFiles);
  const [editing, setEditing] = useState(false);
  const [update, { isLoading }] = useUpdateDealerProfileMutation();
  return <DealerProfileEditSection user={user} dealerFormData={form} setDealerFormData={setForm} dealerFiles={files} setDealerFiles={setFiles}
    isEditingDealer={editing} setIsEditingDealer={setEditing} updateDealerProfile={update} isUpdatingDealer={isLoading} refetch={refetch} />;
}

function Settings({ user, refetchUser, business, logout, open }) {
  return <div className="space-y-5">
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Public business profile</h2>
        {business?.badge && <Link className={inspectionSecondary} to={`/businesses/${business.id}`}>View public page</Link>}</div>
      {business ? <BusinessProfileForm key={business.id} profile={business.profile} />
        : <p className="text-sm text-slate-600">Start your Business Membership to create a public business page. <button type="button" className="font-semibold underline" onClick={() => open("membership")}>Open Business Membership</button></p>}
      {business && !business.badge && <p className="text-sm text-slate-600">Buyers can see this page while your membership is active.</p>}
      {business?.kind === "garage" && business.badge && <GarageMediaForm media={business.garageMedia} />}
    </section>
    {user.role === "dealer" && <ShowroomProfile key={user._id} user={user} refetch={refetchUser} />}
    <section className={card}><h2 className="text-lg font-semibold">Account</h2><AccountForm key={`${user.name}|${user.phone}|${user.avatar}`} user={user} /></section>
    <AccountDeletionRequest user={user} />
    <button type="button" className={inspectionDanger} onClick={logout}><FiLogOut aria-hidden />Log out</button>
  </div>;
}

export default function DealerDashboard({ garage = false }) {
  const navigate = useNavigate();
  const [parameters, setParameters] = useSearchParams();
  const requested = oldTabs[parameters.get("tab")] || parameters.get("tab");
  const [tab, title, , description] = tabs.find(([key]) => key === requested) || tabs[0];
  const [menuOpen, setMenuOpen] = useState(false);
  const { data: user, isLoading: userLoading, refetch: refetchUser } = useGetMeQuery(undefined, { skipPollingIfUnfocused: true, pollingInterval: 60_000 });
  const membership = businessMembershipApi.useMyBusinessMembershipQuery(undefined, { refetchOnMountOrArgChange: true, skipPollingIfUnfocused: true, pollingInterval: 30_000 });
  const { data: summary, isError: summaryFailed, refetch: refetchSummary } = businessMembershipApi.useDealerDashboardQuery(undefined, { refetchOnMountOrArgChange: true, skipPollingIfUnfocused: true, pollingInterval: 60_000 });
  const [logoutRequest] = useLogoutMutation();
  const open = useCallback((key) => {
    setParameters(key === "overview" ? {} : { tab: key });
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
  }, [setParameters]);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const close = (event) => { if (event.key === "Escape") setMenuOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menuOpen]);

  if (userLoading || !user || (garage && membership.isLoading)) return <p role="status" className="p-6 text-sm text-slate-600">Loading your dashboard…</p>;
  if (user.role === "admin") return <Navigate to="/admin/dashboard" replace />;
  const data = membership.data;
  const business = data?.business;
  const query = parameters.toString();
  if (garage && (business ? business.kind === "dealer" : user.role === "dealer")) return <Navigate to={`/dealer/dashboard${query ? `?${query}` : ""}`} replace />;
  // A garage applies first; the full dashboard opens with the application.
  if (garage && data && !business) return <Navigate to="/business-membership" replace />;
  const kind = business?.kind || "dealer";
  const logout = async () => {
    try { await logoutRequest().unwrap(); } catch { /* The local session is cleared either way. */ }
    clearAuthSession();
    navigate("/login");
  };
  const eligibility = data?.eligibility;
  const badges = { messages: summary?.unreadMessages, auctions: summary?.auctions.active };
  const locked = ["auctions", "inspections"].includes(tab) && data ? featureStatus(tab, data) : { open: true };

  return <div className="min-h-screen bg-slate-50 text-slate-900">
    <div className="mx-auto flex w-full max-w-8xl flex-col gap-4 px-3 py-4 sm:px-6 lg:flex-row lg:items-start lg:gap-5 lg:px-8">
      {menuOpen && <button type="button" className="fixed inset-0 z-[52] bg-black/40 lg:hidden" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}
      <aside className={`fixed inset-y-0 left-0 z-[53] flex h-[100dvh] w-[min(17rem,calc(100vw-1rem))] shrink-0 flex-col border border-slate-200 bg-white transition-transform motion-reduce:transition-none lg:sticky lg:top-4 lg:z-0 lg:h-auto lg:max-h-[calc(100vh-2rem)] lg:rounded-2xl lg:shadow-sm ${menuOpen ? "translate-x-0" : "invisible -translate-x-full lg:visible lg:translate-x-0"}`}>
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 p-4">
          <div className="min-w-0"><p className="truncate text-sm font-semibold">{business?.name || user.dealerInfo?.businessName || user.name || "My business"}</p>
            <p className="text-xs text-slate-600">{kind === "garage" ? (business.providerType === "professional" ? "Inspection provider account" : "Garage account") : "Dealer account"}</p></div>
          <button type="button" className="grid size-11 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden" aria-label="Close menu" onClick={() => setMenuOpen(false)}><FiX size={22} /></button>
        </div>
        <nav aria-label="Dashboard" className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-3">
          {tabs.map(([key, label, Icon]) => <button key={key} type="button" aria-current={tab === key ? "page" : undefined} onClick={() => open(key)}
            className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary-500 ${tab === key ? "bg-primary-500 text-slate-950" : "text-slate-700 hover:bg-slate-100"}`}>
            <Icon aria-hidden size={19} className="shrink-0" /><span className="flex-1">{label}</span>
            {badges[key] > 0 && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold text-white ${key === "messages" ? "bg-rose-600" : "bg-[#050B20]"}`}>{badges[key]}<span className="sr-only">{key === "messages" ? " unread" : " in auction"}</span></span>}
          </button>)}
        </nav>
      </aside>
      <div className="w-full min-w-0 flex-1 space-y-4 sm:space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:px-6 sm:py-5">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" className="grid size-11 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden" aria-label="Open menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}><FiMenu size={22} /></button>
            <div className="min-w-0"><h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1><p className="hidden text-sm text-slate-600 sm:block">{description}</p></div>
          </div>
          <Link to="/create-post" className={businessButton}><FiPlus aria-hidden />Post New Ad</Link>
        </header>
        <main className="min-w-0">
          {JSON.stringify(user || {}).includes("/api/documents/unavailable") && <p role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Your private documents cannot be opened right now because document storage is not available. They are safe, and the rest of your dashboard works as usual. Please try again later.</p>}
          {membership.isError && !data && ["overview", "auctions", "inspections", "settings"].includes(tab) && <p role="alert" className={card + " mb-4"}>Could not load your membership. <button type="button" className="font-semibold underline" onClick={membership.refetch}>Try again</button></p>}
          {!locked.open && <section role="status" className={card + " mb-5"}><p><strong>{title} locked.</strong> {locked.reason}</p>
            {/Contact support/.test(locked.reason) ? <Link className={inspectionSecondary} to="/contact">Contact support</Link> : <button type="button" className={inspectionSecondary} onClick={() => open("membership")}>Open Business Membership</button>}</section>}
          {tab === "overview" && <Overview data={data} summary={summary} summaryFailed={summaryFailed} retry={refetchSummary} open={open} />}
          {tab === "listings" && <DealerListings />}
          {tab === "auctions" && <DealerAuctions user={user} eligibility={eligibility} />}
          {tab === "inspections" && (eligibility?.inspections || summary?.inspections?.bookings > 0) && <InspectionProviderBookings dealerSetup={Boolean(eligibility?.inspections)} />}
          {tab === "messages" && <SellerChats embedded onRead={refetchSummary} />}
          {tab === "analytics" && <DealerAnalytics summary={summary} isError={summaryFailed && !summary} refetch={refetchSummary} business={business} />}
          {tab === "membership" && <div className="space-y-5"><BusinessMembershipPanel kind={kind} /><ListingPackage user={user} /></div>}
          {tab === "settings" && <Settings user={user} refetchUser={refetchUser} business={business} logout={logout} open={open} />}
        </main>
      </div>
    </div>
  </div>;
}
