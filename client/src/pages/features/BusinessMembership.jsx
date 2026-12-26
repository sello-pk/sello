import { Navigate, useParams, useSearchParams } from "react-router-dom";
import { FaCheckCircle } from "react-icons/fa";
import BusinessMembershipPanel from "../../components/features/profile/BusinessMembershipPanel";
import { useGetMeQuery } from "../../redux/services/api";
import { businessMembershipApi } from "../../redux/services/businessMembershipApi";

export function PublicBusinessMembership() {
  const { id } = useParams();
  const { data, isLoading, isError } = businessMembershipApi.usePublicBusinessMembershipQuery(id, { refetchOnMountOrArgChange: true, skipPollingIfUnfocused: true, pollingInterval: 30000 });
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

/** Where a new garage or inspection provider applies. Everyone else already has a dashboard. */
export default function BusinessMembership() {
  const [parameters] = useSearchParams();
  const { data: user, isLoading } = useGetMeQuery();
  const membership = businessMembershipApi.useMyBusinessMembershipQuery();
  if (isLoading || !user || membership.isLoading) return <p className="p-5" role="status">Loading business account…</p>;
  const kind = membership.data?.business?.kind || (user.role === "dealer" ? "dealer" : "");
  if (kind) {
    const next = new URLSearchParams(parameters);
    next.set("tab", "membership");
    return <Navigate replace to={`/${kind}/dashboard?${next}`} />;
  }
  return <main className="mx-auto max-w-4xl space-y-5 px-4 py-8">
    <h1 className="text-3xl font-bold">Business Membership</h1>
    <BusinessMembershipPanel kind="garage" />
  </main>;
}
