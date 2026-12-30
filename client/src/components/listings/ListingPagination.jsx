import React from "react";
import { Link } from "react-router-dom";

const box = "inline-flex min-h-11 items-center justify-center rounded-xl border px-3 text-sm font-medium transition-colors";
const plain = `${box} border-gray-300 bg-white text-gray-800 hover:bg-gray-50`;

/** Previous, page numbers and Next as real links, so every page can be opened, shared and saved. */
const ListingPagination = ({ page, pages, hrefFor }) => {
  if (pages <= 1) return null;
  if (page > pages) return <p className="mt-8 text-center text-gray-600">This page has no vehicles. <Link className="font-semibold text-primary-600 underline" to={hrefFor(1)}>Go to page 1</Link></p>;
  const numbers = [...new Set([1, page - 1, page, page + 1, pages])].filter((number) => number >= 1 && number <= pages);
  const step = (label, target, open) => open
    ? <Link to={hrefFor(target)} state={{ toResults: true }} rel={label === "Next" ? "next" : "prev"} className={`${plain} min-w-[96px]`}>{label}</Link>
    : <span aria-disabled="true" className={`${plain} min-w-[96px] cursor-not-allowed opacity-50`}>{label}</span>;
  return (
    <nav aria-label="Pages" className="mt-10 flex flex-col items-center gap-4 border-t border-gray-200 pt-8">
      <p className="text-sm font-medium text-gray-600">Page {page} of {pages}</p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {step("Previous", page - 1, page > 1)}
        {numbers.map((number, index) => <React.Fragment key={number}>
          {index > 0 && number - numbers[index - 1] > 1 && <span className="px-1 text-gray-500">...</span>}
          {number === page
            ? <span aria-current="page" className={`${box} min-w-11 border-primary-500 bg-primary-500 text-white`}>{number}</span>
            : <Link to={hrefFor(number)} state={{ toResults: true }} aria-label={`Page ${number}`} className={`${plain} min-w-11`}>{number}</Link>}
        </React.Fragment>)}
        {step("Next", page + 1, page < pages)}
      </div>
    </nav>
  );
};

export default ListingPagination;
