import { useId } from "react";
import { BODY_TYPE_VEHICLES, COMMERCIAL_FIELDS, commercialFieldsFor } from "../../../utils/commercialFields";
import { getBodyTypesByVehicleType } from "../../../assets/images/carDetails/types/bodyTypes";

const control = "box-border min-h-11 w-full min-w-0 rounded-md border border-gray-300 bg-white p-2 text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary-500";

/** One input for one field of utils/commercialFields.js. */
export const CommercialInput = ({ name, value, onChange, optional = true }) => {
  const field = COMMERCIAL_FIELDS[name], id = useId();
  const text = `${field.label}${field.unit ? ` (${field.unit})` : ""}${optional ? " (optional)" : ""}`;
  return <div className="min-w-0"><label htmlFor={id} className="mb-1 block">{text}</label>
    {field.kind === "choice"
      ? <select id={id} className={control} value={value ?? ""} onChange={(event) => onChange(name, event.target.value)}><option value="">Not set</option>{field.options.map((option) => <option key={option}>{option}</option>)}</select>
      : <input id={id} className={control} type={field.kind === "number" ? "number" : "text"} inputMode={field.kind === "number" ? (field.whole ? "numeric" : "decimal") : undefined}
        min={field.kind === "number" ? field.min : undefined} max={field.kind === "number" ? field.max : undefined} step={field.kind === "number" ? (field.whole ? 1 : "any") : undefined}
        maxLength={field.kind === "text" ? field.max : undefined} placeholder={field.example} value={value ?? ""} onChange={(event) => onChange(name, event.target.value)} />}
  </div>;
};

/** The extra details of the chosen vehicle type, for the create and edit forms. Hours are asked in the place where other vehicles have mileage. */
const CommercialFields = ({ vehicleType, values, onChange, savedMileage }) => {
  const names = commercialFieldsFor(vehicleType).filter((name) => name !== "hoursUsed"), id = useId();
  const bodies = BODY_TYPE_VEHICLES.includes(vehicleType) ? getBodyTypesByVehicleType(vehicleType).map((row) => row.titleValue) : [];
  if (!names.length && !bodies.length) return null;
  return <div className="mb-2 grid min-w-0 grid-cols-1 gap-4 pl-0 sm:pl-2 md:grid-cols-2 lg:grid-cols-3">
    {bodies.length > 0 && <div className="min-w-0"><label htmlFor={id} className="mb-1 block">{vehicleType} body type (optional)</label>
      <select id={id} className={control} value={values.bodyType || ""} onChange={(event) => onChange("bodyType", event.target.value)}><option value="">Not set</option>
        {values.bodyType && !bodies.includes(values.bodyType) && <option>{values.bodyType}</option>}{bodies.map((body) => <option key={body}>{body}</option>)}</select></div>}
    {names.map((name) => <CommercialInput key={name} name={name} value={values[name]} onChange={onChange} />)}
    {vehicleType === "Farm" && Number(savedMileage) > 0 && <p className="text-sm text-gray-600 md:col-span-2 lg:col-span-3">Saved earlier as mileage: {Number(savedMileage).toLocaleString("en-US")} km. It stays as it is and is not used as working hours.</p>}
  </div>;
};
export default CommercialFields;

/** Filters for the chosen vehicle type: from and to for numbers, one choice for lists. */
export const CommercialFilters = ({ vehicleType, values, onChange, bodyTypes = false }) => <>{bodyTypes && BODY_TYPE_VEHICLES.includes(vehicleType) && <label className="field block min-w-0 text-sm font-medium text-gray-700">Body type
    <select className={`mt-1 ${control}`} value={values.bodyType || ""} onChange={(event) => onChange("bodyType", event.target.value)}><option value="">Any</option>{getBodyTypesByVehicleType(vehicleType).map(({ titleValue }) => <option key={titleValue}>{titleValue}</option>)}</select></label>}{commercialFieldsFor(vehicleType).filter((name) => COMMERCIAL_FIELDS[name].kind !== "text").map((name) => {
  const field = COMMERCIAL_FIELDS[name], label = `${field.label}${field.unit ? ` (${field.unit})` : ""}`;
  return <div key={name} className="field min-w-0 space-y-2"><p className="mb-2 block text-sm font-medium text-gray-700">{label}</p>
    {field.kind === "choice"
      ? <select aria-label={label} className={control} value={values[name] || ""} onChange={(event) => onChange(name, event.target.value)}><option value="">Any</option>{field.options.map((option) => <option key={option}>{option}</option>)}</select>
      : <div className="grid grid-cols-2 gap-3 sm:gap-4">{[["Min", "From"], ["Max", "To"]].map(([end, text]) => <label key={end} className="block text-xs text-gray-500">{text}
        <input aria-label={`${label} ${text.toLowerCase()}`} type="number" min={0} step={field.whole ? 1 : "any"} inputMode={field.whole ? "numeric" : "decimal"} className={`mt-1 ${control}`} placeholder={end} value={values[`${name}${end}`] || ""} onChange={(event) => onChange(`${name}${end}`, event.target.value)} /></label>)}</div>}
  </div>;
})}</>;
