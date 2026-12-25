import { Fragment, useState } from "react";
import { api } from "../../../redux/services/api";
import AdminLayout from "../../../components/features/admin/AdminLayout";
import InspectionDealerPicker from "../../admin/InspectionDealerPicker";

const membershipApi = api.enhanceEndpoints({ addTagTypes: ["AuctionMembership"] }).injectEndpoints({
  endpoints: (builder) => ({
    auctionMembershipAdmin: builder.query({
      query: () => "/admin/auction-membership", providesTags: ["AuctionMembership"],
    }),
    updateAuctionMember: builder.mutation({
      query: ({ owner, status }) => ({ url: `/admin/auction-membership/members/${owner}`, method: "PUT", body: { status } }),
      invalidatesTags: ["AuctionMembership"],
    }),
  }),
});
const button = "rounded-lg border px-3 py-2";
const money = (paisas) => `PKR ${(paisas / 100).toLocaleString("en-PK")}`;

export function AuctionMembershipAdmin({ embedded = false }) {
  const Layout = embedded ? Fragment : AdminLayout;
  const { data, isLoading, isError, refetch } = membershipApi.useAuctionMembershipAdminQuery();
  const [update, { isLoading: updating }] = membershipApi.useUpdateAuctionMemberMutation();
  const [selectedOwner, setSelectedOwner] = useState("");
  const [message, setMessage] = useState("");
  const changeMember = async (owner, status) => {
    try {
      await update({ owner, status }).unwrap();
      setMessage("Membership approval updated.");
    } catch (failure) {
      setMessage(failure?.data?.message || "Unable to update approval.");
    }
  };
  return <Layout><main className="space-y-4 p-4">
    <h1 className="text-xl font-semibold">Auction Membership</h1>
    <p className="max-w-3xl text-sm text-slate-600">Closed to new sales. Auctions are now part of Business Membership. These earlier plans and memberships are kept for the record, and members keep their access until their term ends.</p>
    {isLoading && <p>Loading plans and approvals…</p>}
    {isError && <button className={button} onClick={refetch}>Retry loading plans</button>}
    {data?.data.plans.map((plan) => <p key={plan._id}>{plan.name} · {plan.durationDays} days · {money(plan.pricePaisas - plan.discountPaisas)} · Closed</p>)}
    <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
      event.preventDefault();
      if (selectedOwner) changeMember(selectedOwner, "approved");
    }}>
      <div className="w-full"><p className="mb-3 text-sm">Legacy auction membership approval. Verified dealers with active Business Membership already receive automatic auction eligibility.</p><InspectionDealerPicker kind="dealer" value={selectedOwner} onChange={setSelectedOwner} /></div>
      <button className={button} disabled={updating}>Approve membership</button>
    </form>
    {data?.data.members.map((member) => <div key={member._id} className="flex items-center gap-3">
      <span>{member.owner?.name || member.owner?.email || "Account unavailable"} · {member.status}{member.expiresAt && ` · Ends ${new Date(member.expiresAt).toLocaleDateString("en-PK")}`}</span>
      {member.owner && <button className={button} disabled={updating} onClick={() => changeMember(member.owner._id, member.status === "approved" ? "suspended" : "approved")}>
        {member.status === "approved" ? "Suspend" : "Approve"}
      </button>}
    </div>)}
    {message && <p role="status">{message}</p>}
  </main></Layout>;
}
