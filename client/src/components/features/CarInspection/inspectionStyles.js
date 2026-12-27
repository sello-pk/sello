export const inspectionInput = "min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 sm:text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-50";
export const inspectionPrimary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:ring-2 hover:ring-primary-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 disabled:cursor-not-allowed disabled:opacity-50";
export const inspectionSecondary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 disabled:cursor-not-allowed disabled:opacity-50";
export const inspectionDanger = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-rose-300 bg-white px-4 py-2 text-sm font-semibold text-rose-800 hover:bg-rose-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 disabled:cursor-not-allowed disabled:opacity-50";
export const inspectionCard = "min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6";
export const inspectionLink = "inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-slate-700 underline underline-offset-4 hover:text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 disabled:opacity-50";
export const inspectionStatus = (status) => {
  const colors = {
    approved: "bg-emerald-100 text-emerald-800", confirmed: "bg-emerald-100 text-emerald-800",
    completed: "bg-emerald-100 text-emerald-800", in_progress: "bg-blue-100 text-blue-800",
    pending: "bg-amber-100 text-amber-800", held: "bg-amber-100 text-amber-800", needs_reschedule: "bg-amber-100 text-amber-800",
    suspended: "bg-rose-100 text-rose-900", rejected: "bg-rose-100 text-rose-900", revoked: "bg-rose-100 text-rose-900",
  };
  return `inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-medium ${colors[status] || "bg-slate-100 text-slate-700"}`;
};
