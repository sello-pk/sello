import Loading from "../../ui/Loading";

export default function InspectionLoading({ children }) {
  return <div role="status" className="flex min-h-20 items-center gap-3 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
    <Loading size={20} />
    <span>{children}</span>
  </div>;
}
