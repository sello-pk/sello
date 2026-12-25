const timestamp = (value) => {
  const parsed = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** Rebuild membership dates from paid, unreversed, fulfilled order terms. */
export function recomputeAuctionMembershipAfterAdjustment(membership, orders = [], now = new Date()) {
  const nowMs = timestamp(now);
  const terms = orders
    .filter((order) => order.status === "paid" && order.fulfillment?.status === "active" &&
      !["refunded", "disputed"].includes(order.adjustment?.state))
    .map((order) => ({
      startsAt: timestamp(order.fulfillment.activatedAt),
      expiresAt: timestamp(order.fulfillment.expiresAt),
    }))
    .filter((term) => term.startsAt != null && term.expiresAt != null && term.expiresAt > term.startsAt);

  const covering = terms.filter((term) => term.startsAt <= nowMs && term.expiresAt > nowMs);
  const latestEnd = terms.length ? Math.max(...terms.map((term) => term.expiresAt)) : null;
  const startsAt = terms.length ? Math.min(...terms.map((term) => term.startsAt)) : null;

  return {
    status: covering.length ? "approved" : "suspended",
    startsAt: startsAt == null ? null : new Date(startsAt),
    expiresAt: latestEnd == null ? null : new Date(latestEnd),
  };
}
