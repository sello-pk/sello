import test from "node:test";
import assert from "node:assert/strict";
import { dealerInspectionProviderId, inspectionSetupComplete } from "../services/dealerInspectionProvisioning.js";
import { InspectionProvider } from "../models/inspectionMarketplaceModel.js";

const legacy = { name: "Vehicle inspection centre", city: "Kasur", address: "Workshop address",
  hours: [{ weekday: 1, opens: 540, closes: 1020 }], services: [{ active: true, pricePaisas: 150000,
    durationMinutes: 30, modes: ["onsite"] }] };

test("provider identity is deterministic per owner without imposing an owner index on legacy records", () => {
  const first = "507f1f77bcf86cd799439011", second = "507f1f77bcf86cd799439012";
  assert.equal(dealerInspectionProviderId(first), dealerInspectionProviderId(first));
  assert.notEqual(dealerInspectionProviderId(first), dealerInspectionProviderId(second));
  assert.match(dealerInspectionProviderId(first), /^[a-f0-9]{24}$/);
});
test("older complete provider records remain ready without any new setup field", () => {
  assert.equal(inspectionSetupComplete(legacy), true);
  const hydrated = InspectionProvider.hydrate(legacy);
  assert.equal(hydrated.setupComplete, undefined);
  assert.equal(InspectionProvider.schema.path("setupComplete").isRequired, undefined);
});
test("automatic skeletons and incomplete services cannot become public through a flag alone", () => {
  assert.equal(inspectionSetupComplete({ ...legacy, setupComplete: false }), false);
  for (const update of [{ hours: [] }, { services: [] }, { city: "" }, { address: "" }]) {
    assert.equal(inspectionSetupComplete({ ...legacy, setupComplete: true, ...update }), false);
  }
  assert.equal(inspectionSetupComplete({ ...legacy, services: [{ ...legacy.services[0], modes: ["mobile"] }] }), false);
  assert.equal(inspectionSetupComplete({ ...legacy, kind: "dealer", services: [{ ...legacy.services[0], pricePaisas: 0 }] }), false);
  assert.equal(inspectionSetupComplete({ ...legacy, latitude: 31.1, longitude: 74.4, mobileRadiusKm: 10,
    services: [{ ...legacy.services[0], modes: ["mobile"] }] }), true);
});
