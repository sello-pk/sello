import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
} from "react";
import { images, menuLinks } from "../assets/assets";
import { Link, useNavigate, useLocation } from "react-router-dom";
import HeaderSearch from "./common/HeaderSearch";
import { FaCirclePlus, FaBars, FaXmark, FaChevronDown } from "react-icons/fa6";
import { FiSearch } from "react-icons/fi";
import { useGetMeQuery } from "../redux/services/api";
import NotificationBell from "./common/NotificationBell";
import { ROUTES } from "../routes";

const Navbar = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [showHeaderSearch, setShowHeaderSearch] = useState(false);
  const [compactHeader, setCompactHeader] = useState(false);
  useEffect(() => {
    let previous;
    const updateHeader = () => {
      const compact = window.scrollY >= 80;
      if (compact === previous) return;
      previous = compact;
      setCompactHeader(compact);
    };
    updateHeader();
    window.addEventListener("scroll", updateHeader, { passive: true });
    return () => window.removeEventListener("scroll", updateHeader);
  }, []);
  useEffect(() => {
    const openSearch = (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "k" || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      setShowHeaderSearch(true);
    };
    window.addEventListener("keydown", openSearch);
    return () => window.removeEventListener("keydown", openSearch);
  }, []);
  const [openCompanyDropdown, setOpenCompanyDropdown] = useState(false);
  const [openMoreDropdown, setOpenMoreDropdown] = useState(false);
  const [openAuctionsDropdown, setOpenAuctionsDropdown] = useState(false);
  const [openMobileAuctionsDropdown, setOpenMobileAuctionsDropdown] =
    useState(false);
  const [openMobileCompanyDropdown, setOpenMobileCompanyDropdown] =
    useState(false);
  const [openMobileMoreDropdown, setOpenMobileMoreDropdown] = useState(false);
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);
  const backdropRef = useRef(null);
  const drawerRef = useRef(null);
  const gsapModRef = useRef(null);
  const gsapLoadRef = useRef(null);
  const linkRefs = useRef([]);
  const companyDropdownRef = useRef(null);
  const moreDropdownRef = useRef(null);
  const auctionsDropdownRef = useRef(null);

  // Track token in state so skip option re-evaluates when token changes
  const [token, setToken] = useState(() => localStorage.getItem("token"));

  // Get user from localStorage as fallback
  const getCachedUser = () => {
    try {
      const storedUser = localStorage.getItem("user");
      if (storedUser) {
        return JSON.parse(storedUser);
      }
    } catch (e) {
      // Error parsing cached user - silent fail
      console.error(e);
    }
    return null;
  };

  // Only fetch if token exists
  const { data: currentUser, isLoading } = useGetMeQuery(undefined, {
    skip: !token,
  });

  // Use cached user as fallback while loading or if query is skipped
  const cachedUser = getCachedUser();
  const user = currentUser || cachedUser;

  useEffect(() => {
    setAvatarLoadFailed(false);
  }, [user?.avatar, user?.name, user?.email]);

  // Update token state when localStorage changes (after login)
  useEffect(() => {
    const handleStorageChange = (e) => {
      if (e.key === "token") {
        setToken(e.newValue);
      }
    };

    window.addEventListener("storage", handleStorageChange);

    return () => {
      window.removeEventListener("storage", handleStorageChange);
    };
  }, []);

  const handleClickOutside = useCallback(
    (event) => {
      // Close company dropdown
      if (
        openCompanyDropdown &&
        companyDropdownRef.current &&
        !companyDropdownRef.current.contains(event.target)
      ) {
        setOpenCompanyDropdown(false);
      }

      // Close more dropdown
      if (
        openMoreDropdown &&
        moreDropdownRef.current &&
        !moreDropdownRef.current.contains(event.target)
      ) {
        setOpenMoreDropdown(false);
      }

      // Close auctions dropdown
      if (
        openAuctionsDropdown &&
        auctionsDropdownRef.current &&
        !auctionsDropdownRef.current.contains(event.target)
      ) {
        setOpenAuctionsDropdown(false);
      }
    },
    [
      openCompanyDropdown,
      openMoreDropdown,
      openAuctionsDropdown,
    ],
  );

  useEffect(() => {
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [handleClickOutside]);

  const isPathMatch = (path) =>
    path === "/"
      ? location.pathname === "/"
      : location.pathname === path || location.pathname.startsWith(`${path}/`);

  const isActive = (path) => location.pathname === path;
  const companyLinks = [
    { path: "/about", name: "About Us" },
    { path: "/contact", name: "Contact Us" },
    { path: "/blog", name: "Blog" },
    { path: "/help/faqs", name: "FAQs" },
  ];
  const moreLinks = [
    { path: ROUTES.carCompare, name: "Car Compare" },
    { path: "/vehicle-verification", name: "Vehicle Verification" },
    { path: "/car-inspection", name: "Vehicle Inspection" },
    { path: "/driving-licence", name: "Driving License" },
    { path: "/fuel-prices", name: "Fuel Prices" },
    { path: "/car-loan-calculator", name: "Car Loan Calculator" },
    { path: "/car-insurance", name: "Car Insurance" },
  ];
  const publicAuctionLinks = [
    { path: "/auctions", name: "All Auctions" },
    { path: "/auctions/live", name: "Live Now" },
    { path: "/auctions/schedule", name: "Auction Schedule" },
    { path: "/auctions/trust-legal", name: "Trust & Legal" },
  ];
  const userAuctionLinks = [
    { path: "/auctions/watchlist", name: "My Watchlist" },
    { path: "/auctions/transactions", name: "My Transactions" },
  ];
  const primaryDesktopLinks = menuLinks.filter(
    (link) =>
      ![
        "About Us",
        "Contact Us",
        "Live Auctions",
        "Blog",
        "Vehicle Verification",
      ].includes(link.name),
  );
  // Mobile order: Home, Listings, AI Estimator, Live Auctions, Company, More
  const mobilePrimaryLinks = menuLinks.filter(
    (link) =>
      ![
        "About Us",
        "Contact Us",
        "Live Auctions",
        "Blog",
        "Vehicle Verification",
      ].includes(link.name),
  );
  const isCompanyActive = companyLinks.some((link) => isPathMatch(link.path));
  const isMoreActive = moreLinks.some((link) => isPathMatch(link.path));
  const isAuctionsActive = location.pathname.startsWith("/auctions");

  const resetMobileDropdowns = () => {
    setOpenMobileAuctionsDropdown(false);
    setOpenMobileCompanyDropdown(false);
    setOpenMobileMoreDropdown(false);
  };

  /** Dynamic import keeps GSAP off the initial bundle / critical path until menu use. */
  const ensureGsap = useCallback(() => {
    if (gsapModRef.current) return Promise.resolve(gsapModRef.current);
    if (!gsapLoadRef.current) {
      gsapLoadRef.current = import("gsap").then((m) => {
        const g = m.default;
        gsapModRef.current = g;
        return g;
      });
    }
    return gsapLoadRef.current;
  }, []);

  const openDrawer = () => {
    resetMobileDropdowns();
    setOpen(true);
    ensureGsap().then((gsap) => {
      requestAnimationFrame(() => {
        gsap.fromTo(
          backdropRef.current,
          { opacity: 0 },
          { opacity: 1, duration: 0.35, ease: "power2.out" },
        );
        gsap.fromTo(
          drawerRef.current,
          { xPercent: 100 },
          {
            xPercent: 0,
            duration: 0.55,
            ease: "power4.out",
            // Clear transform so overflow-y scroll works reliably on mobile
            onComplete: () => {
              gsap.set(drawerRef.current, { clearProps: "transform" });
            },
          },
        );
        const animatedLinks = linkRefs.current.filter(Boolean);
        if (animatedLinks.length) {
          gsap.fromTo(
            animatedLinks,
            { y: 16, opacity: 0 },
            {
              y: 0,
              opacity: 1,
              duration: 0.35,
              ease: "power3.out",
              stagger: 0.06,
              delay: 0.16,
              onComplete: () => {
                gsap.set(animatedLinks, { clearProps: "opacity,transform" });
              },
            },
          );
        }
      });
    });
  };

  const closeDrawer = () => {
    const gsapLib = gsapModRef.current;
    if (!gsapLib) {
      resetMobileDropdowns();
      setOpen(false);
      return;
    }
    const animatedLinks = linkRefs.current.filter(Boolean);
    if (animatedLinks.length) {
      gsapLib.to(animatedLinks, {
        y: 12,
        opacity: 0,
        duration: 0.25,
        ease: "power2.in",
        stagger: { each: 0.04, from: "end" },
      });
    }
    gsapLib.to(backdropRef.current, {
      opacity: 0,
      duration: 0.32,
      ease: "power2.in",
    });
    gsapLib.to(drawerRef.current, {
      xPercent: 100,
      duration: 0.45,
      ease: "power4.inOut",
      onComplete: () => {
        resetMobileDropdowns();
        setOpen(false);
      },
    });
  };

  const avatarFallback = useMemo(() => {
    if (!user) return images.avatarIcon;
    if (user.avatar && !avatarLoadFailed) return user.avatar;
    const name = user.name || user.email || "User";
    return `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}`;
  }, [avatarLoadFailed, user]);

  // Use the listings header style site-wide for visual consistency.
  const isListingsTheme = true;
  return (
    <>
      {/* Reserve the expanded height so shrinking the bar does not move the page. */}
      <div className="pointer-events-none sticky top-0 z-50 h-[57px] sm:h-[61px] md:h-[65px] lg:h-[69px]">
      <nav
        data-compact={compactHeader}
        aria-label="Main navigation"
        className={`sello-site-nav pointer-events-auto w-full border-b backdrop-blur-md transition-shadow duration-200 motion-reduce:transition-none ${compactHeader ? "shadow-sm" : ""} ${
          isListingsTheme
            ? "bg-white/95 text-gray-700 border-gray-200"
            : "bg-primary-500 text-white border-primary-400"
        }`}
      >
        <div className={`max-w-8xl mx-auto flex w-full min-w-0 items-center justify-between px-3 transition-[height] duration-200 ease-out motion-reduce:transition-none sm:px-4 md:px-6 xl:px-8 ${compactHeader ? "h-[50px] md:h-14" : "h-14 sm:h-[60px] md:h-16 lg:h-[68px]"}`}>
          <div className="flex items-center min-w-0 gap-4 xl:gap-6">
            {/* Logo */}
            <Link to="/" className="cursor-pointer flex-shrink-0">
              <img
                className={`w-auto transition-[height] duration-200 ease-out motion-reduce:transition-none ${compactHeader ? "h-[34px] sm:h-[38px] md:h-10 lg:h-11" : "h-9 sm:h-10 md:h-11 lg:h-12"}`}
                src={images.logo}
                width="120"
                height="48"
                decoding="async"
                alt="Sello logo"
              />
            </Link>
          </div>

          {/* Desktop Links (Centered) */}
          <div className="hidden lg:flex flex-1 items-center justify-center px-2 xl:px-4">
            <div
              className={`flex items-center gap-1 xl:gap-4 text-sm xl:text-base ${
                isListingsTheme ? "text-gray-600" : "text-white"
              }`}
            >
              {primaryDesktopLinks.map((link, index) => (
                <Link
                  key={index}
                  to={link.path}
                  className={`px-2 py-1 rounded-md transition-colors duration-200 whitespace-nowrap ${
                    isPathMatch(link.path)
                      ? "text-primary-500 font-semibold bg-primary-50"
                      : "hover:text-primary-500"
                  }`}
                >
                  {link.name}
                </Link>
              ))}

              <div
                ref={auctionsDropdownRef}
                className="relative"
                onMouseEnter={() => setOpenAuctionsDropdown(true)}
                onMouseLeave={() => setOpenAuctionsDropdown(false)}
              >
                <button
                  type="button"
                  onClick={() => setOpenAuctionsDropdown((prev) => !prev)}
                  aria-expanded={openAuctionsDropdown}
                  aria-haspopup="true"
                  className={`px-2 py-1 rounded-md transition-colors duration-200 whitespace-nowrap inline-flex items-center gap-2 ${
                    isAuctionsActive
                      ? "text-primary-500 font-semibold bg-primary-50"
                      : "hover:text-primary-500"
                  }`}
                >
                  Live Auctions
                  <FaChevronDown
                    size={12}
                    className={`transition-transform duration-200 ${
                      openAuctionsDropdown ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {openAuctionsDropdown && (
                  <div
                    className="absolute top-full left-0 pt-2 z-[100]"
                    role="menu"
                  >
                    <div className="w-64 sm:w-72 rounded-xl border border-gray-200 bg-white shadow-lg text-gray-700 py-2">
                      {publicAuctionLinks.map((link) => (
                        <Link
                          key={link.path}
                          to={link.path}
                          onClick={() => setOpenAuctionsDropdown(false)}
                          role="menuitem"
                          className={`block px-4 sm:px-5 py-2.5 sm:py-3 text-sm sm:text-base transition-colors touch-manipulation ${
                            isPathMatch(link.path)
                              ? "text-primary-500 font-semibold bg-primary-50"
                              : "hover:bg-gray-50"
                          }`}
                        >
                          {link.name}
                        </Link>
                      ))}
                      {token && (
                        <>
                          <div className="my-2 border-t border-gray-200" />
                          {userAuctionLinks.map((link) => (
                            <Link
                              key={link.path}
                              to={link.path}
                              onClick={() => setOpenAuctionsDropdown(false)}
                              role="menuitem"
                              className={`block px-4 sm:px-5 py-2.5 sm:py-3 text-sm sm:text-base transition-colors touch-manipulation ${
                                isPathMatch(link.path)
                                  ? "text-primary-500 font-semibold bg-primary-50"
                                  : "hover:bg-gray-50"
                              }`}
                            >
                              {link.name}
                            </Link>
                          ))}
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div
                ref={companyDropdownRef}
                className="relative"
                onMouseEnter={() => setOpenCompanyDropdown(true)}
                onMouseLeave={() => setOpenCompanyDropdown(false)}
              >
                <button
                  type="button"
                  onClick={() => setOpenCompanyDropdown((prev) => !prev)}
                  aria-expanded={openCompanyDropdown}
                  aria-haspopup="true"
                  className={`px-2 py-1 rounded-md transition-colors duration-200 whitespace-nowrap inline-flex items-center gap-2 ${
                    isCompanyActive
                      ? "text-primary-500 font-semibold bg-primary-50"
                      : "hover:text-primary-500"
                  }`}
                >
                  Company
                  <FaChevronDown
                    size={12}
                    className={`transition-transform duration-200 ${
                      openCompanyDropdown ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {openCompanyDropdown && (
                  <div
                    className="absolute top-full left-0 pt-2 z-[100]"
                    role="menu"
                  >
                    <div className="w-56 rounded-xl border border-gray-200 bg-white shadow-lg text-gray-700 py-2">
                      {companyLinks.slice(0, 3).map((link) => (
                        <Link
                          key={link.path}
                          to={link.path}
                          onClick={() => setOpenCompanyDropdown(false)}
                          role="menuitem"
                          className={`block px-5 py-2.5 text-base transition-colors ${
                            isPathMatch(link.path)
                              ? "text-primary-500 font-semibold bg-primary-50"
                              : "hover:bg-gray-50"
                          }`}
                        >
                          {link.name}
                        </Link>
                      ))}
                      <div className="my-2 border-t border-gray-200" />
                      <Link
                        to={companyLinks[3].path}
                        onClick={() => setOpenCompanyDropdown(false)}
                        role="menuitem"
                        className={`block px-5 py-2.5 text-base transition-colors ${
                          isPathMatch(companyLinks[3].path)
                            ? "text-primary-500 font-semibold bg-primary-50"
                            : "hover:bg-gray-50"
                        }`}
                      >
                        {companyLinks[3].name}
                      </Link>
                    </div>
                  </div>
                )}
              </div>

              <div
                ref={moreDropdownRef}
                className="relative"
                onMouseEnter={() => setOpenMoreDropdown(true)}
                onMouseLeave={() => setOpenMoreDropdown(false)}
              >
                <button
                  type="button"
                  onClick={() => setOpenMoreDropdown((prev) => !prev)}
                  aria-expanded={openMoreDropdown}
                  aria-haspopup="true"
                  className={`px-2 py-1 rounded-md transition-colors duration-200 whitespace-nowrap inline-flex items-center gap-2 ${
                    isMoreActive
                      ? "text-primary-500 font-semibold bg-primary-50"
                      : "hover:text-primary-500"
                  }`}
                >
                  More
                  <FaChevronDown
                    size={12}
                    className={`transition-transform duration-200 ${
                      openMoreDropdown ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {openMoreDropdown && (
                  <div
                    className="absolute top-full left-0 pt-2 z-[100]"
                    role="menu"
                  >
                    <div className="w-64 rounded-xl border border-gray-200 bg-white shadow-lg text-gray-700 py-2">
                      {moreLinks.map((link) => (
                        <Link
                          key={link.path}
                          to={link.path}
                          onClick={() => setOpenMoreDropdown(false)}
                          role="menuitem"
                          className={`block px-5 py-2.5 text-base transition-colors ${
                            isPathMatch(link.path)
                              ? "text-primary-500 font-semibold bg-primary-50"
                              : "hover:bg-gray-50"
                          }`}
                        >
                          {link.name}
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* User Avatar / Login + Actions */}
          <div className={`sello-auth-slot flex shrink-0 items-center gap-2 transition-[gap] duration-200 motion-reduce:transition-none ${compactHeader ? "sm:gap-2 xl:gap-3" : "sm:gap-3 xl:gap-5"}`}>
            <button type="button" aria-label="Open search" aria-haspopup="dialog" onClick={() => setShowHeaderSearch(true)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary-500 bg-white text-primary-500 hover:bg-primary-50 focus-visible:ring-2 focus-visible:ring-primary-500">
              <FiSearch size={17} aria-hidden="true" />
            </button>

            {/* Create Post Button (Desktop) */}
            <button
              type="button"
              onClick={() => navigate("/create-post")}
              className={`hidden sm:flex min-h-9 gap-1.5 sm:gap-2 items-center text-xs sm:text-sm rounded-lg border transition-[padding,background-color] duration-200 motion-reduce:transition-none ${compactHeader ? "px-2.5 py-1.5" : "px-3 py-2"} ${
                isListingsTheme
                  ? "text-primary-500 border-primary-500 hover:bg-primary-50"
                  : "text-white border-white/70 hover:bg-white/20"
              }`}
              title="Create Post"
              aria-label="Sell your car — create a listing"
            >
              <FaCirclePlus className="text-sm sm:text-base" />
              <span className="hidden md:inline">Sell Your Car</span>
            </button>

            {isLoading && token ? (
              <div
                className="flex items-center gap-2 sm:gap-3 lg:gap-4"
                aria-hidden="true"
              >
                <div className="h-8 w-8 sm:h-10 sm:w-10 md:h-11 md:h-11 shrink-0 rounded-full border-2 border-gray-200 bg-gray-100 animate-pulse" />
              </div>
            ) : !isLoading && user ? (
              <div className="flex items-center gap-2 sm:gap-3 lg:gap-4">
                {/* Dashboard Links */}
                {user.role === "admin" && (
                  <Link
                    to="/admin/dashboard"
                    className="hidden md:block text-xs px-2.5 py-1 bg-primary-500 rounded-md hover:opacity-90 text-white transition-colors"
                  >
                    Admin
                  </Link>
                )}
                {user?.role === "dealer" && user?.dealerInfo?.verified && (
                  <Link
                    to="/dealer/dashboard"
                    className="hidden md:block text-xs px-2.5 py-1 bg-primary-500 rounded-md hover:opacity-90 text-white transition-colors"
                  >
                    Dealer
                  </Link>
                )}
                {user?.role === "dealer" && !user?.dealerInfo?.verified && (
                  <Link
                    to="/seller/dashboard"
                    className="hidden md:block text-xs px-2.5 py-1 bg-primary-500 rounded-md hover:opacity-90 text-white transition-colors"
                  >
                    Dashboard
                  </Link>
                )}

                {/* Notification Bell */}
                <NotificationBell />

                {/* Avatar */}
                <div
                  onClick={() => navigate("/profile")}
                  className="cursor-pointer w-8 h-8 sm:w-10 sm:h-10 md:w-11 md:h-11 rounded-full overflow-hidden border-2 border-white/80 shadow-sm flex-shrink-0"
                  title="Profile"
                >
                  <img
                    src={avatarFallback}
                    alt="User Avatar"
                    width={44}
                    height={44}
                    decoding="async"
                    className="w-full h-full object-cover"
                    onError={() => setAvatarLoadFailed(true)}
                  />
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => navigate("/login")}
                  className={`min-h-9 bg-primary-500 rounded-lg text-gray-950 font-bold text-xs sm:text-sm hover:opacity-90 transition-[padding,opacity] duration-200 motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 ${compactHeader ? "px-3 py-1.5" : "px-3 py-2 md:px-4"}`}
                >
                  Login
                </button>
              </div>
            )}

            {/* Mobile Menu */}
            <button
              onClick={openDrawer}
              title="Menu"
              aria-label="Open navigation menu"
              className={`lg:hidden w-9 h-9 rounded-full border flex items-center justify-center ${
                isListingsTheme
                  ? "text-gray-600 border-gray-300 bg-white"
                  : "text-white border-white/70"
              }`}
            >
              <FaBars size={20} className="sm:hidden" />
              <FaBars size={24} className="hidden sm:block" />
            </button>
          </div>
        </div>
      </nav>
      </div>

      {/* Mobile Drawer */}
      {open && (
        <div className="fixed inset-0 w-full h-full z-50 lg:hidden">
          <div
            ref={backdropRef}
            onClick={closeDrawer}
            className="absolute inset-0 bg-black/45"
          />
          <div
            ref={drawerRef}
            className="absolute inset-0 flex flex-col text-black bg-white shadow-xl"
          >
            <div className="flex-shrink-0 px-4 sm:px-6 pt-4 sm:pt-6 pb-3">
              <div className="flex justify-end text-2xl sm:text-3xl mb-3 sm:mb-4">
                <button
                  onClick={closeDrawer}
                  aria-label="Close navigation menu"
                  className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
                >
                  <FaXmark />
                </button>
              </div>
              <button type="button" aria-haspopup="dialog" className="flex w-full items-center gap-2 rounded-lg border border-slate-300 px-4 py-3 text-left text-sm font-semibold" onClick={() => { closeDrawer(); setShowHeaderSearch(true); }}>
                <FiSearch aria-hidden="true" /> Search listings
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 pb-8 [-webkit-overflow-scrolling:touch]">
              <div className="flex flex-col gap-1 text-base sm:text-lg">
                {mobilePrimaryLinks.map((link, index) => (
                  <Link
                    key={link.path}
                    to={link.path}
                    ref={(el) => {
                      linkRefs.current[index] = el;
                    }}
                    onClick={closeDrawer}
                    className={`rounded-md px-2 py-2.5 ${
                      isActive(link.path)
                        ? "font-bold text-black bg-gray-50"
                        : "text-black"
                    }`}
                  >
                    {link.name}
                  </Link>
                ))}

                {/* Live Auctions Dropdown (mobile) */}
                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMobileAuctionsDropdown((prev) => !prev);
                      setOpenMobileCompanyDropdown(false);
                      setOpenMobileMoreDropdown(false);
                    }}
                    aria-expanded={openMobileAuctionsDropdown}
                    aria-haspopup="true"
                    className={`w-full inline-flex items-center justify-between rounded-md px-2 py-2.5 transition-colors duration-200 ${
                      isAuctionsActive
                        ? "text-primary-500 font-semibold bg-primary-50"
                        : "text-black"
                    }`}
                  >
                    <span>Live Auctions</span>
                    <FaChevronDown
                      size={14}
                      className={`transition-transform duration-200 ${
                        openMobileAuctionsDropdown ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  {openMobileAuctionsDropdown && (
                    <div className="mt-1 rounded-xl border border-gray-200 bg-white shadow-sm py-2">
                      {publicAuctionLinks.map((link) => (
                        <Link
                          key={link.path}
                          to={link.path}
                          onClick={closeDrawer}
                          role="menuitem"
                          className={`block px-4 py-2.5 text-base transition-colors ${
                            isPathMatch(link.path)
                              ? "text-primary-500 font-semibold bg-primary-50"
                              : "hover:bg-gray-50"
                          }`}
                        >
                          {link.name}
                        </Link>
                      ))}

                      {token && (
                        <>
                          <div className="my-2 border-t border-gray-200" />
                          {userAuctionLinks.map((link) => (
                            <Link
                              key={link.path}
                              to={link.path}
                              onClick={closeDrawer}
                              role="menuitem"
                              className={`block px-4 py-2.5 text-base transition-colors ${
                                isPathMatch(link.path)
                                  ? "text-primary-500 font-semibold bg-primary-50"
                                  : "hover:bg-gray-50"
                              }`}
                            >
                              {link.name}
                            </Link>
                          ))}
                        </>
                      )}
                    </div>
                  )}
                </div>

                {/* Company Dropdown (mobile) */}
                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMobileCompanyDropdown((prev) => !prev);
                      setOpenMobileMoreDropdown(false);
                      setOpenMobileAuctionsDropdown(false);
                    }}
                    aria-expanded={openMobileCompanyDropdown}
                    aria-haspopup="true"
                    className={`w-full inline-flex items-center justify-between rounded-md px-2 py-2.5 transition-colors duration-200 ${
                      isCompanyActive
                        ? "text-primary-500 font-semibold bg-primary-50"
                        : "text-black"
                    }`}
                  >
                    <span>Company</span>
                    <FaChevronDown
                      size={14}
                      className={`transition-transform duration-200 ${
                        openMobileCompanyDropdown ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {openMobileCompanyDropdown && (
                    <div className="mt-1 rounded-xl border border-gray-200 bg-white shadow-sm py-2">
                      {companyLinks.map((link) => (
                        <Link
                          key={link.path}
                          to={link.path}
                          onClick={closeDrawer}
                          role="menuitem"
                          className={`block px-4 py-2.5 text-base transition-colors ${
                            isPathMatch(link.path)
                              ? "text-primary-500 font-semibold bg-primary-50"
                              : "hover:bg-gray-50"
                          }`}
                        >
                          {link.name}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>

                {/* More Dropdown (mobile) — Vehicle Verification + Driving License */}
                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMobileMoreDropdown((prev) => !prev);
                      setOpenMobileCompanyDropdown(false);
                      setOpenMobileAuctionsDropdown(false);
                    }}
                    aria-expanded={openMobileMoreDropdown}
                    aria-haspopup="true"
                    className={`w-full inline-flex items-center justify-between rounded-md px-2 py-2.5 transition-colors duration-200 ${
                      isMoreActive
                        ? "text-primary-500 font-semibold bg-primary-50"
                        : "text-black"
                    }`}
                  >
                    <span>More</span>
                    <FaChevronDown
                      size={14}
                      className={`transition-transform duration-200 ${
                        openMobileMoreDropdown ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {openMobileMoreDropdown && (
                    <div className="mt-1 rounded-xl border border-gray-200 bg-white shadow-sm py-2">
                      {moreLinks.map((link) => (
                        <Link
                          key={link.path}
                          to={link.path}
                          onClick={closeDrawer}
                          role="menuitem"
                          className={`block px-4 py-2.5 text-base transition-colors ${
                            isPathMatch(link.path)
                              ? "text-primary-500 font-semibold bg-primary-50"
                              : "hover:bg-gray-50"
                          }`}
                        >
                          {link.name}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    closeDrawer();
                    navigate("/create-post");
                  }}
                  className="mt-4 flex items-center gap-2 text-black text-base sm:text-lg px-2 py-2.5"
                >
                  <FaCirclePlus />
                  Create Post
                </button>

                {!isLoading && user?.role === "admin" && (
                  <Link
                    to="/admin/dashboard"
                    onClick={closeDrawer}
                    className="mt-2 flex items-center gap-2 text-primary-500 border-t border-primary-300 pt-4 text-base sm:text-lg px-2"
                  >
                    <span>Admin Panel</span>
                  </Link>
                )}
                {!isLoading &&
                  user?.role === "dealer" &&
                  user?.dealerInfo?.verified && (
                    <Link
                      to="/dealer/dashboard"
                      onClick={closeDrawer}
                      className="mt-2 flex items-center gap-2 text-primary-500 border-t border-primary-300 pt-4 text-base sm:text-lg px-2"
                    >
                      <span>Dealer Dashboard</span>
                    </Link>
                  )}
                {!isLoading &&
                  user?.role === "dealer" &&
                  !user?.dealerInfo?.verified && (
                    <Link
                      to="/seller/dashboard"
                      onClick={closeDrawer}
                      className="mt-2 flex items-center gap-2 text-primary-500 border-t border-primary-300 pt-4 text-base sm:text-lg px-2"
                    >
                      <span>My Dashboard</span>
                    </Link>
                  )}
              </div>
            </div>
          </div>
        </div>
      )}
      {showHeaderSearch && <HeaderSearch onClose={() => setShowHeaderSearch(false)} />}
    </>
  );
};

export default Navbar;
