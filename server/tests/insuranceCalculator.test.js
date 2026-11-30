import test from "node:test";
import assert from "node:assert/strict";
import { estimateInsurance, unavailableMessage, validateInsuranceInput } from "../services/insuranceCalculator.js";

const now = new Date("2026-11-30T12:00:00Z");
const vehicle = { insuranceType: "comprehensive", make: "Toyota", model: "Corolla", city: "Lahore", year: 2022, engineCc: 1600, insuredValuePkr: 5_000_000 };
const rate = {
  _id: "fixture", companySlug: "first", vehicleCategory: "Car", insuranceType: "comprehensive",
  method: "percentage", ratePercent: 1.5, active: true, verificationStatus: "verified",
  effectiveAt: "2026-01-01", expiresAt: "2027-01-01", lastVerifiedAt: "2026-11-01",
  sourceUrl: "https://example.test/tariff",
};
const companies = new Map([["first", { name: "First (test)" }], ["second", { name: "Second (test)" }]]);
const estimate = (input = vehicle, records = [rate]) => estimateInsurance(input, records, companies, now);

test("comprehensive premium scales with the insured value", () => {
  assert.equal(estimate().quotes[0].base, 75_000);
  assert.equal(estimate({ ...vehicle, insuredValuePkr: 2_000_000 }).lowest, 30_000);
});

test("third-party premium uses fixed engine bands", () => {
  const input = { ...vehicle, insuranceType: "third-party", insuredValuePkr: undefined };
  const band = { ...rate, insuranceType: "third-party", method: "fixed", fixedPremiumPkr: 3200, minEngineCc: 1301, maxEngineCc: 1600 };
  assert.equal(estimate(input, [band]).lowest, 3200);
  assert.equal(estimate({ ...input, engineCc: 1300 }, [band]).quotes.length, 0);
  assert.equal(estimate({ ...input, engineCc: undefined }, [band]).quotes.length, 0);
  assert.equal(estimate(input, [{ ...band, method: "percentage" }]).quotes.length, 0);
});

test("eligibility respects age, year, model, make, city and value bounds", () => {
  const band = { ...rate, minVehicleAge: 2, maxVehicleAge: 4, minModelYear: 2022, models: ["corolla"], makes: ["TOYOTA"], cities: ["lahore"], minInsuredValue: 4_000_000, maxInsuredValue: 6_000_000 };
  assert.equal(estimate(vehicle, [band]).quotes.length, 1);
  for (const changes of [{ year: 2021 }, { year: 2025 }, { model: "Yaris" }, { make: "Honda" }, { city: "Karachi" }, { insuredValuePkr: 7_000_000 }]) {
    assert.equal(estimate({ ...vehicle, ...changes }, [band]).quotes.length, 0);
  }
});

test("returns unavailable for expired, future, unverified, inactive and incomplete rates", () => {
  const exclusions = [
    { expiresAt: "2026-11-30T12:00:00Z" }, { effectiveAt: "2026-12-01" },
    { verificationStatus: "pending" }, { active: false }, { sourceUrl: "http://example.test" },
    { lastVerifiedAt: undefined }, { lastVerifiedAt: "2026-12-01" }, { ratePercent: undefined },
    { trackerRequired: true }, { trackerPkr: 2000 }, { taxPercent: 10 }, { companySlug: "unknown" },
  ];
  assert.equal(estimate(vehicle, exclusions.map((change) => ({ ...rate, ...change }))).message, unavailableMessage);
  assert.equal(estimate(vehicle, []).message, unavailableMessage);
});

test("ranges sort multiple insurers and only include verified applicable charges", () => {
  const result = estimate(vehicle, [
    { ...rate, _id: "high", companySlug: "second", trackerRequired: true, trackerPkr: 3000, feePkr: 1000, taxPercent: 10, taxBasis: "base-plus-required-charges" },
    { ...rate, _id: "low", ratePercent: 1, trackerRequired: false, trackerPkr: 2000, taxPercent: 10, taxBasis: "base" },
  ]);
  assert.deepEqual(result.quotes.map(({ company }) => company), ["First (test)", "Second (test)"]);
  assert.equal(result.lowest, 55_000);
  assert.equal(result.highest, 86_900);
  assert.equal(result.quotes[0].optionalTracker, 2000);
  assert.equal(result.quotes[0].fees, null);
  assert.equal(result.quotes[1].tracker, 3000);
  assert.equal(result.quotes[1].tax, 7900);
});

test("validation rejects invalid or missing inputs and does not require a value for fixed tariffs", () => {
  for (const change of [{ make: [] }, { model: " " }, { city: "" }, { year: 2030 }, { year: "2022" }, { engineCc: -1 }, { insuredValuePkr: 0 }, { insuranceType: "bike" }]) {
    assert.ok(validateInsuranceInput({ ...vehicle, ...change }, now).error);
  }
  assert.ok(validateInsuranceInput(vehicle, now).value);
  assert.ok(validateInsuranceInput({ ...vehicle, insuranceType: "third-party", insuredValuePkr: undefined }, now).value);
});
