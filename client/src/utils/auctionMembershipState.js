export function getAuctionMembershipState({ eligible = false, member } = {}, now = Date.now()) {
  const startsAt = Date.parse(member?.startsAt);
  const expiresAt = Date.parse(member?.expiresAt);
  if (!eligible || member?.status !== "approved" || !Number.isFinite(startsAt) || !Number.isFinite(expiresAt) || expiresAt <= now) {
    return { state: "inactive", startsAt: null, expiresAt: Number.isFinite(expiresAt) ? expiresAt : null };
  }
  if (startsAt > now) return { state: "upcoming", startsAt, expiresAt };
  return { state: "active", startsAt, expiresAt };
}
