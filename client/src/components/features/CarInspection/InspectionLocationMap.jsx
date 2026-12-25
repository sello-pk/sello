import { useEffect, useMemo, useState } from "react";
import { Circle, CircleMarker, MapContainer, Marker, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import { FiNavigation } from "react-icons/fi";
import { inspectionSecondary } from "./inspectionStyles";
import "leaflet/dist/leaflet.css";

const pakistan = [30.3753, 69.3451];
const coords = ({ latitude, longitude } = {}) =>
  Number.isFinite(latitude) && Number.isFinite(longitude) ? [latitude, longitude] : null;
const zoomButtons = "isolate overflow-hidden rounded-2xl border border-slate-200 [&_.leaflet-control-zoom_a]:!h-11 [&_.leaflet-control-zoom_a]:!w-11 [&_.leaflet-control-zoom_a]:!leading-[44px]";
const tiles = <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />;

// The pin is built from DOM nodes, so a business name or logo address is never read as HTML.
const logoPin = ({ name, avatar }, selected, dimmed, shift) => {
  const size = selected ? 60 : 46;
  const pin = document.createElement("div");
  pin.style.cssText = `position:relative;width:${size}px;height:${size}px;border-radius:9999px;background:#fff;border:3px solid ${selected ? "#FFA602" : "#050B20"};box-shadow:0 4px 12px rgba(5,11,32,.35);${dimmed && !selected ? "opacity:.6;" : ""}`;
  const face = document.createElement("div");
  face.style.cssText = `width:100%;height:100%;border-radius:9999px;overflow:hidden;display:grid;place-items:center;font:700 ${size / 3}px sans-serif;color:#050B20;background:#FFF6E5`;
  face.textContent = (name || "?").trim().charAt(0).toUpperCase();
  if (avatar) {
    const logo = new Image();
    logo.alt = "";
    logo.style.cssText = "width:100%;height:100%;object-fit:cover;max-width:none";
    logo.onload = () => face.replaceChildren(logo);
    logo.src = avatar;
  }
  const point = document.createElement("div");
  point.style.cssText = `position:absolute;left:50%;bottom:-10px;transform:translateX(-50%);border:7px solid transparent;border-bottom:0;border-top-color:${selected ? "#FFA602" : "#050B20"}`;
  pin.append(face, point);
  return L.divIcon({ html: pin, className: "", iconSize: [size, size], iconAnchor: [size / 2 - shift, size + 8] });
};

function ProviderPin({ item, selected, dimmed, shift, onSelect }) {
  const { name, avatar } = item;
  const icon = useMemo(() => logoPin({ name, avatar }, selected, dimmed, shift), [name, avatar, selected, dimmed, shift]);
  return <Marker position={coords(item)} icon={icon} title={name} alt={name} zIndexOffset={selected ? 1000 : 0}
    eventHandlers={{ click: () => onSelect(item.id) }} />;
}

function KeepInView({ points, focus }) {
  const map = useMap();
  const area = JSON.stringify(points);
  const target = focus ? focus.join(",") : "";
  useEffect(() => {
    const all = JSON.parse(area);
    if (all.length > 1) map.fitBounds(all, { padding: [56, 56], maxZoom: 14, animate: false });
    else if (all.length) map.setView(all[0], 12, { animate: false });
  }, [area, map]);
  useEffect(() => {
    if (target) map.panInside(target.split(",").map(Number), { padding: [70, 70] });
  }, [target, map]);
  return null;
}

/** Nearby inspectors as logo pins. The list on the page and the pins share one selection. */
export function InspectionProvidersMap({ providers, origin, children, selectedId, onSelect, isBusy, className = "" }) {
  const mapped = providers.filter(coords);
  const selected = mapped.find((item) => item.id === selectedId);
  const seen = {};
  return <div className={`${zoomButtons} ${className}`} role="region" aria-label="Map of inspectors near you">
    <MapContainer center={origin || pakistan} zoom={origin ? 12 : 5} scrollWheelZoom={false} className="h-full w-full">
      {tiles}
      <KeepInView points={[...(origin ? [origin] : []), ...mapped.map(coords)]} focus={coords(selected)} />
      {origin && <CircleMarker center={origin} radius={9} pathOptions={{ color: "#fff", weight: 3, fillColor: "#2563EB", fillOpacity: 1 }}>
        <Tooltip>Your location</Tooltip></CircleMarker>}
      {mapped.map((item) => {
        const place = coords(item).map((value) => value.toFixed(4)).join();
        const shift = (seen[place] = (seen[place] ?? -1) + 1) * 40;
        return <ProviderPin key={item.id} item={item} selected={item.id === selectedId} dimmed={isBusy(item)} shift={shift} onSelect={onSelect} />;
      })}
    </MapContainer>
    {children}
  </div>;
}

function PickPlace({ origin, target, onPick }) {
  const map = useMap();
  useMapEvents({ click: ({ latlng }) => onPick([latlng.lat, latlng.lng]) });
  const points = JSON.stringify([origin, target].filter(Boolean));
  useEffect(() => {
    const all = JSON.parse(points);
    if (all.length > 1) map.fitBounds(all, { padding: [28, 28], maxZoom: 14, animate: false });
    else if (all.length) map.setView(all[0], 11, { animate: false });
  }, [points, map]);
  return null;
}

/** The customer marks the address for a home visit. */
export default function InspectionLocationMap({ provider, origin, onOrigin }) {
  const [error, setError] = useState("");
  const [locating, setLocating] = useState(false);
  const target = coords(provider);
  const useGps = () => {
    setError("");
    if (!navigator.geolocation) return setError("Location is not available. Tap the map instead.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(({ coords: place }) => {
      onOrigin([place.latitude, place.longitude]);
      setLocating(false);
    }, () => {
      setLocating(false);
      setError("We could not get your location. Tap the map instead.");
    }, { timeout: 10000 });
  };
  return <section aria-label="Map" className="min-w-0 space-y-3 rounded-xl border border-slate-200 p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">Where is the vehicle?</h3>
      <button type="button" onClick={useGps} disabled={locating} className={inspectionSecondary}>
        <FiNavigation aria-hidden /> {locating ? "Finding you…" : "Use my location"}
      </button>
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <p className="text-sm text-slate-600">Tap the map at your address. The circle shows where {provider.name} can come.</p>
    <div className={zoomButtons}>
      <MapContainer center={origin || target || pakistan} zoom={target || origin ? 11 : 5} scrollWheelZoom={false} className="h-64 w-full sm:h-80">
        {tiles}
        <PickPlace origin={origin} target={target} onPick={onOrigin} />
        {target && provider.mobileRadiusKm > 0 && <Circle center={target} radius={provider.mobileRadiusKm * 1000} pathOptions={{ color: "#FFA602", fillOpacity: 0.09 }} interactive={false} />}
        {target && <CircleMarker center={target} radius={9} pathOptions={{ color: "#fff", fillColor: "#FFA602", fillOpacity: 1 }} interactive={false} />}
        {origin && <CircleMarker center={origin} radius={9} pathOptions={{ color: "#fff", weight: 3, fillColor: "#2563EB", fillOpacity: 1 }}><Tooltip>Your address</Tooltip></CircleMarker>}
      </MapContainer>
    </div>
  </section>;
}
