import { ChevronDown } from "lucide-react";

export default function AccordionSummary({ children }) {
  return (
    <summary className="flex list-none cursor-pointer items-center justify-between gap-3 rounded-md font-semibold text-slate-900 hover:text-primary-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 [&::-webkit-details-marker]:hidden">
      <span>{children}</span>
      <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-slate-600 transition-transform group-open/accordion:rotate-180 motion-reduce:transition-none" />
    </summary>
  );
}
