/**
 * The one SELLO inspection form. The server checks it and the browser shows it, so both read this file.
 * It is kept short on purpose: what a buyer in Pakistan needs to know, on one or two pages.
 */
export const INSPECTION_FORM_VERSION = 2;

export const conditionLabels = { excellent: "Excellent", good: "Good", fair: "Fair", needs_repair: "Needs Repair", not_checked: "Not Checked" };
export const panelLabels = { original: "Original", repainted: "Repainted", damaged: "Damaged", not_checked: "Not Checked" };
export const paperLabels = { yes: "Yes", no: "No", not_checked: "Not Checked" };
export const accidentLabels = { none: "No signs of an accident", minor: "Minor accident repair", major: "Major accident damage", not_checked: "Not Checked" };

export const inspectionParts = {
  engine: "Engine", gearbox: "Gearbox and transmission", suspension: "Suspension and steering", tyres: "Tyres", brakes: "Brakes",
  electrical: "Electrical system", airConditioning: "Air conditioning", interior: "Interior", exterior: "Exterior and body",
};
/** Parts that a vehicle type does not have are not asked. */
const withoutParts = { bike: ["gearbox", "airConditioning", "interior"], ebike: ["gearbox", "airConditioning", "interior"], tractor: ["airConditioning"] };
/** The four condition sections of the form and the report, with the parts checked in each. */
export const conditionSections = [
  ["engine", "Engine & Mechanical Condition", ["engine", "gearbox", "brakes"]],
  ["body", "Body, Paint & Accident Condition", ["exterior", "interior"]],
  ["suspension", "Suspension & Tyres", ["suspension", "tyres"]],
  ["electrical", "Electrical Condition", ["electrical", "airConditioning"]],
];
const partNames = { ebike: { engine: "Motor and battery" }, bike: { engine: "Engine and gearbox" } };

export const bodyPanels = {
  frontBumper: "Front bumper", bonnet: "Bonnet", roof: "Roof", trunk: "Trunk or back door", rearBumper: "Rear bumper",
  leftFrontFender: "Left front fender", leftFrontDoor: "Left front door", leftRearDoor: "Left rear door", leftRearFender: "Left rear fender",
  rightFrontFender: "Right front fender", rightFrontDoor: "Right front door", rightRearDoor: "Right rear door", rightRearFender: "Right rear fender",
};
const shortPanels = {
  bike: { fuelTank: "Fuel tank", sideCovers: "Side covers", mudguards: "Mudguards", frame: "Frame" },
  ebike: { bodyCovers: "Body covers", mudguards: "Mudguards", frame: "Frame" },
  tractor: { bonnet: "Bonnet", fenders: "Fenders", cabin: "Cabin or roof", chassis: "Chassis" },
  heavy: { cabinFront: "Cabin front", cabinLeft: "Cabin left side", cabinRight: "Cabin right side", roof: "Roof", body: "Body or load bed", chassis: "Chassis" },
};
export const allPanels = Object.assign({}, bodyPanels, ...Object.values(shortPanels));

/** The first three are required by SELLO with these exact names, and are answered Yes or No only. */
export const paperChecks = {
  biometric: "Biometric Verification", smartCard: "Smart Card Available", tokenTax: "Token Tax Paid", originalPapers: "Original registration papers seen",
};
const yesNo = { yes: "Yes", no: "No" };
export const paperChoices = (key) => key === "originalPapers" ? paperLabels : yesNo;

/** Tractors count working hours, every other vehicle counts kilometres. */
export const usageName = (category) => kindOf(category) === "tractor" ? "Total working hours" : "Mileage (km)";
export const usageText = ({ category, mileage } = {}) => mileage == null || mileage === "" ? "" : `${Number(mileage).toLocaleString("en-PK")} ${kindOf(category) === "tractor" ? "hours" : "km"}`;
/** The unique number of an inspection. It never changes and Admin can search for it. */
export const inspectionReference = (id) => id ? `SI-${String(id).toUpperCase()}` : "";

const kindOf = (category = "") => {
  const name = String(category).toLowerCase();
  if (/e-?bike|electric bike/.test(name)) return "ebike";
  if (/bike|motorcycle/.test(name)) return "bike";
  if (/tractor|farm/.test(name)) return "tractor";
  if (/bus|truck/.test(name)) return "heavy";
  return "car";
};
/** The parts and body panels to check for one vehicle type. */
export const inspectionLayout = (category) => {
  const kind = kindOf(category);
  return {
    parts: Object.entries(inspectionParts).filter(([key]) => !(withoutParts[kind] || []).includes(key)).map(([key, label]) => [key, partNames[kind]?.[key] || label]),
    panels: Object.entries(kind === "car" ? bodyPanels : shortPanels[kind]),
  };
};

/** Words of the reports made before the current form. The page and the PDF both show them. */
export const olderSections = {
  mechanical: "Engine and mechanical condition", body: "Body and paint condition", tyres: "Tyres and suspension", electrical: "Electrical systems",
  interior: "Interior condition", remarks: "Inspector observations and remarks", overall: "Overall condition",
};
export const olderRatings = { good: "Good", fair: "Fair", poor: "Poor" };
export const olderChecks = { biometricVerification: "Biometric Verification", smartCardAvailable: "Smart Card Available", tokenTaxPaid: "Token Tax Paid" };
export const checklistResults = { ok: "OK", attention: "Needs attention", not_checked: "Not checked" };
export const inspectionDisclaimer = "Inspection findings are not official government verification, vehicle ownership verification, or ownership-transfer approval.";
export const checkValue = (value) => value === true ? "Yes" : value === false ? "No" : "Not recorded";
export const olderVehicle = (vehicle = {}) => [
  ["Make", vehicle.make], ["Model", vehicle.model], ["Year", vehicle.year], ["Variant", vehicle.variant],
  ["Registration", vehicle.registration], ["Mileage", vehicle.mileage != null ? `${vehicle.mileage} km` : null], ["VIN", vehicle.vin],
].filter(([, value]) => value != null && value !== "" && value !== "N/A");

const text = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());

/**
 * Keep only known fields. With `finish` the form must be complete, and the first missing item is named.
 * Answers { report, problem }.
 */
export function readInspectionForm(input = {}, { category, finish = false } = {}) {
  const { parts, panels } = inspectionLayout(category);
  let problem = "";
  const need = (ok, message) => { if (finish && !ok && !problem) problem = message; };
  const choice = (value, labels, message) => { const ok = typeof value === "string" && Object.hasOwn(labels, value); need(ok, message); return ok ? value : ""; };
  const report = { version: INSPECTION_FORM_VERSION, inspector: text(input.inspector, 120), registrationCity: text(input.registrationCity, 60), inspectionDate: text(input.inspectionDate, 10) };
  const usage = String(input.vehicle?.mileage ?? "").trim();
  report.vehicle = { registration: text(input.vehicle?.registration, 40), variant: text(input.vehicle?.variant, 100), vin: text(input.vehicle?.vin, 40), mileage: /^\d{1,7}$/.test(usage) ? Number(usage) : "" };
  need(!usage || report.vehicle.mileage !== "", `${usageName(category)} must be a number up to 9,999,999.`);
  need(report.inspector, "Write the name of the inspector.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(report.inspectionDate) || Number.isNaN(Date.parse(report.inspectionDate)) || report.inspectionDate > today()) { need(false, "Choose the inspection date. It cannot be in the future."); report.inspectionDate = ""; }
  report.conditions = parts.map(([part, label]) => ({ part, condition: choice(input.conditions?.[part]?.condition, conditionLabels, `Choose a condition for: ${label}.`), note: text(input.conditions?.[part]?.note, 200) }));
  for (const [i, [, label]] of parts.entries()) if (report.conditions[i].condition === "needs_repair") need(report.conditions[i].note, `Write what needs repair for: ${label}.`);
  report.panels = panels.map(([panel, label]) => ({ panel, state: choice(input.panels?.[panel], panelLabels, `Choose a status for: ${label}.`) }));
  report.accident = choice(input.accident, accidentLabels, "Choose an answer for: Accident history.");
  report.findings = Object.fromEntries(conditionSections.map(([key]) => [key, text(input.findings?.[key], 600)]));
  report.papers = Object.fromEntries(Object.entries(paperChecks).map(([key, label]) => [key, choice(input.papers?.[key], paperChoices(key), `Choose an answer for: ${label}.`)]));
  report.overallCondition = choice(input.overallCondition, conditionLabels, "Choose the overall condition.");
  if (report.overallCondition === "not_checked") need(false, "Choose the overall condition.");
  report.overall = text(input.overall, 800);
  need(report.overall.length >= 10, "Write the Overall Vehicle Condition / Inspection Summary (at least 10 characters).");
  report.remarks = text(input.remarks, 1000);
  report.signature = typeof input.signature === "string" && input.signature.length <= 200_000 && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(input.signature) ? input.signature : "";
  need(report.signature, "Add the Inspector Signature.");
  return { report, problem };
}

/** A saved report or draft in the shape of the form. */
export const inspectionFormValues = (report = {}) => ({
  ...report,
  conditions: Object.fromEntries((Array.isArray(report.conditions) ? report.conditions : []).map(({ part, condition, note }) => [part, { condition, note }])),
  panels: Object.fromEntries((Array.isArray(report.panels) ? report.panels : []).map(({ panel, state }) => [panel, state])),
});
