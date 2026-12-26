import { useState } from "react";
import { createPortal } from "react-dom";

const button = "min-h-11 rounded-lg px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 disabled:opacity-50";

/** The deposit, buyer fee and late-payment rules of one vehicle, in the server's own words. */
export function AuctionTermsList({ terms }) {
  if (!terms?.lines?.length) return null;
  return <section className="rounded-2xl border border-slate-200 bg-white p-4 text-slate-900" aria-label="Terms for bidding on this vehicle">
    <h3 className="text-base font-semibold">Before you bid</h3>
    <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-slate-700">{terms.lines.map((line) => <li key={line}>{line}</li>)}</ul>
  </section>;
}

function TermsDialog({ terms, staff, answer }) {
  const [agreed, setAgreed] = useState(false);
  return createPortal(<div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-3" onKeyDown={(event) => event.key === "Escape" && answer(false)}>
    <div role="dialog" aria-modal="true" aria-labelledby="auction-terms-title" className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 text-slate-900 shadow-xl sm:p-6">
      <h2 id="auction-terms-title" className="text-lg font-semibold">{staff ? "Read these terms to the bidder" : "Terms for this vehicle"}</h2>
      <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-slate-700">{terms.lines.map((line) => <li key={line}>{line}</li>)}</ul>
      <label className="mt-4 flex min-h-11 items-center gap-3 rounded-lg bg-slate-50 px-3 text-sm font-medium"><input autoFocus type="checkbox" className="size-5" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
        {staff ? "The bidder heard and accepts these terms" : "I have read and accept these terms"}</label>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className={`${button} border border-slate-300 text-slate-800`} onClick={() => answer(false)}>Cancel</button>
        <button type="button" className={`${button} bg-primary-500 text-slate-950`} disabled={!agreed} onClick={() => answer(true)}>Accept and continue</button>
      </div>
    </div>
  </div>, document.body);
}

/**
 * Runs a bid. When the server asks for the terms first, the person reads and accepts exactly those terms and the bid is sent again.
 * The bid resolves to false when the person cancels.
 */
export function useAuctionTerms({ staff = false } = {}) {
  const [question, setQuestion] = useState(null);
  const withTerms = async (action) => {
    try {
      await action();
      return true;
    } catch (error) {
      const { code, terms } = error?.data || {};
      if (code !== "AUCTION_TERMS") throw error;
      const accepted = await new Promise((resolve) => setQuestion({ terms, answer: resolve }));
      setQuestion(null);
      if (!accepted) return false;
      await action(terms.key);
      return true;
    }
  };
  return { withTerms, termsDialog: question && <TermsDialog key={question.terms.key} staff={staff} {...question} /> };
}
