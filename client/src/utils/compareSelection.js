import { useSyncExternalStore } from "react";

const storageKey = "sello-compare-listings";
const emptySelection = [];
const listeners = new Set();

export function parseCompareIds(value = "") {
  return [...new Set(value.toLowerCase().split(",").filter((id) => /^[a-f0-9]{24}$/.test(id)))].slice(0, 3);
}

function restoreSelection() {
  try {
    return parseCompareIds(window.sessionStorage.getItem(storageKey) || "");
  } catch {
    return emptySelection;
  }
}

let selection = restoreSelection();

export function setCompareSelection(ids) {
  selection = ids;
  try {
    window.sessionStorage.setItem(storageKey, ids.join(","));
  } catch {
    // The current tab can still compare when storage is unavailable.
  }
  listeners.forEach((listener) => listener());
}

export function useCompareSelection() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => selection,
    () => emptySelection,
  );
}

export function compareSearch(ids, showResults = false) {
  const params = new URLSearchParams({ ids: ids.join(",") });
  if (showResults) params.set("show", "1");
  return params;
}
