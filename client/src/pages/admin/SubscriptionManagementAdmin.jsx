import AdminLayout from "../../components/features/admin/AdminLayout";
import { SubscriptionPlansSettings } from "./Payments";

export default function SubscriptionManagementAdmin() {
  return (
    <AdminLayout>
      <main className="mx-auto min-w-0 max-w-7xl space-y-5 p-4 sm:p-6">
        <header>
          <h1 className="text-2xl font-bold text-slate-950 dark:text-white sm:text-3xl">
            Subscription Management
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-600 dark:text-slate-300">
            Manage listing plans and individual listing subscriptions here. Business Membership is managed separately in Dealer Management.
          </p>
        </header>
        <SubscriptionPlansSettings />
      </main>
    </AdminLayout>
  );
}
