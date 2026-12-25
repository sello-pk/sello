import { Fragment, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../../redux/services/api";
import AdminLayout from "../../../components/features/admin/AdminLayout";
import InspectionDealerPicker from "../../admin/InspectionDealerPicker";
import { getAuctionMembershipState } from "../../../utils/auctionMembershipState.js";

const membershipApi = api.enhanceEndpoints({ addTagTypes: ["AuctionMembership"] }).injectEndpoints({
  endpoints: (builder) => ({
    auctionMembership: builder.query({ query: () => "/auction-membership" }),
    auctionMembershipAdmin: builder.query({
      query: () => "/admin/auction-membership", providesTags: ["AuctionMembership"],
    }),
    auctionMembershipCheckout: builder.mutation({
      query: ({ planId, key }) => ({ url: "/auction-membership/checkout", method: "POST", headers: { "Idempotency-Key": key }, body: { planId } }),
    }),
    saveAuctionPlan: builder.mutation({
      query: (body) => ({ url: "/admin/auction-membership/plans", method: "POST", body }),
      invalidatesTags: ["AuctionMembership"],
    }),
    updateAuctionMember: builder.mutation({
      query: ({ owner, status }) => ({ url: `/admin/auction-membership/members/${owner}`, method: "PUT", body: { status } }),
      invalidatesTags: ["AuctionMembership"],
    }),
  }),
});
const button = "rounded-lg border px-3 py-2";
const money = (paisas) => `PKR ${(paisas / 100).toLocaleString("en-PK")}`;

export default function AuctionMembership() {
  const { data, isLoading, isError, refetch } = membershipApi.useAuctionMembershipQuery(undefined, { refetchOnMountOrArgChange: true });
  const [checkout, { isLoading: paying }] = membershipApi.useAuctionMembershipCheckoutMutation();
  const [error, setError] = useState("");
  const { member, plans = [], eligible, automaticAccess, checkoutAvailable } = data?.data ?? {};
  const membershipState = getAuctionMembershipState({ eligible, member });
  const active = membershipState.state === "active";
  return <main className="mx-auto max-w-3xl space-y-4 p-5">
    <h1 className="text-2xl font-semibold">Auction Membership</h1>
    <p>Auction Membership and refundable auction deposits are paid separately.</p>
    {isLoading && <p>Loading membership…</p>}
    {isError && <button className={button} onClick={refetch}>Retry loading membership</button>}
    {automaticAccess && <p role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-green-900">Your active Business Membership includes auction access. You do not need a separate Auction Membership.</p>}
    {data && !automaticAccess && (!eligible || member?.status !== "approved") && <p>Auctions are included in Business Membership. <Link className="font-semibold underline" to="/business-membership">Open Business Membership</Link> to submit your documents and choose a plan.</p>}
    {active && <p>Active through {new Date(member.expiresAt).toLocaleDateString("en-PK")}.</p>}
    {membershipState.state === "upcoming" && <p role="status">Starts on {new Date(membershipState.startsAt).toLocaleDateString("en-PK")}.</p>}
    {!automaticAccess && eligible && member?.status === "approved" && (!plans.length || !checkoutAvailable) && <p>Membership checkout is currently unavailable.</p>}
    {!automaticAccess && eligible && member?.status === "approved" && plans.map((plan) => <article className="space-y-2 rounded-lg border p-4" key={plan._id}>
      <h2 className="font-semibold">{plan.name} · {plan.durationDays} days</h2>
      {plan.discountPaisas > 0 && <p>{money(plan.pricePaisas)} before a {money(plan.discountPaisas)} discount</p>}
      <p>{money(plan.pricePaisas - plan.discountPaisas)}</p>
      <button className={button} disabled={paying || !checkoutAvailable} onClick={async () => {
        setError("");
        try {
          const result = await checkout({ planId: plan._id, key: crypto.randomUUID() }).unwrap();
          window.location.assign(result.data.url);
        } catch (failure) {
          setError(failure?.data?.message || "Checkout is unavailable.");
        }
      }}>{active ? "Renew with Safepay" : "Continue to Safepay"}</button>
    </article>)}
    {error && <p role="alert">{error}</p>}
  </main>;
}

export function AuctionMembershipAdmin({ embedded = false }) {
  const Layout = embedded ? Fragment : AdminLayout;
  const { data, isLoading, isError, refetch } = membershipApi.useAuctionMembershipAdminQuery();
  const [save, { isLoading: saving }] = membershipApi.useSaveAuctionPlanMutation();
  const [update, { isLoading: updating }] = membershipApi.useUpdateAuctionMemberMutation();
  const [draft, setDraft] = useState(null);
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
    <p className="max-w-3xl text-sm text-slate-600">Use this section for auction plans and legacy auction approvals. A dealer with an approved, active Business Membership already receives auction eligibility; do not create a second paid membership for that dealer.</p>
    {isLoading && <p>Loading plans and approvals…</p>}
    {isError && <button className={button} onClick={refetch}>Retry loading plans</button>}
    <button className={button} onClick={() => setDraft({ active: true })}>New plan</button>
    {data?.data.plans.map((plan) => <div key={plan._id} className="flex items-center gap-3">
      <span>{plan.name} · {plan.durationDays} days · {money(plan.pricePaisas - plan.discountPaisas)} · {plan.active ? "Active" : "Inactive"}</span>
      <button className={button} onClick={() => setDraft(plan)}>Edit</button>
    </div>)}
    {draft && <form key={draft._id || "new"} className="flex flex-wrap items-end gap-3" onSubmit={async (event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      try {
        await save({ id: draft._id, name: data.get("name"), pricePaisas: Math.round(Number(data.get("price")) * 100),
          discountPaisas: Math.round(Number(data.get("discount")) * 100), durationDays: Number(data.get("days")), active: data.has("active") }).unwrap();
        setDraft(null);
        setMessage("Plan saved.");
      } catch (failure) {
        setMessage(failure?.data?.message || "Unable to save plan.");
      }
    }}>
      <label className="grid gap-1">Name<input className="border px-2" name="name" defaultValue={draft.name} required maxLength={100} /></label>
      <label className="grid gap-1">Price (PKR)<input className="border px-2" name="price" type="number" min="0.01" step="0.01" defaultValue={draft.pricePaisas ? draft.pricePaisas / 100 : ""} required /></label>
      <label className="grid gap-1">Discount (PKR)<input className="border px-2" name="discount" type="number" min="0" step="0.01" defaultValue={(draft.discountPaisas || 0) / 100} required /></label>
      <label className="grid gap-1">Duration (days)<input className="border px-2" name="days" type="number" min="1" max="730" defaultValue={draft.durationDays} required /></label>
      <label><input name="active" type="checkbox" defaultChecked={draft.active} /> Active</label>
      <button className={button} disabled={saving}>Save plan</button>
    </form>}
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
