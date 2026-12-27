import { useCallback, useRef, useState } from "react";
import { FiAlertCircle, FiRefreshCw, FiX } from "react-icons/fi";
import { trapFocus } from "../../../utils/keyboardNavigation";

/** Shared parts of the Admin Panel. Use these instead of a new style on each page. */

export const adminButton = {
  primary: "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary-500 px-4 py-2 text-sm font-semibold text-[#0B1736] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50",
  secondary: "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-[#0B1736] transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100",
  danger: "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50",
};
export const adminField = "min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 outline-none focus:ring-2 focus:ring-primary-500 dark:border-gray-600 dark:bg-gray-800 dark:text-white";
export const adminCard = "rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-700 dark:bg-gray-800";

/** One date style for the whole panel, always in Pakistan time. */
export const pkDate = (value) => value ? new Date(value).toLocaleDateString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", year: "numeric" }) : "—";
export const pkDateTime = (value) => value ? `${pkDate(value)}, ${new Date(value).toLocaleTimeString("en-US", { timeZone: "Asia/Karachi", hour: "numeric", minute: "2-digit" })}` : "—";
export const pkr = (value) => `PKR ${Number(value || 0).toLocaleString("en-PK", { maximumFractionDigits: 0 })}`;

/** Keeps the open tab in the address, so a refresh returns to it. The router is not told, because it would restart the page and lose open forms. */
export const tabInAddress = (tab, first) => window.history.replaceState(window.history.state, "", `${window.location.pathname}${tab && tab !== first ? `?tab=${tab}` : ""}`);

export const PageHeader = ({ title, description, children }) => (
  <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
    <div>
      <h1 className="text-2xl font-bold text-[#0B1736] dark:text-white">{title}</h1>
      {description && <p className="mt-1 max-w-3xl text-sm text-gray-600 dark:text-gray-300">{description}</p>}
    </div>
    {children && <div className="flex flex-wrap gap-2">{children}</div>}
  </div>
);

export const AdminTabs = ({ tabs, value, onChange, label = "Sections" }) => (
  <nav aria-label={label} className="mb-5 flex flex-wrap gap-2">
    {tabs.map(({ id, label: text, count }) => (
      <button key={id} type="button" aria-current={value === id ? "page" : undefined} onClick={() => onChange(id)}
        className={`min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold transition ${value === id
          ? "border-[#0B1736] bg-[#0B1736] text-white dark:border-primary-500"
          : "border-gray-300 bg-white text-[#0B1736] hover:bg-[#EEEDFE] dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"}`}>
        {text}{count > 0 && <span className="ml-2 rounded-full bg-primary-500 px-2 py-0.5 text-xs text-[#0B1736]">{count}</span>}
      </button>
    ))}
  </nav>
);

const tones = {
  good: "bg-emerald-100 text-emerald-900", warn: "bg-amber-100 text-amber-900", bad: "bg-red-100 text-red-900",
  info: "bg-[#EEEDFE] text-[#0B1736]", quiet: "bg-gray-200 text-gray-800",
};
export const StatusBadge = ({ tone = "quiet", children }) => (
  <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${tones[tone] || tones.quiet}`}>{children}</span>
);

/** Shown when a list could not be loaded, so an error never looks like an empty list. */
export const LoadError = ({ error, onRetry, what = "this page" }) => (
  <div role="alert" className="my-4 flex flex-wrap items-center gap-3 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900">
    <FiAlertCircle aria-hidden="true" className="shrink-0" />
    <p className="flex-1">Could not load {what}. {error?.data?.message || error?.response?.data?.message || "Check the connection and try again."}</p>
    {onRetry && <button type="button" onClick={onRetry} className={adminButton.secondary}><FiRefreshCw aria-hidden="true" /> Try again</button>}
  </div>
);

export const EmptyState = ({ children }) => (
  <p className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center text-sm text-gray-600 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300">{children}</p>
);

/**
 * One confirmation box for every action. ask({...}) answers false when cancelled, true when confirmed,
 * or the written text when `input` is set.
 */
export const useConfirm = () => {
  const [box, setBox] = useState(null);
  const [text, setText] = useState("");
  const stop = useRef(null);
  const ask = useCallback((options) => new Promise((resolve) => { setText(options.input?.value ?? ""); setBox({ ...options, resolve }); }), []);
  const finish = (answer) => { box?.resolve(answer); setBox(null); };
  const finishRef = useRef(finish);
  finishRef.current = finish;
  const attach = useCallback((node) => {
    stop.current?.(); stop.current = null;
    if (!node) return;
    const before = document.activeElement;
    const release = trapFocus(node, () => finishRef.current(false));
    stop.current = () => { release?.(); before?.focus?.(); };
  }, []);
  const short = box?.input && text.trim().length < (box.input.min ?? 1);
  const dialog = box && (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4">
      <form ref={attach} role="dialog" aria-modal="true" aria-labelledby="admin-confirm-title" tabIndex={-1}
        onSubmit={(event) => { event.preventDefault(); if (!short) finish(box.input ? text.trim() : true); }}
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl bg-white p-6 shadow-xl dark:bg-gray-800">
        <div className="flex items-start justify-between gap-3">
          <h2 id="admin-confirm-title" className="text-lg font-bold text-[#0B1736] dark:text-white">{box.title}</h2>
          <button type="button" onClick={() => finish(false)} aria-label="Close" className="grid min-h-11 min-w-11 place-items-center rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-300"><FiX aria-hidden="true" /></button>
        </div>
        {box.message && <p className="mt-2 text-sm text-gray-700 dark:text-gray-200">{box.message}</p>}
        {box.input && <label className="mt-4 block text-sm font-semibold text-gray-800 dark:text-gray-100">{box.input.label}
          {box.input.type ? <input className={`mt-1 ${adminField}`} type={box.input.type} value={text} onChange={(event) => setText(event.target.value)} />
            : <textarea className={`mt-1 ${adminField}`} rows={3} maxLength={300} value={text} onChange={(event) => setText(event.target.value)} />}
          {box.input.hint && <span className="mt-1 block font-normal text-gray-600 dark:text-gray-300">{box.input.hint}</span>}
        </label>}
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button type="button" onClick={() => finish(false)} className={adminButton.secondary}>{box.cancelText || "Cancel"}</button>
          <button type="submit" disabled={Boolean(short)} className={box.danger ? adminButton.danger : adminButton.primary}>{box.confirmText || "Confirm"}</button>
        </div>
      </form>
    </div>
  );
  return [ask, dialog];
};
