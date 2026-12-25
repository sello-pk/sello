import { Link, useParams } from "react-router-dom";
import { FaCheckCircle } from "react-icons/fa";
import BusinessMembershipPanel from "../../components/features/profile/BusinessMembershipPanel";
import { useGetMeQuery } from "../../redux/services/api";
import { businessMembershipApi } from "../../redux/services/businessMembershipApi";
import InspectionProviderBookings from "../../components/features/CarInspection/InspectionProviderBookings";

export function PublicBusinessMembership() {
  const { id } = useParams();
  const { data, isLoading, isError } = businessMembershipApi.usePublicBusinessMembershipQuery(id, { refetchOnMountOrArgChange: true, pollingInterval: 30000 });
  return <main className="mx-auto max-w-4xl space-y-4 px-4 py-8">
    {isLoading && <p role="status">Loading business profile…</p>}
    {isError && <p role="alert">Business profile unavailable.</p>}
    {data && !isError && <>
      {data.avatar && <img src={data.avatar} alt="" className="h-16 w-16 rounded-full object-cover" />}
      <h1 className="text-3xl font-bold">{data.name}</h1>
      <p className="inline-flex items-center gap-1 font-semibold text-blue-700"><FaCheckCircle /> Verified Business</p>
      <p className="capitalize">{data.kind} {data.city && `· ${data.city}`}</p>
      <p>{data.description}</p><p>{data.address}</p><p>{data.contact}</p>
      {Array.isArray(data.services) && data.services.map((service) => <p key={service}>{service}</p>)}
      <div className="grid gap-3 sm:grid-cols-3">{data.photos.map((photo) => typeof photo === "string" && <img className="rounded-lg" key={photo} src={photo} alt="Business location" />)}</div>
    </>}
  </main>;
}

export default function BusinessMembership({ garage = false }) {
  const { data: user, isLoading } = useGetMeQuery();
  const { data } = businessMembershipApi.useMyBusinessMembershipQuery();
  if (isLoading || !user) return <p className="p-5" role="status">Loading business account…</p>;
  const kind = garage ? "garage" : data?.business?.kind || (user.role === "dealer" ? "dealer" : "garage");
  if (garage && data?.business && data.business.kind !== "garage") return <Link to="/dealer/dashboard" className="block p-5 underline">Open your Dealer dashboard</Link>;
  const bookable = garage && data?.business?.kind === "garage" && data?.eligibility?.inspections;
  return (
    <main className="mx-auto max-w-5xl space-y-5 px-4 py-8">
      <h1 className="text-3xl font-bold">{garage ? "Garage Dashboard" : "Business Membership"}</h1>
      {garage && <nav aria-label="Garage tools" className="flex gap-4"><Link to="/my-listings" className="underline">Inventory</Link><Link to="/my-chats" className="underline">Customer inquiries</Link></nav>}
      {bookable && <InspectionProviderBookings dealerSetup />}
      <BusinessMembershipPanel kind={kind} />
      {!garage && kind === "garage" && <Link className="inline-block rounded-lg border px-4 py-3 font-semibold" to="/garage/dashboard">Open Garage Dashboard</Link>}
      {garage && data?.business?.kind === "garage" && !bookable && <p role="status">To take inspection bookings, finish the membership steps above.</p>}
    </main>
  );
}
