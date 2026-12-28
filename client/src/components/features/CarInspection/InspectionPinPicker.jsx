import { useEffect, useRef, useState } from "react";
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

/** Looks for the business address on the map. A result that is only the city is not used, because it is not the business. */
const findAddress = async (address, city, signal) => {
  const query = new URLSearchParams({ format: "jsonv2", limit: "1", countrycodes: "pk", q: [address, city, "Pakistan"].join(", ") });
  const response = await fetch(`https://nominatim.openstreetmap.org/search?${query}`, { signal });
  const [place] = response.ok ? await response.json() : [];
  const point = [Number(place?.lat), Number(place?.lon)];
  return place && Number(place.place_rank) >= 26 && point.every(Number.isFinite) ? point : null;
};

/** Finds the business from its address, or lets the provider place it. Nobody types coordinates. */
export default function InspectionPinPicker({ latitude, longitude, city, address, onPick }) {
  const send = useRef(onPick);
  useEffect(() => { send.current = onPick; });
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState("");
  const point = Number.isFinite(latitude) && Number.isFinite(longitude) ? [latitude, longitude] : null;
  const known = Boolean(point), street = address?.trim() || "", town = city?.trim() || "";
  useEffect(() => {
    if (known || street.length < 6 || town.length < 3) return;
    const search = new AbortController();
    // One search, after the person stops typing.
    const wait = setTimeout(async () => {
      try {
        const found = await findAddress(street, town, search.signal);
        if (!found || search.signal.aborted) return;
        send.current(Number(found[0].toFixed(6)), Number(found[1].toFixed(6)));
        setMessage("We found this place from your address. If it is not right, tap the map to move the pin.");
      } catch { /* The pin can still be placed by hand or skipped. */ }
    }, 1500);
    return () => { clearTimeout(wait); search.abort(); };
  }, [known, street, town]);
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
      <p className="text-sm">{point ? "Pin placed. Tap the map to move it." : "We look for your address on the map. You can also tap the map, or use your location if you are at your business now."}</p>
      <button type="button" className={inspectionSecondary} disabled={locating} onClick={locate}><FiNavigation aria-hidden /> {locating ? "Finding location…" : "Use my current location"}</button>
    </div>
    {message && <p role="status" className="text-sm font-medium text-slate-900 dark:text-white">{message}</p>}
    <div className="isolate overflow-hidden rounded-xl border">
      <MapContainer center={point || start || pakistan} zoom={point ? 14 : start ? 12 : 5} scrollWheelZoom={false} className="h-64 w-full">
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
        <PinEvents point={point} start={start} onPick={pick} />
        {point && <CircleMarker center={point} radius={9} pathOptions={{ color: "#fff", fillColor: "#FFA602", fillOpacity: 1 }} />}
      </MapContainer>
    </div>
  </div>;
}
