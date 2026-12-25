export const businessPrice = (paisas) => Number.isFinite(paisas)
  ? `PKR ${(paisas / 100).toLocaleString("en-PK")}` : "Not available";

export const businessInput = "mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200 disabled:opacity-50";

export const businessButton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary-500 px-4 py-2.5 text-sm font-semibold text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 disabled:opacity-50";
