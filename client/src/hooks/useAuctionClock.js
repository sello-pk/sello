import { useEffect, useState } from "react";

// Display only: re-evaluate labels when an actual start/end instant passes.
export default function useAuctionClock(enabled = true) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [enabled]);
  return now;
}
