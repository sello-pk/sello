import assert from "node:assert/strict";
import test from "node:test";
import { canConfirmInspectionPaymentHold, hasInspectionCapacity, inspectionHoldExpiryOutcome, inspectionWindow, listInspectionSlots } from "../services/inspectionAvailability.js";
import { inspectionPrice } from "../services/inspectionSettings.js";

const provider = { kind: "dealer", hours: [{ weekday: 5, opens: 540, closes: 1020 }],
  slotMinutes: 15, bufferMinutes: 15, blockedDates: [], capacity: 1,
  commissionBasisPoints: 1000, taxBasisPoints: 500 };
const service = { durationMinutes: 60, pricePaisas: 500000 };
const at = (time) => new Date(`2026-12-04T${time}:00+05:00`);

test("inspection windows enforce local hours, slot alignment, buffers and blocked dates", () => {
  assert.equal(+inspectionWindow(provider, service, at("09:00")).occupiedUntil, +at("10:15"));
  for (const time of ["08:45", "09:05", "16:00"]) assert.equal(inspectionWindow(provider, service, at(time)), null);
  assert.equal(inspectionWindow({ ...provider, blockedDates: ["2026-12-04"] }, service, at("09:00")), null);
});

test("capacity measures simultaneous occupancy and honors the end of an appointment", () => {
  const rows = [{ startsAt: at("09:00"), occupiedUntil: at("10:15") }, { startsAt: at("10:15"), occupiedUntil: at("11:30") }];
  assert.equal(hasInspectionCapacity(rows, at("09:45"), at("11:00"), 2), true);
  assert.equal(hasInspectionCapacity(rows, at("10:00"), at("11:00"), 1), false);
  assert.equal(+listInspectionSlots(provider, service, rows, at("08:00"))[0].startsAt, +at("11:30"));
});

test("partner commission and taxes are included, and no location is free by default", () => {
  const price = inspectionPrice(provider, service);
  assert.deepEqual([price.totalPaisas, price.commissionPaisas, price.taxPaisas, price.providerPayablePaisas], [500000, 50000, 25000, 425000]);
  assert.equal(inspectionPrice({ ...provider, kind: "okara_office" }, service).totalPaisas, 500000);
  assert.throws(() => inspectionPrice({ ...provider, kind: "okara_office" }, { ...service, pricePaisas: 0 }));
  assert.equal(inspectionPrice({ ...provider, commissionFixedPaisas: 900000 }, service).providerPayablePaisas, 0);
});

test("expired holds release unpaid orders idempotently and late paid orders require rescheduling", () => {
  const now = at("08:00");
  const held = { status: "held", holdUntil: at("07:59") };
  assert.equal(inspectionHoldExpiryOutcome(held, "awaiting_payment", now), "expired");
  assert.equal(inspectionHoldExpiryOutcome({ ...held, status: "expired" }, "expired", now), null);
  assert.equal(inspectionHoldExpiryOutcome(held, "paid", now), "needs_reschedule");
  assert.equal(canConfirmInspectionPaymentHold(held, now), false);
  assert.equal(canConfirmInspectionPaymentHold({ ...held, holdUntil: at("08:01") }, now), true);
});
