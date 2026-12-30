import { commercialFilterKeys } from "../../../utils/commercialFields";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { buildListingsSearchUrl } from "../../../utils/urlBuilders";
import { publicSiteApi } from "../../../redux/services/publicSiteApi";
import { useDeleteSavedSearchMutation, useGetSavedSearchesQuery, useSaveSearchMutation, useUpdateSavedSearchMutation, useUseSearchEmailLinkMutation } from "../../../redux/services/api";

const field = "min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900";
const button = "min-h-11 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50";
const FILTERS = ["search", "vehicleType", "make", "model", "yearMin", "yearMax", "condition", "priceMin", "priceMax", "fuelType", "transmission", "bodyType", "regionalSpec", "mileageMin", "mileageMax", "city", "ownerType", "warranty", ...commercialFilterKeys];
const problem = (error, text) => toast.error(error?.data?.message || text);

/** The page of the link in an email. It works without signing in, and also while the feature is switched off. */
function EmailLink({ action, id, link }) {
  const [send, { isLoading, isSuccess }] = useUseSearchEmailLinkMutation();
  const stop = action === "stop";
  const confirm = async () => { try { await send({ id, action, key: link }).unwrap(); } catch (error) { problem(error, "This link does not work any more."); } };
  return <section className="mb-6 rounded-lg border border-gray-200 bg-white p-4" aria-live="polite">
    {isSuccess ? <p className="font-semibold text-[#0B1736]">{stop ? "Done. You get no more emails for this search." : "Confirmed. We email you when new adverts match your search."}</p>
      : <><p className="mb-3 text-sm text-gray-700">{stop ? "Do you want to stop the emails for this saved search?" : "Do you want emails about new adverts for this saved search?"}</p>
        <button type="button" className={`${button} bg-primary-500 text-[#0B1736]`} disabled={isLoading} onClick={confirm}>{stop ? "Stop the emails" : "Confirm"}</button></>}
  </section>;
}

function Saved({ filters }) {
  const { data: rows = [] } = useGetSavedSearchesQuery();
  const [save, { isLoading }] = useSaveSearchMutation();
  const [update] = useUpdateSavedSearchMutation();
  const [remove] = useDeleteSavedSearchMutation();
  const [form, setForm] = useState({ name: "", emailAlerts: false, alertFrequency: "daily" });
  const criteria = Object.fromEntries(FILTERS.filter((key) => filters[key]).map((key) => [key, filters[key]]));
  const submit = async (event) => {
    event.preventDefault();
    try { await save({ ...form, searchCriteria: criteria }).unwrap(); toast.success("Search saved"); setForm({ ...form, name: "" }); } catch (error) { problem(error, "The search was not saved"); }
  };
  const change = async (row, changes) => { try { await update({ id: row._id, ...changes }).unwrap(); toast.success("Saved"); } catch (error) { problem(error, "Nothing was changed"); } };
  return <section className="mb-6 rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-800">
    <h2 className="mb-3 font-semibold text-[#0B1736]">Save this search</h2>
    {Object.keys(criteria).length ? <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      <label className="min-w-0 flex-1 basis-48 font-medium">Name<input required maxLength={100} className={`mt-1 block w-full ${field}`} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
      <label className="flex min-h-11 items-center gap-2 font-medium"><input type="checkbox" className="size-5" checked={form.emailAlerts} onChange={(event) => setForm({ ...form, emailAlerts: event.target.checked })} />Email me new adverts</label>
      {form.emailAlerts && <label className="font-medium">How often<select className={`mt-1 block ${field}`} value={form.alertFrequency} onChange={(event) => setForm({ ...form, alertFrequency: event.target.value })}><option value="daily">Daily</option><option value="weekly">Weekly</option></select></label>}
      <button className={`${button} bg-primary-500 text-[#0B1736]`} disabled={isLoading}>Save</button>
    </form> : <p>Choose at least one filter first.</p>}
    {rows.length > 0 && <ul className="mt-4 divide-y divide-gray-200 border-t border-gray-200">{rows.map((row) => <li key={row._id} className="flex flex-wrap items-center gap-3 py-3">
      <Link className="min-w-0 flex-1 basis-40 font-semibold text-[#0B1736] underline [overflow-wrap:anywhere]" to={buildListingsSearchUrl(Object.fromEntries(Object.entries(row.searchCriteria || {}).filter(([key, value]) => FILTERS.includes(key) && value != null && String(value))))}>{row.name}</Link>
      <label>Emails for {row.name}<select className={`ml-2 ${field}`} value={row.emailAlerts ? (row.alertFrequency === "weekly" ? "weekly" : "daily") : "off"} onChange={({ target: { value } }) => change(row, value === "off" ? { emailAlerts: false } : { emailAlerts: true, alertFrequency: value })}><option value="off">Off</option><option value="daily">Daily</option><option value="weekly">Weekly</option></select></label>
      <button type="button" className={`${button} border border-gray-300`} aria-label={`Delete ${row.name}`} onClick={async () => { try { await remove(row._id).unwrap(); } catch (error) { problem(error, "Nothing was deleted"); } }}>Delete</button></li>)}</ul>}
  </section>;
}

/** Hidden from customers until the Owner turns the emails on. */
export default function SavedSearches({ filters }) {
  const [params] = useSearchParams();
  const { data: site } = publicSiteApi.usePublicSiteSettingsQuery();
  const action = params.get("searchEmail");
  if (["confirm", "stop"].includes(action)) return <EmailLink action={action} id={params.get("id")} link={params.get("key")} />;
  return site?.savedSearchEmails && localStorage.getItem("token") ? <Saved filters={filters} /> : null;
}
