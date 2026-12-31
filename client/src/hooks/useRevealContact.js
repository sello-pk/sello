import { useCallback, useState } from "react";
import toast from "react-hot-toast";
import { useLazyGetCarContactQuery } from "../redux/services/api";
import { normalizePakistanPhone } from "../utils/pakistanPhone.js";

/**
 * Reveal-on-click for seller contact. Public listing payloads no longer carry
 * phone numbers, so Call / WhatsApp fetch a single listing's contact from the
 * secure, rate-limited endpoint only when the buyer taps the button, then
 * perform the action. On failure or a missing number it surfaces a clear
 * message (inline + toast) so a button never appears functional yet silently
 * does nothing.
 */
export function useRevealContact() {
  const [trigger] = useLazyGetCarContactQuery();
  const [pending, setPending] = useState(null); // "phone" | "whatsapp" | null
  const [error, setError] = useState("");

  const reveal = useCallback(async (carId, kind, { title, pageUrl } = {}) => {
    if (!carId || pending) return;
    const fail = (msg) => { setError(msg); toast.error(msg); };
    setError("");
    setPending(kind);
    try {
      const data = await trigger(carId, true).unwrap();
      const phone = normalizePakistanPhone(data?.contactNumber) || normalizePakistanPhone(data?.whatsappNumber);
      const whats = normalizePakistanPhone(data?.whatsappNumber) || phone;
      if (kind === "whatsapp") {
        if (!whats) { fail("The seller has not published a valid WhatsApp number."); return; }
        const msg = `Hi, I am interested in ${title || "this listing"} on SELLO.${pageUrl ? " " + pageUrl : ""}`;
        window.open(`https://wa.me/${whats.slice(1)}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
      } else {
        if (!phone) { fail("The seller has not published a valid contact number."); return; }
        window.location.href = `tel:${phone}`;
      }
    } catch (e) {
      fail(e?.status === 429
        ? "Too many contact requests right now. Please try again in a few minutes."
        : "Could not load the seller's contact. Please try again.");
    } finally {
      setPending(null);
    }
  }, [trigger, pending]);

  return { reveal, pending, error };
}

export default useRevealContact;
