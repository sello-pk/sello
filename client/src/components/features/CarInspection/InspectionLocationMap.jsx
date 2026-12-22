import { useEffect, useRef, useState } from "react";
import { Circle, CircleMarker, MapContainer, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { FiMapPin, FiNavigation, FiStar } from "react-icons/fi";
import { inspectionDistanceKm as distanceKm } from "../../../utils/inspectionDistance";
import { inspectionInput, inspectionPrimary, inspectionSecondary } from "./inspectionStyles";
import "leaflet/dist/leaflet.css";

const pakistan = [30.3753, 69.3451];
const coords = ({ latitude, longitude } = {}) =>
  Number.isFinite(latitude) && Number.isFinite(longitude) ? [latitude, longitude] : null;
const money = (paisas) => `PKR ${(paisas / 100).toLocaleString("en-PK")}`;

function MapInteraction({ center, target, radius, onPick }) {
  const map = useMap();
  useMapEvents({ click: ({ latlng }) => onPick([latlng.lat, latlng.lng]) });
  useEffect(() => {
    if (center && target) map.fitBounds([center, target], { padding: [28, 28], maxZoom: 14, animate: false });
    else if (center) map.setView(center, radius === 5 ? 12 : radius === 10 ? 11 : 10, { animate: false });
    else if (target) map.setView(target, 13, { animate: false });
  }, [center, map, radius, target]);
  return null;
}

export default function InspectionLocationMap({ providers, provider, origin, onOrigin, chooseProvider, location, mode, totalPaisas }) {
  const [radius, setRadius] = useState(10);
  const [focused, setFocused] = useState("");
  const [error, setError] = useState("");
  const [locating, setLocating] = useState(false);
  const cards = useRef(new Map());
  const available = providers.filter((item) => item.id === provider?.id || item.services.some((service) => service.nextAppointment));
  const nearby = available.filter((item) => item.id === provider?.id ||
    (coords(item) && (!origin || distanceKm(origin, coords(item)) <= radius)));
  const selected = nearby.find((item) => item.id === focused) || provider || nearby[0];
  const selectedPoint = coords(selected);
  const stableTarget = selectedPoint ? selectedPoint.join(",") : "";
  const [target, setTarget] = useState(null);
  useEffect(() => { setTarget(stableTarget ? stableTarget.split(",").map(Number) : null); }, [stableTarget]);
  const distance = distanceKm(origin, selectedPoint);
  const useGps = () => {
    setError("");
    if (!navigator.geolocation) return setError("Location is unavailable. You can place a pin on the map.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      onOrigin([coords.latitude, coords.longitude]);
      setLocating(false);
    }, () => {
      setLocating(false);
      setError("Could not get your current location. Tap the map to set your pin.");
    }, { timeout: 10000 });
  };
  return <section aria-label="Inspection provider map" className="min-w-0 space-y-3 rounded-xl border border-slate-200 p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="font-semibold">{provider ? "Inspection location" : "Nearby inspection providers"}</h3><p className="text-sm text-slate-600">{location}</p></div>
      <button type="button" onClick={useGps} disabled={locating} className={inspectionSecondary}>
        <FiNavigation aria-hidden /> {locating ? "Finding location…" : "Use my current location"}
      </button>
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <p className="text-sm text-slate-600">Tap the map to set or move your location pin. For a home visit, place it at the visit address.</p>
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-2">
        <label className="flex items-center gap-3 text-sm font-medium">Search radius
          <select className={inspectionInput + " max-w-24"} value={radius} onChange={(event) => setRadius(Number(event.target.value))}>
            {[5, 10, 25].map((value) => <option key={value} value={value}>{value} km</option>)}
          </select>
        </label>
        <div className="isolate overflow-hidden rounded-xl border [&_.leaflet-control-zoom_a]:!h-11 [&_.leaflet-control-zoom_a]:!w-11 [&_.leaflet-control-zoom_a]:!leading-[44px] [&_.leaflet-control-zoom_a]:focus-visible:outline-2 [&_.leaflet-control-zoom_a]:focus-visible:outline-primary-500">
          <MapContainer center={origin || target || pakistan} zoom={target || origin ? 12 : 5} scrollWheelZoom={false} className="h-64 w-full sm:h-80">
            <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
            <MapInteraction center={origin} target={target} radius={radius} onPick={onOrigin} />
            {origin && <><Circle center={origin} radius={radius * 1000} pathOptions={{ color: "#FFA602", fillOpacity: 0.09 }} interactive={false} />
              <CircleMarker center={origin} radius={7} pathOptions={{ color: "#fff", fillColor: "#050B20", fillOpacity: 1 }}><Tooltip>Your location</Tooltip></CircleMarker></>}
            {origin && target && <Polyline positions={[origin, target]} pathOptions={{ color: "#1e293b", dashArray: "6 6" }} interactive={false} />}
            {nearby.filter((item) => coords(item)).map((item) => <CircleMarker key={item.id} center={coords(item)} radius={selected?.id === item.id ? 10 : 7}
              pathOptions={{ color: "#fff", fillColor: selected?.id === item.id ? "#FFA602" : "#050B20", fillOpacity: 1 }}
              eventHandlers={{ click: (event) => {
                event.originalEvent.stopPropagation();
                setFocused(item.id);
                cards.current.get(item.id)?.scrollIntoView({ block: "nearest" });
              } }}><Tooltip>{item.name}</Tooltip></CircleMarker>)}
          </MapContainer>
        </div>
        {selected && !selectedPoint && <p className="text-xs text-slate-600">This provider has no map coordinates. Use its listed address.</p>}
      </div>
      <div className="min-w-0 space-y-3">
        {selected ? <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-sm">
          <div className="flex items-center gap-2">
            {selected.avatar ? <img src={selected.avatar} alt="" className="size-10 shrink-0 rounded-lg object-cover" /> : <FiMapPin className="shrink-0" aria-hidden />}
            <div className="min-w-0"><p className="break-words font-semibold">{selected.name}</p>
              {selected.sellerReviewCount > 0 && Number.isFinite(selected.sellerRating) && <p className="flex items-center gap-1 text-xs"><FiStar className="text-primary-500" aria-hidden /> {selected.sellerRating.toFixed(1)} · {selected.sellerReviewCount} seller reviews</p>}
            </div>
          </div>
          <p className="break-words">{[selected.address, selected.city].filter(Boolean).join(", ")}</p>
          {distance != null && <p><strong>{distance.toFixed(1)} km</strong> straight-line distance</p>}
          {origin && target && <p className="text-xs text-slate-600">{mode === "mobile" ? "Provider → Visit address pin" : "Your pin → Inspection center"} · straight-line preview</p>}
          {selected.id === provider?.id && totalPaisas != null && <p className="font-semibold">Total · {money(totalPaisas)}</p>}
          {selected.id !== provider?.id && <p className="text-xs text-slate-600">Contact details are shared after the provider accepts your booking.</p>}
          {selected.id !== provider?.id && <button type="button" className={inspectionPrimary} onClick={() => chooseProvider(selected)}>Book with this provider</button>}
        </div> : <p className="text-sm text-slate-600">No mapped providers with available appointments in this area.</p>}
        <ul className="max-h-48 space-y-2 overflow-y-auto">
          {nearby.map((item) => <li key={item.id} ref={(element) => { if (element) cards.current.set(item.id, element); else cards.current.delete(item.id); }}>
            <button type="button" aria-pressed={selected.id === item.id} onClick={() => setFocused(item.id)} className={`min-h-11 w-full break-words rounded-lg border px-3 py-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-primary-500 ${selected.id === item.id ? "border-primary-500 bg-primary-50" : "border-slate-200"}`}>
              <span className="block font-medium">{item.name}</span><span className="text-xs text-slate-600">{item.city}{origin && coords(item) ? ` · ${distanceKm(origin, coords(item)).toFixed(1)} km` : ""}</span>
            </button>
          </li>)}
        </ul>
      </div>
    </div>
  </section>;
}
