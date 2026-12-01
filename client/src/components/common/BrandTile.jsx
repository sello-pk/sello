import { useMemo, useState } from "react";
import { fixImageUrl, optimizeCloudinaryUrl } from "../../utils/imageUtils";

export default function BrandTile({ brand, onSelect, className = "w-[5.25rem] sm:w-24 md:w-28", count, vehicleType }) {
  const brandName = brand.name || brand.brandName || "Brand";
  const [imgFailed, setImgFailed] = useState(false);

  const optimizedImage = useMemo(() => {
    const originalImage = fixImageUrl(brand.image || brand.img);
    return optimizeCloudinaryUrl(originalImage, {
      width: 64,
      height: 64,
      crop: 'fill',
      quality: 'auto',
      format: 'auto'
    });
  }, [brand.image, brand.img]);

  return (
    <button
      type="button"
      onClick={() => onSelect(brandName)}
      className={`relative bg-white rounded-2xl p-2.5 sm:p-3 flex flex-col items-center justify-center h-28 md:h-32 shadow-sm shrink-0 cursor-pointer border border-gray-100 hover:border-primary-300 hover:shadow-md transition-shadow text-left focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 ${className}`}
      aria-label={`View ${brandName}${vehicleType ? ` ${vehicleType}` : ""} listings${count > 0 ? ` (${count})` : ""}`}
    >
      {count > 0 && (
        <span aria-hidden="true" className="absolute right-1.5 top-1.5 z-10 inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-white bg-primary-500 px-1.5 text-[10px] font-bold text-slate-950 shadow-sm">
          {count > 99 ? "99+" : count}
        </span>
      )}
      <div className="flex-1 w-full min-h-0 rounded-xl bg-gray-50 flex items-center justify-center mb-1 p-1.5 sm:p-2 overflow-hidden">
        {!imgFailed && optimizedImage ? (
          <img
            src={optimizedImage}
            alt={`${brandName} logo`}
            width={64}
            height={64}
            decoding="async"
            loading="lazy"
            draggable={false}
            className="object-contain max-w-full max-h-12 sm:max-h-14 md:max-h-16 w-auto h-auto pointer-events-none"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <span
            className="text-xl font-semibold text-gray-400 select-none"
            aria-label={`${brandName} - no logo available`}
          >
            {brandName.charAt(0).toUpperCase()}
          </span>
        )}
      </div>
      <p className="text-[11px] sm:text-xs md:text-sm font-semibold text-gray-700 text-center w-full truncate mt-0.5" aria-hidden="true">
        {brandName}
      </p>
      {vehicleType && <span className="text-[10px] leading-tight text-slate-500">{vehicleType}</span>}
    </button>
  );
}
