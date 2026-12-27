import React from "react";
import { Link, useSearchParams } from "react-router-dom";
import BusinessMembershipAdmin from "./BusinessMembershipAdmin";
import { AuctionMembershipAdmin } from "../features/auctions/AuctionMembership";
import FeaturedPackagesSection from "../../components/features/admin/FeaturedPackagesSection";
import { SubscriptionPlansSettings } from "./Payments";
import { AdminTabs, PageHeader } from "../../components/features/admin/AdminUI";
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
        <PageHeader title="Settings & Staff" description="General rules, staff access, and the plans SELLO sells." />
        <AdminTabs label="Settings sections" value={["memberships", "roles"].includes(activeTab) ? activeTab : "general"} onChange={setActiveTab}
          tabs={[{ id: "general", label: "General settings" }, { id: "roles", label: "Staff and roles" }, { id: "memberships", label: "Plans and memberships" }]} />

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
                <button key={key} type="button" aria-current={view === key ? "page" : undefined} className={`min-h-11 rounded-lg border px-4 py-2 text-sm ${view === key ? "bg-[#0B1736] text-white" : "bg-white dark:bg-slate-900"}`}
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
