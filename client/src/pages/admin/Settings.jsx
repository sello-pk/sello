import React from "react";
import { Link, useSearchParams } from "react-router-dom";
import BusinessMembershipAdmin from "./BusinessMembershipAdmin";
import { AuctionMembershipAdmin } from "../features/auctions/AuctionMembership";
import FeaturedPackagesSection from "../../components/features/admin/FeaturedPackagesSection";
import { SubscriptionPlansSettings } from "./Payments";
import AdminLayout from "../../components/features/admin/AdminLayout";
import GeneralSettingsTab from "../../components/features/admin/settings/GeneralSettingsTab";
import UserRolesTab from "../../components/features/admin/settings/UserRolesTab";
import { useGetMeQuery } from "../../redux/services/api";
import { hasRolePermission } from "../../utils/roleAccess";
import { auctionMembershipSettingsView } from "../../utils/auctionMembershipAdminAccess";

const Settings = () => {
  const [parameters, setParameters] = useSearchParams();
  const activeTab = parameters.get("tab") || "general";
  const view = parameters.get("view") || "business-plans";
  const owner = parameters.get("owner") || "";
  const { data: currentUser } = useGetMeQuery(undefined, { skip: !localStorage.getItem("token") });
  const auctionAccess = auctionMembershipSettingsView(currentUser);
  const setActiveTab = tab => setParameters({ tab });
  const canManagePayments = hasRolePermission(currentUser, "managePayments");

  return (
    <AdminLayout>
      <div className="max-w-7xl mx-auto">
        {/* Page Header */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
          <div>
            <h2 className="text-2xl font-bold text-gray-800 dark:text-white">
              Settings
            </h2>
            <p className="text-gray-700 dark:text-gray-300 mt-1">
              Configure your marketplace settings
            </p>
          </div>

          {/* Tab Switcher */}
          <div className="bg-gray-100 dark:bg-gray-800 p-1 rounded-lg flex w-full md:w-auto overflow-x-auto">
            <button type="button" onClick={() => setActiveTab("memberships")} aria-current={activeTab === "memberships" ? "page" : undefined}
              className={`whitespace-nowrap rounded-md px-4 py-2 text-sm font-medium ${activeTab === "memberships" ? "bg-[#050B20] text-white" : "text-gray-600 dark:text-gray-300"}`}>Plans & Memberships</button>
            <button
              onClick={() => setActiveTab("general")}
              className={`whitespace-nowrap px-4 sm:px-6 py-2 rounded-md font-medium text-sm transition-all ${
                activeTab === "general"
                  ? "bg-white dark:bg-gray-700 text-gray-800 dark:text-white shadow-sm"
                  : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300"
              }`}
            >
              General Settings
            </button>
            <button
              onClick={() => setActiveTab("roles")}
              className={`whitespace-nowrap px-4 sm:px-6 py-2 rounded-md font-medium text-sm transition-all ${
                activeTab === "roles"
                  ? "bg-primary-500 dark:bg-primary-500 text-white shadow-sm"
                  : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300"
              }`}
            >
              User Role
            </button>
          </div>
        </div>

        {/* Content Area */}
        <div className="animate-fade-in">
          {activeTab === "memberships" ? <div className="space-y-5">
            <p className="text-sm text-slate-600 dark:text-slate-300">Manage products and membership terms here. Use the steps below to handle a business from application through payment and access.</p>
            <details className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm dark:border-slate-700 dark:bg-slate-900">
              <summary className="cursor-pointer font-semibold">Where to manage each part</summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <p><strong>1. Review dealer or garage</strong><br /><Link className="underline" to="/admin/dealers?tab=verification">Dealer Management → Verification & access</Link></p>
              <p><strong>2. Set membership plan or term</strong><br /><button type="button" className="underline" onClick={() => setParameters({ tab: "memberships", view: "business-plans" })}>Business plans and memberships</button></p>
              <p><strong>3. Check payment or refund</strong><br /><Link className="underline" to="/admin/payments">Payments → All transactions</Link></p>
              <p><strong>4. Set up inspection provider</strong><br /><Link className="underline" to="/admin/inspection-marketplace">Vehicle Inspections</Link></p>
              </div>
            </details>
            <nav aria-label="Plan categories" className="flex flex-wrap gap-2">
              {[["business-plans", "Business plans"], ["members", "Business memberships"], ...(auctionAccess.showTab ? [["auction", "Old auction access"]] : []), ["featured", "Featured packages"], ...(canManagePayments ? [["listing", "Old listing packages"]] : [])].map(([key, label]) =>
                <button key={key} type="button" aria-current={view === key ? "page" : undefined} className={`min-h-11 rounded-lg border px-4 py-2 text-sm ${view === key ? "bg-[#050B20] text-white" : "bg-white dark:bg-slate-900"}`}
                  onClick={() => setParameters({ tab: "memberships", view: key })}>{label}</button>)}
            </nav>
            {view === "business-plans" && <BusinessMembershipAdmin embedded area="plans" />}
            {view === "members" && <BusinessMembershipAdmin key={owner} embedded area="memberships" owner={owner} />}
            {view === "auction" && (auctionAccess.showTab
              ? <AuctionMembershipAdmin embedded />
              : <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">Auction Membership administration is read-only for this role. Ask an Admin with managePayments permission to manage plans or member access.</p>)}
            {view === "listing" && (canManagePayments ? <SubscriptionPlansSettings />
              : <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">Your role needs payment permission (managePayments) to open old listing packages.</p>)}
            {view === "featured" && <FeaturedPackagesSection />}
          </div> : activeTab === "roles" ? <UserRolesTab /> : <GeneralSettingsTab />}
        </div>
      </div>
    </AdminLayout>
  );
};

export default Settings;
