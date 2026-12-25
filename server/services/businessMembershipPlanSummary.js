export function addPlanMemberCounts(plans = [], countRows = []) {
  const counts = new Map(countRows.map((row) => [String(row._id), row.memberCount || 0]));
  return plans.map((plan) => ({ ...plan, memberCount: counts.get(String(plan._id)) ?? counts.get(plan.name) ?? 0 }));
}
