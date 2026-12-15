export const AUCTION_TIME_ZONE = "Asia/Karachi";

export function auctionDisplay(auction, now = Date.now()) {
  if (!auction || auction.isActive === false || auction.status === "draft") return { state: "hidden", label: "Auction details", date: null };
  const start = Date.parse(auction.startTime), end = Date.parse(auction.endTime), instant = +now;
  if (auction.status === "cancelled") return { state: "cancelled", label: "Cancelled auction", date: Number.isFinite(start) ? auction.startTime : null };
  if (auction.status === "completed" || (Number.isFinite(end) && end <= instant)) {
    return { state: "ended", label: "Past auction", date: Number.isFinite(end) ? auction.endTime : null };
  }
  if (["scheduled", "live"].includes(auction.status) && Number.isFinite(start) && start > instant) {
    return { state: "upcoming", label: "Starts", date: auction.startTime };
  }
  if (auction.status === "live" && Number.isFinite(end) && end > instant && (!Number.isFinite(start) || start <= instant)) {
    return { state: "live", label: "Ends", date: auction.endTime };
  }
  return { state: "unknown", label: "Awaiting schedule confirmation", date: null };
}

export function formatAuctionDate(value) {
  const date = new Date(value);
  return value && Number.isFinite(+date) ? date.toLocaleString("en-PK", {
    timeZone: AUCTION_TIME_ZONE, dateStyle: "medium", timeStyle: "short",
  }) + " PKT" : "";
}

export function auctionEventWindow(auction, now = Date.now()) {
  const display = auctionDisplay(auction, now);
  const start = Date.parse(auction?.startTime), end = Date.parse(auction?.endTime);
  if (!["live", "upcoming"].includes(display.state) || !Number.isFinite(start) ||
      !Number.isFinite(end) || end <= start) return null;
  return { startDate: new Date(start).toISOString(), endDate: new Date(end).toISOString() };
}
