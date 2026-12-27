import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useGetHomeBannersQuery } from "../../../redux/services/api";

/** Banners made in the Admin Panel. The section stays away when there are none. */
const HomeBanners = () => {
  const { data: banners = [] } = useGetHomeBannersQuery();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (banners.length < 2 || paused || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setIndex((old) => (old + 1) % banners.length), 6000);
    return () => clearInterval(timer);
  }, [banners.length, paused]);
  if (!banners.length) return null;
  const banner = banners[index % banners.length];
  const image = <img src={banner.image} alt={banner.title} className="aspect-[2/1] w-full rounded-2xl object-cover sm:aspect-[4/1]" />;
  const link = banner.linkUrl;
  return (
    <section aria-label="SELLO offers" className="mx-auto w-full max-w-7xl px-4 py-6" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      {!link ? image : link.startsWith("/") ? <Link to={link}>{image}</Link> : <a href={link} target="_blank" rel="noopener noreferrer">{image}</a>}
      {banners.length > 1 && <div className="mt-3 flex justify-center gap-1">{banners.map((item, i) =>
        <button key={item._id} type="button" aria-label={`Show banner ${i + 1}: ${item.title}`} aria-current={i === index % banners.length ? "true" : undefined} onClick={() => setIndex(i)} className="grid h-8 w-8 place-items-center"><span className={`h-2.5 w-2.5 rounded-full ${i === index % banners.length ? "bg-primary-500" : "bg-gray-400"}`} /></button>)}</div>}
    </section>
  );
};

export default HomeBanners;
