const minute = 60_000;
const day = 24 * 60 * minute;
const pakistanOffset = 5 * 60 * minute;

export const inspectionWindow = (provider, service, start) => {
  if (!Number.isFinite(start.getTime())) return null;
  const local = new Date(start.getTime() + pakistanOffset);
  const schedule = provider.hours.find(({ weekday }) => weekday === local.getUTCDay());
  const date = local.toISOString().slice(0, 10);
  const startMinute = local.getUTCHours() * 60 + local.getUTCMinutes();
  const occupiedMinutes = service.durationMinutes + provider.bufferMinutes;
  if (!schedule || provider.blockedDates.includes(date) || local.getUTCSeconds() || local.getUTCMilliseconds() ||
      startMinute < schedule.opens || startMinute + occupiedMinutes > schedule.closes ||
      (startMinute - schedule.opens) % provider.slotMinutes !== 0) return null;
  return {
    endsAt: new Date(start.getTime() + service.durationMinutes * minute),
    occupiedUntil: new Date(start.getTime() + occupiedMinutes * minute),
  };
};

export const hasInspectionCapacity = (rows, start, end, capacity) => {
  const points = rows.flatMap(({ startsAt, occupiedUntil }) => {
    const from = Math.max(+startsAt, +start);
    const until = Math.min(+occupiedUntil, +end);
    return from < until ? [[from, 1], [until, -1]] : [];
  }).sort(([a, deltaA], [b, deltaB]) => a - b || deltaA - deltaB);
  let occupied = 0;
  return points.every(([, change]) => (occupied += change) < capacity);
};

export const listInspectionSlots = (provider, service, bookings, now = new Date(), limit = Infinity) => {
  const firstDay = Math.floor((+now + pakistanOffset) / day) * day;
  const slots = [];
  for (let offset = 0; offset < 14 && slots.length < limit; offset++) {
    const localDay = firstDay + offset * day;
    const hours = provider.hours.find(({ weekday }) => weekday === new Date(localDay).getUTCDay());
    if (!hours) continue;
    for (let time = hours.opens; time < hours.closes && slots.length < limit; time += provider.slotMinutes) {
      const start = new Date(localDay + time * minute - pakistanOffset);
      if (start <= now) continue;
      const window = inspectionWindow(provider, service, start);
      if (window && hasInspectionCapacity(bookings, start, window.occupiedUntil, provider.capacity)) {
        slots.push({ startsAt: start, endsAt: window.endsAt });
      }
    }
  }
  return slots;
};

export const inspectionHoldExpiryOutcome = (booking, paymentStatus, now = new Date()) => {
  if (booking?.status !== "held" || !booking.holdUntil || booking.holdUntil > now) return null;
  return paymentStatus === "paid" ? "needs_reschedule" : "expired";
};

export const canConfirmInspectionPaymentHold = (booking, now = new Date()) =>
  booking?.status === "held" && booking.holdUntil instanceof Date && booking.holdUntil > now;
