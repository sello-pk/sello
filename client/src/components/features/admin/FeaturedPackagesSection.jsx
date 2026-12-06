import { useState } from "react";
import { useDispatch } from "react-redux";
import toast from "react-hot-toast";
import { api } from "../../../redux/services/api";
import { useGetAdminFeaturedPackagesQuery, useSaveFeaturedPackageMutation } from "../../../redux/services/adminApi";

const placements = { homepage: "Homepage", search: "Search", category: "Category pages" };
const emptyPackage = { name: "", price: "", discount: "", durationDays: "", placements: [], benefits: "", active: false };
const priceFormat = new Intl.NumberFormat("en-PK", { style: "currency", currency: "PKR" });
const inputClass = "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900";
const buttonClass = "rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold";

const toPaisas = (value) => /^\d+(?:\.\d{1,2})?$/.test(value)
  ? Math.round(Number(value) * 100)
  : NaN;

const FeaturedPackagesSection = () => {
  const dispatch = useDispatch();
  const { data: packages = [], isLoading, error, refetch } = useGetAdminFeaturedPackagesQuery();
  const [savePackage, { isLoading: saving }] = useSaveFeaturedPackageMutation();
  const [form, setForm] = useState(null);
  const [formError, setFormError] = useState("");

  const edit = (pkg) => {
    setFormError("");
    setForm(pkg ? {
      id: pkg._id,
      name: pkg.name,
      price: String(pkg.pricePaisas / 100),
      discount: String((pkg.discountPaisas || 0) / 100),
      durationDays: String(pkg.durationDays),
      placements: pkg.placements,
      benefits: (pkg.benefits || []).join("\n"),
      active: pkg.active,
    } : { ...emptyPackage });
  };

  const change = (field, value) => setForm((current) => ({ ...current, [field]: value }));

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const pricePaisas = toPaisas(form.price);
    const discountPaisas = toPaisas(form.discount || "0");
    if (![pricePaisas, discountPaisas].every(Number.isSafeInteger) || pricePaisas <= discountPaisas) {
      setFormError("Enter a positive price and a smaller discount, using up to two decimal places.");
      return;
    }
    if (!form.placements.length) {
      setFormError("Choose at least one placement.");
      return;
    }
    setFormError("");
    try {
      await savePackage({
        id: form.id,
        name: form.name.trim(),
        pricePaisas,
        discountPaisas,
        durationDays: Number(form.durationDays),
        placements: form.placements,
        benefits: form.benefits.split("\n").map((benefit) => benefit.trim()).filter(Boolean),
        active: form.active,
      }).unwrap();
      dispatch(api.util.invalidateTags(["FeaturedPackages"]));
      toast.success("Featured package saved.");
      setForm(null);
    } catch (err) {
      setFormError(err?.data?.message || "Could not save the Featured package.");
    }
  };

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-900">Featured Packages</h2>
        {!error && <button type="button" onClick={() => edit(null)} disabled={saving} className={buttonClass}>Add package</button>}
      </div>
      {isLoading && <p role="status" className="mt-4 text-sm">Loading packages…</p>}
      {error && (
        <p role="alert" className="mt-4 text-sm text-red-700">
          {error?.data?.message || "Could not load packages."}{" "}
          <button type="button" className="underline" onClick={refetch}>Retry</button>
        </p>
      )}
      {!isLoading && !error && packages.length === 0 && <p className="mt-4 text-sm">No packages have been created.</p>}
      <ul className="mt-4 divide-y divide-gray-200">
        {packages.map((pkg) => (
          <li key={pkg._id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
            <div>
              <p className="font-semibold">{pkg.name}</p>
              <p className="text-gray-600">
                {priceFormat.format((pkg.pricePaisas - (pkg.discountPaisas || 0)) / 100)} · {pkg.durationDays} days · {pkg.active ? "Active" : "Inactive"}
              </p>
            </div>
            <button type="button" onClick={() => edit(pkg)} disabled={saving} className={buttonClass}>Edit</button>
          </li>
        ))}
      </ul>
      {form && (
        <form onSubmit={submit} className="mt-5 space-y-4 border-t border-gray-200 pt-5">
          <h3 className="font-semibold">{form.id ? "Edit package" : "New package"}</h3>
          <fieldset disabled={saving} className="space-y-4">
            <label className="block space-y-1 text-sm">
              <span>Name</span>
              <input className={inputClass} value={form.name} onChange={(event) => change("name", event.target.value)} required maxLength={100} />
            </label>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-sm">
                <span>Price (PKR)</span>
                <input className={inputClass} type="number" min="0.01" step="0.01" required value={form.price} onChange={(event) => change("price", event.target.value)} />
              </label>
              <label className="space-y-1 text-sm">
                <span>Discount (PKR)</span>
                <input className={inputClass} type="number" min="0" step="0.01" value={form.discount} onChange={(event) => change("discount", event.target.value)} />
              </label>
              <label className="space-y-1 text-sm">
                <span>Duration in days</span>
                <input className={inputClass} type="number" min="1" max="3650" step="1" required value={form.durationDays} onChange={(event) => change("durationDays", event.target.value)} />
              </label>
            </div>
            <fieldset className="flex flex-wrap gap-4 text-sm">
              <legend className="mb-2 font-semibold">Placement</legend>
              {Object.entries(placements).map(([id, label]) => (
                <label key={id} className="flex items-center gap-2">
                  <input type="checkbox" checked={form.placements.includes(id)} onChange={(event) => change(
                    "placements", event.target.checked ? [...form.placements, id] : form.placements.filter((placement) => placement !== id),
                  )} />
                  {label}
                </label>
              ))}
            </fieldset>
            <label className="block space-y-1 text-sm">
              <span>Benefits (one per line)</span>
              <textarea className={inputClass} rows={3} value={form.benefits} onChange={(event) => change("benefits", event.target.value)} />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.active} onChange={(event) => change("active", event.target.checked)} />
              Active and visible to sellers
            </label>
          </fieldset>
          {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => setForm(null)} disabled={saving} className={buttonClass}>Cancel</button>
            <button type="submit" disabled={saving} className="rounded-lg bg-primary-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {saving ? "Saving…" : "Save package"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
};

export default FeaturedPackagesSection;
