import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-hot-toast";
import { useDispatch } from "react-redux";
import { API_BASE_URL } from "../../../../redux/config";
import { getAccessToken } from "../../../../utils/tokenRefresh";
import { normalizePakistanPhone } from "../../../../utils/pakistanPhone.js";
import { publicSiteApi } from "../../../../redux/services/publicSiteApi.js";
import { useGetMeQuery } from "../../../../redux/services/api";
import { isSuperAdmin } from "../../../../utils/roleAccess";
import { LoadError, StatusBadge, adminButton, adminCard, adminField, pkr, useConfirm } from "../AdminUI";

const call = async (method, url, data) => (await axios({
  method, url: `${API_BASE_URL}${url}`, data, withCredentials: true, headers: { Authorization: `Bearer ${getAccessToken()}` },
})).data;
const message = (error, fallback) => toast.error(error.response?.data?.message || fallback);

/** Every setting here is read by the application. The text says exactly where. */
const switches = [
  { key: "allowRegistration", title: "New registrations", on: "New customers and dealers can register.", off: "Nobody can create a new account. Existing accounts still work." },
  { key: "paymentSystemEnabled", title: "Online payments", on: "Customers can start online payments.", off: "No new online payment can be started." },
  { key: "showSubscriptionTab", title: "Subscription tab", on: "Customers see the subscription tab in their profile.", off: "The subscription tab is hidden." },
  { key: "savedSearchEmails", startsOff: true, title: "Saved search emails", on: "Customers can save a search and ask for daily or weekly emails.", off: "Customers do not see saved searches and no email is sent. Turn this on only after the CEO has approved it." },
];

const GeneralSettingsTab = () => {
  const dispatch = useDispatch();
  const { data: me } = useGetMeQuery();
  const owner = isSuperAdmin(me);
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState({ contactEmail: "", officialContactPhone: "", moneyApprovalLimit: "" });
  const [loginCode, setLoginCode] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState("");
  const [ask, dialog] = useConfirm();

  const load = useCallback(async () => {
    try {
      const rows = (await call("get", "/settings")).data.flat || [];
      const values = Object.fromEntries(rows.map(({ key, value }) => [key, value]));
      setSaved(values);
      setDraft({ contactEmail: values.contactEmail || "", officialContactPhone: values.officialContactPhone || "", moneyApprovalLimit: values.moneyApprovalLimit ?? 100000 });
      setError(null);
      if (owner) setLoginCode((await call("get", "/auth/staff-login-code")).data);
    } catch (reason) { setError(reason); }
  }, [owner]);
  useEffect(() => { load(); }, [load]);

  const save = async (key, value) => {
    setBusy(key);
    try {
      await call("post", "/settings", { key, value });
      dispatch(publicSiteApi.util.invalidateTags(["PublicSiteSettings"]));
      toast.success("Saved. It works now.");
      await load();
    } catch (reason) { message(reason, "Could not save this setting"); } finally { setBusy(""); }
  };
  const saveText = (event, key) => {
    event.preventDefault();
    if (key === "officialContactPhone" && draft[key].trim() && !normalizePakistanPhone(draft[key])) return toast.error("Enter a valid Pakistan phone number, or leave it empty.");
    if (key === "moneyApprovalLimit" && draft[key] === "") return toast.error("Enter an amount in PKR.");
    save(key, key === "moneyApprovalLimit" ? Number(draft[key]) : draft[key].trim());
  };
  const isOn = (item) => item.startsOff ? saved[item.key] === true : saved[item.key] !== false;
  const toggle = async (item) => {
    const next = !isOn(item);
    if (await ask({ title: `${next ? "Turn on" : "Turn off"} "${item.title}"?`, message: next ? item.on : item.off, danger: !next, confirmText: next ? "Turn on" : "Turn off" })) save(item.key, next);
  };
  const checkCode = async () => {
    setBusy("code");
    try {
      const { data } = await call("post", "/auth/staff-login-code/test");
      const code = await ask({ title: "Check your email", message: "We sent a six-digit code to your own email. Enter it to prove that the emails arrive.", input: { label: "Code", type: "text", min: 6 }, confirmText: "Check the code" });
      if (!code) return;
      toast.success((await call("put", "/auth/staff-login-code", { enabled: true, challenge: data.challenge, code })).message);
      await load();
    } catch (reason) { message(reason, "Could not change this setting"); } finally { setBusy(""); }
  };

  if (error) return <LoadError error={error} what="the settings" onRetry={load} />;
  if (!saved) return <p role="status" className="py-10 text-center text-gray-600">Loading settings…</p>;
  const note = !owner && <p className="mb-3 text-sm text-gray-600 dark:text-gray-300">Only the Super Admin can change these.</p>;

  return (
    <div className="space-y-6">
      {dialog}
      <section className={adminCard}>
        <h2 className="text-lg font-bold text-[#0B1736] dark:text-white">Contact details on the website</h2>
        <div className="mt-4 grid gap-5 md:grid-cols-2">
          {[["contactEmail", "Contact email", "email", "Shown on the Contact page and in the footer."], ["officialContactPhone", "Official contact number", "tel", "Used for SELLO calls and WhatsApp across the site. Leave empty to hide these buttons."]].map(([key, label, type, hint]) =>
            <form key={key} onSubmit={(event) => saveText(event, key)}>
              <label className="block text-sm font-semibold">{label}<input type={type} required={key === "contactEmail"} className={`mt-1 ${adminField}`} value={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} /></label>
              <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{hint}</p>
              <button type="submit" disabled={busy === key} className={`mt-3 ${adminButton.primary}`}>Save</button>
            </form>)}
        </div>
      </section>

      <section className={adminCard}>
        <h2 className="text-lg font-bold text-[#0B1736] dark:text-white">What customers can do</h2>
        {note}
        <ul className="mt-2 divide-y divide-gray-200 dark:divide-gray-700">{switches.map((item) => {
          const on = isOn(item);
          return <li key={item.key} className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="min-w-0 flex-1"><p className="flex flex-wrap items-center gap-2 font-semibold">{item.title}<StatusBadge tone={on ? "good" : "bad"}>{on ? "On" : "Off"}</StatusBadge></p><p className="mt-1 text-sm text-gray-700 dark:text-gray-200">{on ? item.on : item.off}</p></div>
            {owner && <button type="button" disabled={busy === item.key} onClick={() => toggle(item)} className={adminButton.secondary}>{on ? "Turn off" : "Turn on"}</button>}
          </li>;
        })}</ul>
      </section>

      <section className={adminCard}>
        <h2 className="text-lg font-bold text-[#0B1736] dark:text-white">Staff safety</h2>
        {note}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-5 dark:border-gray-700">
          <div className="min-w-0 flex-1"><p className="flex flex-wrap items-center gap-2 font-semibold">Emailed sign-in code{owner && loginCode && <StatusBadge tone={loginCode.enabled ? "good" : "bad"}>{loginCode.enabled ? "On" : "Off"}</StatusBadge>}</p>
            <p className="mt-1 text-sm text-gray-700 dark:text-gray-200">Mandatory for every Admin and staff account. After the password, staff enter a code sent to their email.</p>
            {owner && loginCode && !loginCode.enabled && <p role="alert" className="mt-1 text-sm font-semibold text-red-800 dark:text-red-300">{loginCode.stoppedOnServer ? "Not active: it was stopped on the server with STAFF_LOGIN_CODE=off. Repair email and remove that setting." : "Not active: email is not set up on this server."}</p>}</div>
          {owner && <button type="button" disabled={busy === "code" || !loginCode} onClick={checkCode} className={adminButton.secondary}>Test the email</button>}
        </div>
        <form onSubmit={(event) => saveText(event, "moneyApprovalLimit")} className="mt-5 max-w-xl">
          <label className="block text-sm font-semibold">Two people must confirm money above (PKR)
            <input type="number" min="0" step="1" disabled={!owner} className={`mt-1 ${adminField}`} value={draft.moneyApprovalLimit} onChange={(event) => setDraft({ ...draft, moneyApprovalLimit: event.target.value })} /></label>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">Refunds, sale payments and payouts above {pkr(saved.moneyApprovalLimit ?? 100000)} need a second staff member. Exactly this amount needs one. Manual wallet changes, cash deposits and token payments always need two.</p>
          {owner && <button type="submit" disabled={busy === "moneyApprovalLimit"} className={`mt-3 ${adminButton.primary}`}>Save</button>}
        </form>
      </section>
      <p className="text-sm text-gray-700 dark:text-gray-200">Seller fees are under <a className="font-semibold underline" href="/admin/payments?tab=fees-user">Payments</a>. Auction deposits, penalties and buyer fees are under Fees &amp; Charges.</p>
    </div>
  );
};

export default GeneralSettingsTab;
