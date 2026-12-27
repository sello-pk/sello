import { businessMembershipApi } from "../../../redux/services/businessMembershipApi";
import { useState, useRef, useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  FiActivity, FiAward, FiBarChart2, FiBell, FiBriefcase, FiCreditCard, FiEye, FiFileText, FiGrid, FiImage, FiInbox, FiLayout, FiList, FiLogOut, FiMenu,
  FiMessageSquare, FiMoon, FiSettings, FiSliders, FiStar, FiSun, FiTag, FiTool, FiTrash2, FiTrendingUp, FiUsers, FiX,
} from "react-icons/fi";
import { images } from "../../../assets/assets";
import { useGetMeQuery, useLogoutMutation } from "../../../redux/services/api";
import { canAccessMenu, hasRolePermission } from "../../../utils/roleAccess";
import { clearAuthSession } from "../../../utils/tokenManager.js";
import ErrorBoundary from "../../common/ErrorBoundary";
import KeyboardShortcuts from "./KeyboardShortcuts";
import { useTheme } from "../../../contexts/ThemeContext";

const AdminLayout = ({ children }) => {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isRouteChanging, setIsRouteChanging] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { toggleTheme, isDark } = useTheme();
  const token = localStorage.getItem("token");
  const {
    data: user,
  } = useGetMeQuery(undefined, { skip: !token });
  const { data: pendingApplications } = businessMembershipApi.useAdminBusinessPendingCountQuery(undefined, {
    skip: !hasRolePermission(user, "viewDealers"), skipPollingIfUnfocused: true, pollingInterval: 15000, refetchOnMountOrArgChange: true,
  });
  const [logout] = useLogoutMutation();
  const sidebarNavRef = useRef(null);
  const mainContentRef = useRef(null);
  const prevPathRef = useRef(location.pathname);

  // Preserve sidebar scroll position on mount
  useEffect(() => {
    const savedScrollPosition = sessionStorage.getItem("sidebarScrollPosition");
    if (savedScrollPosition && sidebarNavRef.current) {
      // Use setTimeout to ensure DOM is ready
      setTimeout(() => {
        if (sidebarNavRef.current) {
          sidebarNavRef.current.scrollTop = parseInt(savedScrollPosition, 10);
        }
      }, 0);
    }
  }, []); // Only run on mount

  // Save sidebar scroll position and scroll main content to top on navigation
  const handleSidebarLinkClick = () => {
    if (sidebarNavRef.current) {
      sessionStorage.setItem(
        "sidebarScrollPosition",
        sidebarNavRef.current.scrollTop.toString(),
      );
    }
  };

  // Track route changes and handle transitions
  useEffect(() => {
    if (prevPathRef.current !== location.pathname) {
      setIsRouteChanging(true);
      if (mainContentRef.current) {
        mainContentRef.current.scrollTop = 0;
      }
      // Short delay to show transition
      const timer = setTimeout(() => {
        setIsRouteChanging(false);
        prevPathRef.current = location.pathname;
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [location.pathname]);

  // Each group is shown only when the role can open at least one page in it.
  const menuGroups = [
    { title: "Overview", items: [
      { path: "/admin/dashboard", icon: FiLayout, label: "Dashboard" },
      { path: "/admin/analytics", icon: FiBarChart2, label: "Reports" },
      { path: "/admin/activity-log", icon: FiActivity, label: "Activity Log" },
    ] },
    { title: "Marketplace", items: [
      { path: "/admin/listings", icon: FiList, label: "Listings" },
      { path: "/admin/dealers", icon: FiBriefcase, label: "Dealers" },
      { path: "/admin/categories", icon: FiGrid, label: "Categories" },
      { path: "/admin/auctions", icon: FiAward, label: "Auctions" },
      { path: "/admin/auction-financial-settings", icon: FiSliders, label: "Fees & Charges" },
      { path: "/admin/inspection-marketplace", icon: FiTool, label: "Vehicle Inspections" },
      { path: "/admin/valuations", icon: FiTrendingUp, label: "Price Estimator" },
    ] },
    { title: "Money", items: [
      { path: "/admin/payments", icon: FiCreditCard, label: "Payments" },
    ] },
    { title: "Customer Support & Communication", items: [
      { path: "/admin/customer-requests", icon: FiInbox, label: "Customer Requests" },
      { path: "/admin/support-chat", icon: FiMessageSquare, label: "Live Chat" },
      { path: "/admin/chat-monitoring", icon: FiEye, label: "Chat Monitoring" },
    ] },
    { title: "Customers", items: [
      { path: "/admin/users", icon: FiUsers, label: "Users" },
      { path: "/admin/testimonials", icon: FiStar, label: "Reviews & Testimonials" },
      { path: "/admin/account-deletion-requests", icon: FiTrash2, label: "Account Deletion" },
    ] },
    { title: "Content", items: [
      { path: "/admin/blogs", icon: FiFileText, label: "Blog" },
      { path: "/admin/banners", icon: FiImage, label: "Banners" },
      { path: "/admin/promotions", icon: FiTag, label: "Promotions" },
      { path: "/admin/notifications", icon: FiBell, label: "Notifications" },
    ] },
    { title: "System", items: [
      { path: "/admin/settings", icon: FiSettings, label: "Settings & Staff" },
    ] },
  ];

  // Filter menu items based on user's role
  // Super Admin sees all, team members see only their allowed tabs.
  // Never fall back to showing all menu items on loading/error.
  const menu = menuGroups.map((group) => ({ ...group, items: group.items.filter((item) => canAccessMenu(user, item.path)) })).filter((group) => group.items.length);

  // On a phone every table row becomes a card. The column name comes from the table heading.
  useEffect(() => {
    const box = mainContentRef.current;
    if (!box) return undefined;
    const name = () => box.querySelectorAll("table").forEach((table) => {
      const heads = [...table.querySelectorAll("thead tr:last-child th")].map((cell) => cell.textContent.trim());
      if (!heads.length) return;
      table.dataset.cards = "";
      // Cards are drawn without table layout, so the meaning for screen readers is written down.
      for (const [part, role] of [["thead, tbody", "rowgroup"], ["tr", "row"], ["th", "columnheader"], ["td", "cell"]]) table.querySelectorAll(part).forEach((node) => node.hasAttribute("role") || node.setAttribute("role", role));
      if (!table.hasAttribute("role")) table.setAttribute("role", "table");
      table.querySelectorAll("tbody > tr").forEach((row) => [...row.children].forEach((cell, index) => {
        const label = cell.colSpan > 1 ? "" : heads[index] || "";
        if (cell.dataset.label !== label) cell.dataset.label = label;
      }));
    });
    name();
    const watch = new MutationObserver(name);
    watch.observe(box, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, []);

  const handleLogout = async () => {
    try {
      await logout().unwrap();
      clearAuthSession();
      navigate("/login");
    } catch (error) {
      if (import.meta.env.DEV) {
        console.error("Logout error:", error);
      }
      clearAuthSession();
      navigate("/login");
    }
  };

  return (
    <div className="admin-theme flex h-dvh overflow-hidden bg-gray-100 dark:bg-[#0B1736] relative">
      {/* Mobile Menu Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black bg-opacity-50 z-40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar - fixed height, never shrinks; only main content scrolls */}
      <aside
        className={`${sidebarOpen ? "w-64" : "w-20"} ${
          mobileMenuOpen
            ? "translate-x-0"
            : "-translate-x-full lg:translate-x-0"
        } fixed lg:static h-dvh lg:h-full flex-shrink-0 bg-[#0B1736] text-white transition-all duration-300 flex flex-col z-50`}
      >
        {/* Logo - Primary Orange Header */}
        <div className="bg-primary-500 px-4 py-2 flex items-center justify-between">
          {sidebarOpen && (
            <Link
              to="/"
              className="flex items-center justify-center gap-1 h-full w-full cursor-pointer hover:opacity-90 transition-opacity"
              aria-label="Go to Home Page"
            >
              <img
                src={images.logo}
                alt="Sello logo"
                className="w-24 h-24 scale-150 object-contain"
              />
            </Link>
          )}
          <button
            aria-label={mobileMenuOpen ? "Close menu" : sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
            onClick={() => mobileMenuOpen ? setMobileMenuOpen(false) : setSidebarOpen(!sidebarOpen)}
            className="grid min-h-11 min-w-11 place-items-center rounded-lg text-[#0B1736] hover:opacity-90"
          >
            {sidebarOpen ? <FiX size={20} /> : <FiMenu size={20} />}
          </button>
        </div>

        {/* Menu Items */}
        <nav
          ref={sidebarNavRef}
          className="flex-1 overflow-y-auto py-4 scrollbar touch-pan-y"
        >
          {menu.map((group) => (
            <section key={group.title} aria-label={group.title} className="mb-2">
              {sidebarOpen && <h2 className="px-4 pb-1 pt-3 text-xs font-semibold text-gray-300">{group.title}</h2>}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = location.pathname === item.path || location.pathname.startsWith(`${item.path}/`)
                  || (item.path === "/admin/blogs" && location.pathname.startsWith("/admin/blog"));
                return (
                  <Link key={item.path} to={item.path} onClick={() => { handleSidebarLinkClick(); setMobileMenuOpen(false); }}
                    aria-current={active ? "page" : undefined} title={sidebarOpen ? undefined : item.label} aria-label={sidebarOpen ? undefined : item.label}
                    className={`mx-2 flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${active ? "bg-primary-500 text-[#0B1736]" : "text-gray-100 hover:bg-white/10"}`}>
                    <Icon size={18} aria-hidden="true" className="shrink-0" />
                    {sidebarOpen && <span>{item.label}</span>}
                    {item.path === "/admin/dealers" && pendingApplications?.pendingCount > 0 && (
                      <span aria-label={`${pendingApplications.pendingCount} pending business applications`} className="ml-auto rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-[#0B1736]">{pendingApplications.pendingCount}</span>
                    )}
                  </Link>
                );
              })}
            </section>
          ))}
        </nav>

        {/* Theme Toggle & Logout */}
        <div className="p-4 border-t border-gray-700 dark:border-gray-700 space-y-2">
          <button
            onClick={toggleTheme}
            className="flex items-center space-x-3 bg-white/10 px-4 py-3 w-full rounded-lg text-white font-semibold hover:bg-white/20 transition-colors"
            aria-label={`Switch to ${isDark ? "light" : "dark"} mode`}
          >
            {isDark ? <FiSun size={20} /> : <FiMoon size={20} />}
            {sidebarOpen && <span>{isDark ? "Light Mode" : "Dark Mode"}</span>}
          </button>
          <button
            onClick={handleLogout}
            className="flex items-center space-x-3 bg-primary-500 px-4 py-3 w-full rounded-lg text-[#0B1736] font-semibold hover:opacity-90 transition-colors"
            aria-label="Logout"
          >
            <FiLogOut size={20} />
            {sidebarOpen && <span>Logout</span>}
          </button>
        </div>
      </aside>

      {/* Main Content - takes remaining width; only this column scrolls */}
      <div className="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden lg:ml-0">
        {/* Mobile Header */}
        <header className="lg:hidden bg-primary-500 text-[#0B1736] py-3 px-4 flex items-center justify-between shadow-md z-30">
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="grid min-h-11 min-w-11 place-items-center rounded-lg hover:opacity-90"
            aria-label="Toggle menu"
          >
            <FiMenu size={24} />
          </button>
          <p className="text-lg font-bold">Admin Panel</p>
          <button
            onClick={toggleTheme}
            className="grid min-h-11 min-w-11 place-items-center rounded-lg hover:opacity-90"
            aria-label={`Switch to ${isDark ? "light" : "dark"} mode`}
          >
            {isDark ? <FiSun size={20} /> : <FiMoon size={20} />}
          </button>
        </header>

        {/* Page Content - only this box scrolls (overflow-y: auto) */}
        <main
          ref={mainContentRef}
          className="flex-1 min-h-0 h-full overflow-y-auto overflow-x-hidden bg-gray-100 dark:bg-[#0B1736] p-3 sm:p-4 lg:p-6"
        >
          <ErrorBoundary>
            {isRouteChanging ? (
              <div className="flex items-center justify-center min-h-[400px]">
                <div className="text-center">
                  <div className="inline-block w-8 h-8 border-4 border-primary-500 border-t-transparent rounded-full animate-spin mb-4"></div>
                  <p className="text-gray-600 dark:text-gray-400">Loading...</p>
                </div>
              </div>
            ) : (
              children
            )}
          </ErrorBoundary>
        </main>
      </div>

      {/* Keyboard Shortcuts Handler */}
      <KeyboardShortcuts />
    </div>
  );
};

export default AdminLayout;
