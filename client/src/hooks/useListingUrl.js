import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { listingHref, readListingUrl } from "../utils/listingUrl";

const VIEW_KEY = "sello-list-view";
const savedView = () => { try { return sessionStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid"; } catch { return "grid"; } };

/** Page number, order and filters of a listing page, read from its address. "anchor" is the id of the results, shown again after a page or order change. */
export default function useListingUrl(anchor) {
  const location = useLocation(), navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const url = useMemo(() => readListingUrl(searchParams), [searchParams]);
  const [viewMode, setView] = useState(savedView);
  const toResults = location.state?.toResults === true;
  useEffect(() => {
    if (toResults) requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView());
  }, [toResults, anchor, location.key]);
  return {
    ...url, searchParams, viewMode,
    setViewMode: (view) => { setView(view); try { sessionStorage.setItem(VIEW_KEY, view); } catch { /* The choice then lasts for this page only. */ } },
    setSort: (sort) => navigate(listingHref(location.pathname, searchParams, { sort }), { replace: true, state: { toResults: true } }),
    pageHref: (page) => listingHref(location.pathname, searchParams, { page }),
  };
}
