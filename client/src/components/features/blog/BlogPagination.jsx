export default function BlogPagination({ page, pages = 0, onPageChange, total }) {
  if (pages <= 1) return null;
  const numbers = [...new Set([1, page - 1, page, page + 1, pages])].filter(value => value >= 1 && value <= pages).sort((a, b) => a - b);
  const button = "rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500";
  return <nav aria-label="Blog pagination" className="mt-8 flex flex-wrap items-center justify-center gap-2 border-t border-gray-200 pt-6">
    <button type="button" className={button} aria-label="Go to previous page" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Previous</button>
    {numbers.map((number, index) => <span key={number} className="inline-flex items-center gap-2">
      {index > 0 && number - numbers[index - 1] > 1 && <span aria-hidden="true">…</span>}
      <button type="button" aria-label={`Go to page ${number}`} aria-current={page === number ? "page" : undefined}
        onClick={() => onPageChange(number)} className={`${button} ${page === number ? "border-primary-500 bg-primary-500 text-slate-950" : "bg-white text-slate-900"}`}>{number}</button>
    </span>)}
    <button type="button" className={button} aria-label="Go to next page" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>Next</button>
    <span className="basis-full text-center text-sm text-slate-600" role="status">Page {page} of {pages}{total !== undefined ? ` · ${total} articles` : ""}</span>
  </nav>;
}
