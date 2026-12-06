export const inspectionDistanceKm = (a, b) => {
  if (!a?.every(Number.isFinite) || !b?.every(Number.isFinite)) return null;
  const rad = Math.PI / 180;
  const latitude = Math.sin((b[0] - a[0]) * rad / 2) ** 2;
  const longitude = Math.sin((b[1] - a[1]) * rad / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, latitude + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * longitude)));
};
