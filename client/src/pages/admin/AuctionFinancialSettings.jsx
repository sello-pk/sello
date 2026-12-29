import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { AdminTabs, PageHeader, useConfirm } from "../../components/features/admin/AdminUI";
import AdminLayout from "../../components/features/admin/AdminLayout";
import { useGetAuctionFinanceQuery, usePreviewAuctionFinanceMutation, useSaveAuctionFinanceMutation } from "../../redux/services/adminApi";
import { feeChannels } from "../../utils/saleFee";

const field = "mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100";
const button = "min-h-11 rounded-lg px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 disabled:opacity-50";
const main = `${button} bg-primary-500 text-slate-950`, plain = `${button} border border-slate-300 text-slate-800 dark:border-slate-600 dark:text-slate-100`;
const box = "rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 sm:p-6";
const soft = "text-sm text-slate-600 dark:text-slate-300";
const money = (value) => `PKR ${Number(value || 0).toLocaleString("en-PK")}`;
const time = (value) => new Date(value).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" });
const views = [["deposit", "Security deposit"], ["penalty", "Unpaid winner penalty"], ["buyerFee", "Buyer fee"], ["deductions", "Refund deductions"], ["sellerFees", "Seller fees"],
  ["extension", "Last-second extension"], ["wallet", "Token and wallet"], ["paymentAccounts", "Payment accounts"], ["changes", "Change history"]];
const accounts = [["jazzcash", "JazzCash"], ["easypaisa", "Easypaisa"], ["bank_transfer", "Bank transfer"]];

const Input = ({ label, hint, set, name, value, ...rest }) => <label className="block text-sm font-medium">{label}<input className={field} value={value ?? ""} onChange={(event) => set({ [name]: event.target.value })} {...rest} />{hint && <span className={`mt-1 block font-normal ${soft}`}>{hint}</span>}</label>;
const Money = (props) => <Input type="number" min="1" step="1" inputMode="numeric" {...props} />;
const Percent = (props) => <Input type="number" min="0.01" max="100" step="0.01" inputMode="decimal" {...props} />;
const Switch = ({ label, name, value, set }) => <label className="flex min-h-11 items-center gap-3 rounded-lg bg-slate-50 px-3 text-sm font-semibold dark:bg-slate-800"><input type="checkbox" className="size-5" checked={value === true} onChange={(event) => set({ [name]: event.target.checked })} />{label}</label>;
const Choice = ({ label, name, value, set, options }) => <label className="block text-sm font-medium">{label}<select className={field} value={value || ""} onChange={(event) => set({ [name]: event.target.value })}>{options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>;
const Start = ({ draft, set }) => <Input type="date" label="Starts on (optional)" hint="Auctions that open before this date do not get this rule." name="effectiveFrom" value={draft.effectiveFrom} set={set} />;
const Limits = ({ draft, set }) => <div className="grid gap-4 sm:grid-cols-2"><Money label="Lowest amount in PKR (optional)" name="minPkr" value={draft.minPkr} set={set} /><Money label="Highest amount in PKR (optional)" name="maxPkr" value={draft.maxPkr} set={set} /></div>;

const turnsOn = (before, after) => Object.entries(after).some(([key, value]) => /enabled$/i.test(key) && value === true && before[key] !== true)
  || (after.enabled === true && (after.categories || []).some((row) => row.enabled && !before.categories?.find((old) => old.category === row.category)?.enabled));
/** Every vehicle type has its own switch. A type that was never saved is off, or uses the general deposit when that rule is already on. */
const depositTypes = (deposit, categories) => categories.map((category) => deposit.categories?.find((row) => row.category === category) || { category, enabled: deposit.enabled === true, fixedPkr: "" })
  .map((row) => ({ ...row, enabled: row.enabled !== false }));

/** The date field works with days in Pakistan. */
const dayInput = (value) => value ? new Date(value).toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" }) : "";
const withStart = (value) => ({ ...value, effectiveFrom: value.effectiveFrom ? `${value.effectiveFrom}T00:00:00+05:00` : null });

/** Title, state, form, reason and save. The server repeats every check and records who, when, before, after and why. */
function Section({ title, text, state, saved, section, prepare = (value) => value, children }) {
  const [draft, setDraft] = useState(saved);
  const [reason, setReason] = useState("");
  const [ask, dialog] = useConfirm();
  const [save, { isLoading }] = useSaveAuctionFinanceMutation();
  const set = (change) => setDraft((current) => ({ ...current, ...change }));
  const submit = async (event) => {
    event.preventDefault();
    if (turnsOn(saved, draft) && !await ask({ title: `Turn on "${title}"?`, message: "It applies to auctions that open from now on. The CEO must have approved the amounts.", confirmText: "Turn on" })) return;
    try { const result = await save({ section, ...prepare(draft), reason }).unwrap(); toast.success(result.message || "Saved"); setReason(""); }
    catch (error) { toast.error(error?.data?.message || "Could not save"); }
  };
  return <>{dialog}<form onSubmit={submit} className={`${box} space-y-4`}>
    <div><h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">{title}{state !== undefined && <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${state ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-800"}`}>{state ? "On" : "Off"}</span>}</h2>
      <p className={`mt-1 max-w-3xl ${soft}`}>{text}</p></div>
    {children(draft, set)}
    <div className="border-t border-slate-200 pt-4 dark:border-slate-700"><label className="block text-sm font-medium">Reason for this change<input className={field} required minLength={5} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="For example: approved by the CEO on 26 December" /></label>
      <button className={`${main} mt-3`} disabled={isLoading}>{isLoading ? "Saving…" : "Save"}</button></div>
  </form></>;
}

function Preview({ deposit, penalty, categories }) {
  const [input, setInput] = useState({ vehicleValue: "", category: "Car" });
  const [run, { data, isLoading }] = usePreviewAuctionFinanceMutation();
  const show = async () => { try { await run({ ...input, deposit, penalty }).unwrap(); } catch (error) { toast.error(error?.data?.message || "Could not calculate"); } };
  const result = data?.data;
  return <div className="rounded-xl border border-dashed border-slate-300 p-4 dark:border-slate-600"><h3 className="font-semibold">Try it before saving</h3>
    <p className={soft}>Nothing is saved or charged. The example uses the same calculation as a real auction.</p>
    <div className="mt-3 grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"><Money label="Example price in PKR" name="vehicleValue" value={input.vehicleValue} set={(change) => setInput({ ...input, ...change })} />
      <Choice label="Vehicle type" name="category" value={input.category} set={(change) => setInput({ ...input, ...change })} options={categories.map((key) => [key, key])} />
      <button type="button" className={plain} disabled={isLoading || !input.vehicleValue} onClick={show}>Show result</button></div>
    {result && <dl aria-live="polite" className="mt-4 grid gap-3 sm:grid-cols-3">{[["Deposit held", result.deposit], ...(result.penalty ? [["Penalty", result.penalty.amount], ["Taken from the deposit", result.penalty.deducted], ["Rest of the deposit", result.penalty.remaining],
      ["Not covered, for review", result.penalty.outstanding], ["SELLO share", result.penalty.selloShare], ["Dealer share", result.penalty.dealerShare]] : [])].map(([name, value]) => <div key={name} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800"><dt className={soft}>{name}</dt><dd className="font-semibold tabular-nums">{money(value)}</dd></div>)}</dl>}
  </div>;
}

const same = (value) => JSON.stringify(value);
/** Shows only what changed, in plain words. */
const labels = { enabled: "On", mode: "Type", model: "Type", fixedPkr: "Fixed PKR", amountPkr: "Amount PKR", percent: "Percentage", percentOf: "Percentage of", minPkr: "Lowest PKR", maxPkr: "Highest PKR", categories: "Vehicle types", refundRemaining: "Rest returned",
  selloSharePercent: "SELLO share %", losingBidderEnabled: "Losing bidder deduction on", losingBidderPkr: "Losing bidder PKR", refundEnabled: "Refund deduction on", refundPercent: "Refund %", declinedEnabled: "Declined vehicle deduction on", declinedPercent: "Declined vehicle %",
  triggerSeconds: "Seconds before the end", extendSeconds: "Seconds added", tokenDeposit: "Auction token PKR", minDeposit: "Smallest deposit PKR", maxDeposit: "Largest deposit PKR", isWalletSystemEnabled: "Wallet on", depositTiers: "Bid limit levels", approvalReference: "CEO approval", effectiveFrom: "Starts", accounts: "Accounts" };
const plainValue = (value) => value === null || value === undefined || value === "" ? "not set" : value === true ? "yes" : value === false ? "no"
  : Array.isArray(value) ? value.map((row) => Object.values(row).filter((part) => part !== "").join(" ")).join("; ") || "none" : typeof value === "number" ? value.toLocaleString("en-PK") : String(value).replaceAll("_", " ");
function Changes({ rows }) {
  const title = (section) => views.find(([key]) => key === section)?.[1] || (([, type, channel]) => `Seller fee: ${type === "dealer" ? "Dealer" : "Normal User"}, ${feeChannels[channel]}`)(section.split("."));
  return <section className={box}><h2 className="text-lg font-semibold">Change history</h2>
    {rows.length ? <ol className="mt-2 divide-y divide-slate-200 dark:divide-slate-700">{rows.map((row) => <li key={row._id} className="py-4"><p className="font-semibold">{title(row.section)}</p>
      <p className={`break-words ${soft}`}>{row.by?.name || "Account removed"} ({row.by?.email || String(row.by?._id || row.by)}) · {time(row.at)}</p><p className="text-sm">Reason: {row.reason}</p>
      <ul className={`mt-1 list-disc pl-5 ${soft}`}>{Object.keys({ ...row.before, ...row.after }).filter((key) => same(row.before?.[key] ?? null) !== same(row.after?.[key] ?? null)).map((key) => <li key={key} className="break-words">{labels[key] || key}: {plainValue(row.before?.[key])} → {plainValue(row.after?.[key])}</li>)}</ul></li>)}</ol>
      : <p className={`py-6 text-center ${soft}`}>No changes yet.</p>}</section>;
}

const forms = {
  deposit: (data) => <Section key={same(data.deposit)} section="deposit" title="Security deposit" state={data.deposit.enabled} saved={{ enabled: false, mode: "", ...data.deposit, effectiveFrom: dayInput(data.deposit.effectiveFrom), categories: depositTypes(data.deposit, data.categories) }} prepare={withStart}
    text="Money held from a bidder's wallet before the first bid on a vehicle. The bidder sees and accepts the exact amount first. It returns when the bidder does not win, or pays in time. Auctions that are already open keep their own rule.">{(draft, set) => <>
      <Switch label="Ask for a security deposit" name="enabled" value={draft.enabled} set={set} />
      <Choice label="Deposit type" name="mode" value={draft.mode} set={set} options={[["", "Choose"], ["fixed", "Fixed amount in PKR"], ["percent", "Percentage of the reserve price"]]} />
      {draft.mode === "fixed" && <Money label="Deposit in PKR" name="fixedPkr" value={draft.fixedPkr} set={set} />}
      {draft.mode === "percent" && <Percent label="Percentage" hint="Taken from the reserve price. A vehicle without a reserve price uses its starting bid." name="percent" value={draft.percent} set={set} />}
      <Limits draft={draft} set={set} />
      <fieldset><legend className="text-sm font-semibold">Deposit for each vehicle type</legend><p className={soft}>Turn each type on or off. A type that is on and has no amount of its own uses the general deposit above.</p>
        <ul className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{draft.categories.map((row) => { const change = (value) => set({ categories: draft.categories.map((item) => item.category === row.category ? { ...item, ...value } : item) });
          return <li key={row.category} className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700"><Switch label={row.category} name="enabled" value={row.enabled} set={change} /><Money label={`${row.category} deposit in PKR`} name="fixedPkr" value={row.fixedPkr} set={change} disabled={!row.enabled} /></li>; })}</ul></fieldset>
      <Start draft={draft} set={set} />
      <Preview deposit={draft} penalty={data.penalty} categories={data.categories} /></>}</Section>,
  penalty: (data) => <Section key={same(data.penalty)} section="penalty" title="Unpaid winner penalty" state={data.penalty.enabled} saved={{ enabled: false, mode: "", percentOf: "winning_bid", refundRemaining: true, ...data.penalty, effectiveFrom: dayInput(data.penalty.effectiveFrom) }} prepare={withStart}
    text={`One rule for every winner who does not pay within ${data.paymentHours} hours. It is taken only from the deposit held for that vehicle, never from other money. Anything the deposit does not cover is recorded for review. It needs the security deposit to be on.`}>{(draft, set) => <>
      <Switch label="Charge a penalty when a winner does not pay" name="enabled" value={draft.enabled} set={set} />
      <Choice label="Penalty type" name="mode" value={draft.mode} set={set} options={[["", "Choose"], ["fixed", "Fixed amount in PKR"], ["percent", "Percentage"], ["full", "The full deposit"]]} />
      {draft.mode === "fixed" && <Money label="Penalty in PKR" name="fixedPkr" value={draft.fixedPkr} set={set} />}
      {draft.mode === "percent" && <><div className="grid gap-4 sm:grid-cols-2"><Percent label="Percentage" name="percent" value={draft.percent} set={set} /><Choice label="Percentage of" name="percentOf" value={draft.percentOf} set={set} options={[["winning_bid", "The winning bid"], ["deposit", "The security deposit"]]} /></div><Limits draft={draft} set={set} /></>}
      <Input type="number" min="0" max="100" step="0.01" label="SELLO share of the penalty (%)" hint={draft.selloSharePercent === "" || draft.selloSharePercent == null ? "The rest goes to the Dealer who offered the vehicle." : `SELLO ${draft.selloSharePercent}%, Dealer ${Math.round((100 - Number(draft.selloSharePercent)) * 100) / 100}%. Each share is recorded separately.`} name="selloSharePercent" value={draft.selloSharePercent} set={set} />
      <Switch label="Return the rest of the deposit to the winner by itself" name="refundRemaining" value={draft.refundRemaining} set={set} />
      <Start draft={draft} set={set} />
      <Preview deposit={data.deposit} penalty={draft} categories={data.categories} /></>}</Section>,
  buyerFee: (data) => <Section key={same(data.buyerFee)} section="buyerFee" title="Buyer fee" state={data.buyerFee.enabled} saved={{ ...data.buyerFee, effectiveFrom: dayInput(data.buyerFee.effectiveFrom) }} prepare={withStart}
    text="A SELLO fee that only the winner pays, together with the winning payment. Bidders accept it before the first bid. It is separate from deposits, penalties, memberships and seller fees, and it is charged once per sale.">{(draft, set) => <>
      <Switch label="Charge the buyer fee" name="enabled" value={draft.enabled} set={set} /><Money label="Buyer fee in PKR" name="amountPkr" value={draft.amountPkr} set={set} /><Start draft={draft} set={set} /></>}</Section>,
  deductions: (data) => <Section key={same(data.deductions)} section="deductions" title="Refund deductions" saved={{ losingBidderEnabled: false, refundEnabled: false, declinedEnabled: false, ...data.deductions }}
    text="All three are off, so refunds are paid in full. When one is on, the customer sees the exact amount and accepts it first. Earlier versions used PKR 500, 5% and 10%. They are not used unless you enter and turn them on here.">{(draft, set) => <>
      {[["losingBidder", "Take a fixed amount from bidders who win nothing in an auction", Money, "losingBidderPkr", "Amount in PKR"], ["refund", "Take a percentage from wallet refunds", Percent, "refundPercent", "Percentage"], ["declined", "Take a percentage when a winner declines the vehicle", Percent, "declinedPercent", "Percentage"]].map(([key, label, Field, name, text]) =>
        <div key={key} className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700"><Switch label={label} name={`${key}Enabled`} value={draft[`${key}Enabled`]} set={set} /><Field label={text} name={name} value={draft[name]} set={set} /></div>)}</>}</Section>,
  sellerFees: (data) => <div className="space-y-5"><p className={`max-w-3xl ${soft}`}>Four separate fees. All are off until you turn them on. A sale is never charged twice: a vehicle sold in an auction follows the auction fee only. SELLO advertises 0% commission on normal listings, so keep those two off unless that promise changes.</p>
    {[["dealer", "Dealer"], ["normal_user", "Normal User"]].flatMap(([type, name]) => data.sellerFees[type].rules.map((rule) => <Section key={type + rule.channel + (rule.updatedAt || "")} section={`seller-fees/${type}/${rule.channel}`} title={`${name}: ${feeChannels[rule.channel]}`} state={rule.enabled}
      saved={{ enabled: rule.enabled, model: rule.model || "", percent: rule.percent, fixedPkr: rule.fixedPkr, approvalReference: rule.approvalReference || "", effectiveFrom: dayInput(rule.effectiveFrom) }}
      prepare={(value) => withStart({ ...value, model: value.model || null })}
      text={rule.channel === "auction" ? "For a vehicle sold through a SELLO Auction." : "For a vehicle sold from a normal listing."}>{(draft, set) => <>
        <Switch label="Charge this fee" name="enabled" value={draft.enabled} set={set} />
        <div className="grid gap-4 sm:grid-cols-2"><Choice label="Fee type" name="model" value={draft.model} set={set} options={[["", "Not chosen"], ["percent", "Percentage of the sale price"], ["fixed", "Fixed amount in PKR"]]} />
          {draft.model === "percent" && <Percent label="Percentage" name="percent" value={draft.percent} set={set} />}{draft.model === "fixed" && <Money label="Amount in PKR" name="fixedPkr" value={draft.fixedPkr} set={set} />}
          <Input type="date" label="Starts on (optional)" hint="Before this date the fee is not charged." name="effectiveFrom" value={draft.effectiveFrom} set={set} />
          <Input label="CEO approval (who and when)" maxLength={200} name="approvalReference" value={draft.approvalReference} set={set} /></div></>}</Section>))}</div>,
  extension: (data) => <Section key={same(data.extension)} section="extension" title="Last-second extension" state={data.extension.enabled} saved={{ enabled: false, ...data.extension }}
    text="Off: every auction closes exactly at its scheduled time. On: a bid near the end adds a little time. A change applies only to auctions that open later, never to one that is running.">{(draft, set) => <>
      <Switch label="Extend an auction when a bid arrives near the end" name="enabled" value={draft.enabled} set={set} />
      <div className="grid gap-4 sm:grid-cols-2"><Money label="Seconds before the end" name="triggerSeconds" max="3600" value={draft.triggerSeconds} set={set} /><Money label="Seconds to add" name="extendSeconds" max="3600" value={draft.extendSeconds} set={set} /></div></>}</Section>,
  wallet: (data) => <Section key={same(data.wallet)} section="wallet" title="Token and wallet" saved={data.wallet}
    text="The auction token a bidder pays before bidding, and the limits for money added to a wallet. These are the amounts in use today.">{(draft, set) => <>
      <Switch label="Wallet is open to customers" name="isWalletSystemEnabled" value={draft.isWalletSystemEnabled} set={set} />
      <div className="grid gap-4 sm:grid-cols-3"><Money label="Auction token in PKR" name="tokenDeposit" value={draft.tokenDeposit} set={set} /><Money label="Smallest wallet deposit" name="minDeposit" value={draft.minDeposit} set={set} /><Money label="Largest wallet deposit" name="maxDeposit" value={draft.maxDeposit} set={set} /></div>
      <fieldset className="space-y-3"><legend className="text-sm font-semibold">Bid limit levels (optional)</legend>{draft.depositTiers.map((tier, index) => { const change = (value) => set({ depositTiers: draft.depositTiers.map((row, at) => at === index ? { ...row, ...value } : row) });
        return <div key={index} className="grid items-end gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700 sm:grid-cols-[1fr_1fr_1fr_auto]"><Input label="Name" maxLength={40} name="label" value={tier.label} set={change} /><Money label="Deposit from" name="minDeposit" value={tier.minDeposit} set={change} /><Money label="Highest bid" name="maxBidLimit" value={tier.maxBidLimit} set={change} />
          <button type="button" className={plain} onClick={() => set({ depositTiers: draft.depositTiers.filter((_, at) => at !== index) })}>Remove</button></div>; })}
        <button type="button" className={plain} onClick={() => set({ depositTiers: [...draft.depositTiers, { label: "", minDeposit: "", maxBidLimit: "" }] })}>Add a level</button></fieldset></>}</Section>,
  paymentAccounts: (data) => <Section key={same(data.paymentAccounts)} section="paymentAccounts" title="Payment accounts" saved={data.paymentAccounts}
    text="Customers see these accounts at every payment on SELLO: Featured Listings, Business Membership, inspections, auction tokens and wallet deposits. A method stays closed until its details are entered and it is switched on. Check every number before saving.">{(draft, set) => <div className="grid gap-4 md:grid-cols-3">{accounts.map(([method, label]) => {
      const row = draft.accounts.find((account) => account.method === method) || { method, accountName: "", accountValue: "", enabled: false };
      const ready = data.readyAccounts?.find((item) => item.method === method);
      const change = (value) => set({ accounts: [...draft.accounts.filter((account) => account.method !== method), { ...row, ...value }] });
      return <fieldset key={method} className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700"><legend className="px-1 text-sm font-semibold">{label}</legend><Input label="Account title" name="accountName" value={row.accountName} set={change} /><Input label={method === "bank_transfer" ? "Bank, account number and IBAN" : "Account number"} name="accountValue" value={row.accountValue} set={change} /><Switch label="Show to customers" name="enabled" value={row.enabled} set={change} />{!row.accountValue && ready && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950"><p>SELLO account: <strong className="break-all">{ready.accountName}, {ready.accountValue}</strong></p>
          <button type="button" className="mt-1 min-h-11 font-semibold underline" onClick={() => change({ accountName: ready.accountName, accountValue: ready.accountValue })}>Fill in these details</button></div>}
        {ready?.needsConfirmation && (!row.accountValue || row.accountValue === ready.accountValue) && <p className="rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-950">These details are from the earlier website. The CEO must confirm them before you switch this account on.</p>}
        <Input label="Extra instructions for customers (optional)" name="instructions" maxLength={500} value={row.instructions} set={change} /></fieldset>;
    })}</div>}</Section>,
  changes: (data) => <Changes rows={data.changes} />,
};

export default function AuctionFinancialSettings() {
  const [parameters, setParameters] = useSearchParams();
  const view = forms[parameters.get("view")] ? parameters.get("view") : "deposit";
  const { data, isLoading, isError, error, refetch } = useGetAuctionFinanceQuery(undefined, { refetchOnMountOrArgChange: true });
  return <AdminLayout><div className="min-h-full space-y-5 text-slate-900 dark:text-slate-100">
    <PageHeader title="Fees & Charges Management" description="Fees and charges in one place. Only the Super Admin can see or change this page. Every change is recorded with your name, the time, the old and new values and your reason." />
    <AdminTabs label="Financial settings" value={view} onChange={(key) => setParameters({ view: key })} tabs={views.map(([id, label]) => ({ id, label }))} />
    {isError ? <p role="alert" className={box}>{error?.data?.message || "Could not load the settings."} <button type="button" className="font-semibold underline" onClick={refetch}>Try again</button></p>
      : isLoading || !data ? <p role="status" className={soft}>Loading…</p> : <div key={view}>{forms[view](data)}</div>}
  </div></AdminLayout>;
}
