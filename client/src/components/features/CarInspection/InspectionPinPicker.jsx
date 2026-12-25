import { useEffect, useState } from "react";
import { CircleMarker, MapContainer, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { FiNavigation } from "react-icons/fi";
import { inspectionSecondary } from "./inspectionStyles";
import { pakistanCityPoints } from "../../../utils/inspectionDistance";
import "leaflet/dist/leaflet.css";

const pakistan = [30.3753, 69.3451];

function PinEvents({ point, start, onPick }) {
  const map = useMap();
  useMapEvents({ click: ({ latlng }) => onPick(latlng.lat, latlng.lng) });
  const [latitude, longitude] = point || [];
  useEffect(() => {
    if (latitude != null && longitude != null) map.setView([latitude, longitude], Math.max(map.getZoom(), 14), { animate: false });
  }, [map, latitude, longitude]);
  // Until a pin is placed, follow the city that was typed.
  useEffect(() => {
    if (start && latitude == null) map.setView(start, 12, { animate: false });
  }, [map, start, latitude]);
  return null;
}

/** Lets a provider place their business on the map instead of typing coordinates. */
export default function InspectionPinPicker({ latitude, longitude, city, onPick }) {
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState("");
  const point = Number.isFinite(latitude) && Number.isFinite(longitude) ? [latitude, longitude] : null;
  const start = pakistanCityPoints[Object.keys(pakistanCityPoints).find((name) => name.toLowerCase() === city?.trim().toLowerCase())];
  const pick = (lat, lng) => onPick(Number(lat.toFixed(6)), Number(lng.toFixed(6)));
  const locate = () => {
    setMessage("");
    if (!navigator.geolocation) return setMessage("Location is unavailable. Tap the map to place your pin.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(({ coords }) => { pick(coords.latitude, coords.longitude); setLocating(false); },
      () => { setLocating(false); setMessage("Could not get your location. Tap the map to place your pin."); }, { timeout: 10000 });
  };
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm">{point ? "Pin placed. Tap the map to move it." : "Tap the map where your business is, or use your location if you are there now."}</p>
      <button type="button" className={inspectionSecondary} disabled={locating} onClick={locate}><FiNavigation aria-hidden /> {locating ? "Finding location…" : "Use my current location"}</button>
    </div>
    {message && <p role="alert" className="text-sm text-red-700">{message}</p>}
    <div className="isolate overflow-hidden rounded-xl border">
      <MapContainer center={point || start || pakistan} zoom={point ? 14 : start ? 12 : 5} scrollWheelZoom={false} className="h-64 w-full">
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
        <PinEvents point={point} start={start} onPick={pick} />
        {point && <CircleMarker center={point} radius={9} pathOptions={{ color: "#fff", fillColor: "#FFA602", fillOpacity: 1 }} />}
      </MapContainer>
    </div>
  </div>;
}
