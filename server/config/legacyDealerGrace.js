// Reserved client decision. A configured date is informational only until a
// separately approved grace policy is implemented. Never grants feature access.
export function legacyDealerGraceConfiguration(environment = process.env) {
  const value = environment.LEGACY_DEALER_GRACE_UNTIL;
  const date = typeof value === "string" && value.trim() ? new Date(value) : null;
  return { setting: "LEGACY_DEALER_GRACE_UNTIL", enabled: false,
    requestedUntil: date && Number.isFinite(+date) ? date.toISOString() : null };
}
