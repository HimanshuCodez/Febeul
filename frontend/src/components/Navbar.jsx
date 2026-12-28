import ResponsiveImage from './ResponsiveImage';
import BrandLogo from './BrandLogo';
import { lazy, Suspense, useState, useEffect, useRef } from "react";
import {
  Search,
  Heart,
  User,
  ShoppingBag,
  Music2,
  BellDot,
  HeadphonesIcon,
  Menu,
  X,
  TwitchIcon,
  XCircle,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import SwipingMessages from "./SwippingMsgs";
const SearchBar = lazy(() => import('./SearchBar'));
import { Link, useNavigate, useLocation } from "react-router-dom";
import useAuthStore from "../store/authStore";
import axios from "axios";
import { toast } from "react-hot-toast";
const NotificationCenter = lazy(() => import('./NotificationCenter'));
import { SeasonalHeaderDecor, SeasonalLogoDecor } from './SeasonalDecor';
import useThemeStore from '../store/themeStore';

// Fallback mirrors the historical hardcoded mega-menu exactly, so the nav
// looks identical until an admin edits Settings > Product Taxonomy (same
// fetch-with-fallback pattern already used by Spotlight.jsx for categories).
const DEFAULT_TAXONOMY = {
  categories: ["BABYDOLL", "LINGERIE", "NIGHTY", "PAJAMAS"],
  fabrics: ["Satin", "Lace", "Net", "Silk Satin"],
  typesByCategory: {
    BABYDOLL: ["Above knee B'doll", "Knee Length B'doll", "One piece B'doll", "Two Piece B-doll"],
    LINGERIE: ["Teddy Choker Lingz", "Bra Panty Lingz"],
    NIGHTY: ["Silk Satin", "Sheer Mesh"],
    PAJAMAS: [],
  },
  disabledFabricsByCategory: {},
  disabledTypesByCategory: {},
};

const UserMenu = ({ isAuthenticated }) => {
  const { logout } = useAuthStore();
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef(null);

  const handleLogout = () => {
    logout();
    navigate("/");
  };

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  return (
    <div className="relative" ref={menuRef}>
    <Link to={isAuthenticated ? "/profile" : "/auth"} aria-label={isAuthenticated ? 'My profile' : 'Sign in or create an account'}>
        <User className="w-6 h-6 text-gray-700 cursor-pointer hover:text-white" />
 </Link>
      {isOpen && (
        <div className="absolute right-0 mt-2 w-48 bg-white rounded-md shadow-lg z-20">
          <div className="py-1">
            {isAuthenticated ? (
              <>
                <Link
                  to="/profile"
                  onClick={() => setIsOpen(false)}
                  className="block px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                >
                  My Profile
                </Link>
                <button
                  onClick={handleLogout}
                  className="w-full text-left block px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                >
                  Logout
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/auth"
                  onClick={() => setIsOpen(false)}
                  className="block px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                >
                  JOIN NOW 
                </Link>
               
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};



export default function Header() {
  const activeTheme = useThemeStore(state => state.activeTheme);
  const seasonalEnabled = activeTheme !== 'none';
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia('(min-width: 768px)').matches);
  const [openMegaMenus, setOpenMegaMenus] = useState({}); // New state for accordions
  const [bestsellers, setBestsellers] = useState([]); // State for bestsellers
  const [taxonomy, setTaxonomy] = useState(DEFAULT_TAXONOMY); // Admin-managed Category/Fabric/Type lists

  const isAuthenticated = useAuthStore(state => state.isAuthenticated);
  const wishlistCount = useAuthStore(state => state.wishlistCount);
  const cartCount = useAuthStore(state => state.cartCount);
  const user = useAuthStore(state => state.user);
  const unreadTicketsCount = useAuthStore(state => state.unreadTicketsCount);

  const navigate = useNavigate();
  const location = useLocation(); // Get location object

  const isLuxeMember = user?.isLuxeMember;

  useEffect(() => {
    const viewport = window.matchMedia('(min-width: 768px)');
    const update = () => setIsDesktop(viewport.matches);
    viewport.addEventListener('change', update);
    return () => viewport.removeEventListener('change', update);
  }, []);

  const handleBestsellerClick = (product) => {
    if (product.isLuxePrive && !isLuxeMember) {
      navigate('/luxe');
      toast.error("This is a Luxe Prive product. Please become a Luxe Member to view.");
      setIsMenuOpen(false);
      return;
    }
    navigate(`/product/${product._id}`);
    setIsMenuOpen(false);
  };

  useEffect(() => {
    if (!isMenuOpen || bestsellers.length) return;
    const controller = new AbortController();
    const fetchBestsellers = async () => {
      try {
        const response = await axios.get(`${import.meta.env.VITE_BACKEND_URL}/api/product/bestsellers`, { signal: controller.signal });
        if (response.data.success) {
          setBestsellers(response.data.products.slice(0, 4));
        }
      } catch (error) {
        if (!axios.isCancel(error)) console.error("Error fetching bestsellers:", error);
      }
    };
    fetchBestsellers();
    return () => controller.abort();
  }, [isMenuOpen, bestsellers.length]);

  useEffect(() => {
    const loadTaxonomy = async () => {
      try {
        const response = await axios.get(`${import.meta.env.VITE_BACKEND_URL}/api/cms/productTaxonomy`);
        if (response.data.success && response.data.content) {
          const content = response.data.content;
          setTaxonomy({
            categories: content.categories?.length ? content.categories : DEFAULT_TAXONOMY.categories,
            fabrics: content.fabrics?.length ? content.fabrics : DEFAULT_TAXONOMY.fabrics,
            typesByCategory: content.typesByCategory || {},
            disabledFabricsByCategory: content.disabledFabricsByCategory || {},
            disabledTypesByCategory: content.disabledTypesByCategory || {},
          });
        }
      } catch (error) {
        console.error("Error fetching product taxonomy:", error);
      }
    };
    loadTaxonomy();
  }, []);

  useEffect(() => {
    setIsMenuOpen(false);
    setIsSearchOpen(false);
    setOpenMegaMenus({});
  }, [location]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 768px)");
    const closeMobileSearch = () => { if (desktop.matches) setIsSearchOpen(false); };
    desktop.addEventListener("change", closeMobileSearch);
    return () => desktop.removeEventListener("change", closeMobileSearch);
  }, []);

  useEffect(() => {
    if (isMenuOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isMenuOpen]);

  const toggleMegaMenu = (index) => {
    setOpenMegaMenus((prev) => ({
      ...prev,
      [index]: !prev[index],
    }));
  };

  // "GIFT WRAP" is also a product category admins can pick in the product
  // form, but it already has its own dedicated static nav link below (with
  // its own /GiftWrap page) — excluded here to avoid a duplicate entry.
  const categoryNavItems = taxonomy.categories
    .filter((category) => category.toUpperCase() !== "GIFT WRAP")
    .map((category) => {
      const disabledTypes = taxonomy.disabledTypesByCategory?.[category] || [];
      const types = (taxonomy.typesByCategory[category] || []).filter((t) => !disabledTypes.includes(t));
      const disabledFabrics = taxonomy.disabledFabricsByCategory?.[category] || [];
      const fabricsForCategory = taxonomy.fabrics.filter((f) => !disabledFabrics.includes(f));
      const megaMenu = {};
      if (types.length > 0) megaMenu.Type = types;
      if (fabricsForCategory.length > 0) megaMenu.Fabric = fabricsForCategory;
      return Object.keys(megaMenu).length > 0 ? { title: category, megaMenu } : { title: category };
    });

  const navigation = [
    ...categoryNavItems,
    {
      title: "NEW & NOW",
    },
    {
      title: "GIFT WRAP 🎁",
    },
    {
      title: "LUXE PRIVE SALE",
    },
    {
      title: "BESTSELLERS",
    },
  ];
  return (
    <header data-active-theme={activeTheme} className={`w-full sticky top-0 z-40 border-t border-white bg-white shadow-md md:border-t-0${seasonalEnabled ? ' seasonal-header' : ''}${activeTheme === 'christmas' ? ' christmas-header' : ''}`}>
      {/* Top Banner */}
      <div className="christmas-topbar bg-black text-white">
        <div className="max-w-7xl mx-auto min-h-14 px-4 py-2.5 flex items-center justify-between text-sm">
          <div className="mr-3 min-w-0 flex-1"> {/* Social links + swiping messages */}
            <SwipingMessages className="!justify-start" messagesClassName="hidden md:block" />
          </div>

          <div className="flex shrink-0 items-center gap-3"> {/* Help and notification links */}
            <Link to={"/support"} className="flex items-center gap-1 relative hover:opacity-80">
              <span className="relative">
                <HeadphonesIcon />
                {unreadTicketsCount > 0 && (
                  <span
                    className="absolute -top-2 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full border border-black bg-pink-500 px-1 text-[10px] font-semibold leading-none text-white"
                    aria-label={unreadTicketsCount + ' unread ticket replies'}
                  >
                    {unreadTicketsCount}
                  </span>
                )}
              </span>
              <span>Help</span>
            </Link>
            {isAuthenticated && <Suspense fallback={null}><NotificationCenter /></Suspense>}
          </div>
        </div>
      </div>

      {/* Sticky Header Container */}
      <div className="sticky top-0 z-40 bg-white shadow-md">
              {/* Main Header */}
              <div className="christmas-mainbar bg-[#f9aeaf] border-b">
                {seasonalEnabled && <SeasonalHeaderDecor theme={activeTheme} />}
                <div className="christmas-main-row max-w-7xl mx-auto px-4 py-2 flex items-center justify-between">
                  {/* Mobile Menu Button & Search */}
                  <div className="christmas-mobile-actions flex-1 flex justify-start items-center"> {/* Added items-center for alignment */}
                    <button aria-label="Open menu" onClick={() => setIsMenuOpen(true)} className="md:hidden p-2 text-gray-700">
                      <Menu className="h-6 w-6" />
                    </button>
                    <button type="button" aria-label="Open search" onClick={() => setIsSearchOpen(true)} className="md:hidden p-2 text-gray-700"> {/* Mobile search icon */}
                      <Search className="h-6 w-6" />
                    </button>
                    <div className="christmas-desktop-search hidden md:block w-full max-w-sm lg:max-w-lg ml-4"> {/* SearchBar desktop only */}
                      {isDesktop && <Suspense fallback={<div className="h-10" />}><SearchBar /></Suspense>}
                    </div>
                  </div>
                  
                  <div className="flex-shrink-0 flex-1 flex justify-center"> {/* Centered Logo */}
                    <Link to="/" className={seasonalEnabled ? 'christmas-logo-link' : undefined}>
                      <BrandLogo alt="Febeul" width={257} height={102} className="h-12 w-auto" />
                      {seasonalEnabled && <SeasonalLogoDecor theme={activeTheme} />}
                    </Link>
                  </div>
                  
                  <div className="christmas-tools flex-1 flex items-center justify-end gap-3 md:gap-5">
                              {isAuthenticated && (
                                <Link to={"/wishlist"} className="relative" aria-label="My wishlist">
                                  <Heart className="w-6 h-6 text-gray-700 cursor-pointer hover:text-white" />
                                  {wishlistCount > 0 && (
                                    <span className="absolute -top-1 -right-1 bg-pink-500 text-white rounded-full text-xs w-4 h-4 flex items-center justify-center">
                                      {wishlistCount}
                                    </span>
                                  )}
                                </Link>
                              )}
                              <UserMenu isAuthenticated={isAuthenticated} />
                              <Link to={"/cart"} className="relative" aria-label="Shopping bag">
                                <ShoppingBag className="w-6 h-6 text-gray-700 cursor-pointer hover:text-white" />
                                {cartCount > 0 && (
                                  <span className="absolute -top-1 -right-1 bg-pink-500 text-white rounded-full text-xs w-4 h-4 flex items-center justify-center">
                                      {cartCount}
                                    </span>
                                  )}
                                </Link>
                            </div>        </div>
              </div>
              {/* Navigation */}
              <nav className="christmas-navigation bg-black border-b">
                {/* Desktop Menu */}
                {isDesktop && <div className="w-full px-4 sm:px-6 lg:px-5 hidden md:block"> {/* Only show on desktop */}
                  <div className="flex h-14 items-center">
                    <div className="christmas-category-links flex w-full items-center justify-around">
                      {navigation.filter(item => item.title !== "BESTSELLERS").map((item, index) => (
                        <div key={index} className="relative group">
                          <Link
                            to={item.megaMenu ? "#" : (
                              item.title === "GIFT WRAP 🎁"
                                ? "/GiftWrap"
                                : item.title === "LUXE PRIVE SALE"
                                ? "/luxe"
                                : item.title === "NEW & NOW"
                                ? "/new-and-now"
                                : item.title === "BESTSELLERS"
                                ? "/bestsellers"
                                : `/products/${item.title.replace(/ /g, "-").replace("🎁", "").toLowerCase()}`
                            )}
                            onClick={(e) => item.megaMenu && e.preventDefault()}
                            className="py-4 text-sm font-medium text-white hover:bg-[#f9aeaf] rounded-md hover:text-black flex items-center whitespace-nowrap transition-colors"
                          >
                            {item.title}
                            {(item.dropdown || item.megaMenu) && (
                              <svg
                                className="ml-1 h-5 w-5"
                                xmlns="http://www.w3.org/2000/svg"
                                viewBox="0 0 20 20"
                                fill="currentColor"
                              >
                                <path
                                  fillRule="evenodd"
                                  d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z"
                                  clipRule="evenodd"
                                />
                              </svg>
                            )}
                          </Link>
      
                          {/* Mega Menu */}
                          {item.megaMenu && (
                            <div
                              className={`absolute z-10 mt-0 w-[750px] bg-white border border-[#f9aeaf] rounded-md shadow-lg opacity-0 group-hover:opacity-100 invisible group-hover:visible transition-all duration-200 p-6 ${
                                index <= 1
                                  ? "left-0"
                                  : "left-1/2 transform -translate-x-1/2"
                              }`}
                            >
                              <div className="grid grid-cols-4 gap-6">
                                {Object.entries(item.megaMenu).map(
                                  ([category, links], catIndex) => (
                                    <div key={catIndex}>
                                      <h3 className="border border-[#f9aeaf] text-center text-sm font-semibold text-gray-800 px-2 py-1 mb-2 rounded relative">
                                        {category}
                                      </h3>
                                      <ul className="space-y-1">
                                        {links.map((link, linkIndex) => (
                                          <li key={linkIndex}>
                                            <Link
                                              to={`/products/${item.title.replace(/ /g, "-").replace("🎁", "").toLowerCase()}/${category.toLowerCase()}/${link.toLowerCase().replace(/'/g, '-').replace(/[^a-z0-9- ]/g, '').replace(/ /g, "-")}`}
                                              className="text-sm text-gray-700 hover:text-[#f9aeaf] hover:underline"
                                            >
                                              {link.includes("New") ? (
                                                <>
                                                  {link.replace("New", "")}
                                                  <span className="ml-2 text-xs bg-[#f9aeaf] text-white px-1 rounded">
                                                    New
                                                  </span>
                                                </>
                                              ) : (
                                                link
                                              )}
                                            </Link>
                                          </li>
                                        ))}
                                      </ul>
                                    </div>
                                  )
                                )}
                              </div>
                            </div>
                          )}
      
                          {/* Normal Dropdown */}
                          {item.dropdown && !item.megaMenu && (
                            <div className="absolute z-10 left-1/2 transform -translate-x-1/2 mt-0 w-48 bg-white rounded-md shadow-lg opacity-0 group-hover:opacity-100 invisible group-hover:visible transition-all duration-200 border">
                              <ul>
                                {item.dropdown.map((subItem, subIndex) => (
                                  <li key={subIndex}>
                                    <a
                                      href="#"
                                      className="block px-4 py-2 text-sm text-black hover:bg-[#f9aeaf] hover:text-black"
                                    >
                                      {subItem}
                                    </a>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>}
              </nav>
      </div>
      {/* Mobile Menu Overlay and Content */}
      <div
        className={`fixed inset-0 z-50 bg-black bg-opacity-50 transition-opacity duration-300 ${isMenuOpen ? 'opacity-100 block' : 'opacity-0 hidden'}`}
        onClick={() => setIsMenuOpen(false)} // Close when clicking overlay
      >
        <div
          className={`fixed top-0 left-0 h-full w-64 bg-white shadow-xl overflow-y-auto transform transition-transform duration-300 ${isMenuOpen ? 'translate-x-0' : '-translate-x-full'}`}
          onClick={(e) => e.stopPropagation()} // Prevent closing when clicking menu content
        >
          <div className="p-4 border-b border-gray-200 flex items-center justify-between">
            <h2 className="text-lg font-bold text-gray-800">Menu</h2>
            <button aria-label="Close menu" onClick={() => setIsMenuOpen(false)} className="text-gray-500 hover:text-gray-800">
              <X className="h-6 w-6" />
            </button>
          </div>

          <div className="px-2 pt-2 pb-3 space-y-1">
            {navigation.map((item, index) => (
              <div key={index}>
                {item.title === "BESTSELLERS" ? (
                  <div className="mt-4 pt-4 border-t border-gray-100">
                    <Link 
                      to="/bestsellers" 
                      onClick={() => setIsMenuOpen(false)}
                      className="px-3 py-2 text-sm font-bold text-gray-800 uppercase tracking-wider block hover:text-pink-600"
                    >
                      Our Bestseller
                    </Link>
                    <div className="flex overflow-x-auto gap-4 px-3 pb-4 no-scrollbar">
                      {bestsellers.length > 0 ? (
                        bestsellers.map((product) => (
                          <div 
                            key={product._id} 
                            onClick={() => handleBestsellerClick(product)}
                            className="flex-shrink-0 w-32 group cursor-pointer"
                          >
                            <div className="relative aspect-[3/4] rounded-lg overflow-hidden shadow-sm">
                              <ResponsiveImage width={128} height={172} imageWidth={256} sizes="128px"
                                src={product.variations?.[0]?.images?.[0]} 
                                alt={product.name} 
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                            </div>
                            <p className="mt-2 text-[11px] font-medium text-gray-700 truncate line-clamp-1 px-1">
                              {product.name}
                            </p>
                            <p className="text-xs font-bold text-pink-600 px-1">
                              ₹{product.variations?.[0]?.sizes?.[0]?.price}
                            </p>
                          </div>
                        ))
                      ) : (
                        <p className="px-3 text-xs text-gray-400">Loading top picks...</p>
                      )}
                    </div>
                  </div>
                ) : item.megaMenu ? (
                  <button
                    onClick={() => toggleMegaMenu(index)}
                    className="flex justify-between items-center w-full px-3 py-2 rounded-md text-base font-medium text-gray-700 hover:text-gray-900 hover:bg-gray-50"
                  >
                    <span>{item.title}</span>
                    {openMegaMenus[index] ? (
                      <ChevronUp className="h-5 w-5" />
                    ) : (
                      <ChevronDown className="h-5 w-5" />
                    )}
                  </button>
                ) : (
                  <Link
                    to={
                      item.title === "GIFT WRAP 🎁"
                        ? "/GiftWrap"
                        : item.title === "LUXE PRIVE SALE"
                        ? "/luxe"
                        : item.title === "NEW & NOW"
                        ? "/new-and-now"
                        : `/products/${item.title.replace(/ /g, "-").replace("🎁", "").toLowerCase()}`
                    }
                    className="block px-3 py-2 rounded-md text-base font-medium text-gray-700 hover:text-gray-900 hover:bg-gray-50"
                    onClick={() => setIsMenuOpen(false)} // Close menu when navigating
                  >
                    {item.title}
                  </Link>
                )}
                {item.megaMenu && openMegaMenus[index] && ( // Conditionally render megaMenu content
                  <div className="pl-4 pb-2"> {/* Added pb-2 for spacing */}
                    {Object.entries(item.megaMenu).map(
                      ([category, links], catIndex) => (
                        <div key={catIndex}>
                          <h3 className="px-3 py-2 text-sm font-semibold text-gray-600">
                            {category}
                          </h3>
                          <div className="pl-4">
                            {links.map((link, linkIndex) => (
                              <Link
                                key={linkIndex}
                                to={`/products/${item.title.replace(/ /g, "-").replace("🎁", "").toLowerCase()}/${category.toLowerCase()}/${link.toLowerCase().replace(/'/g, '-').replace(/[^a-z0-9- ]/g, '').replace(/ /g, "-")}`}
                                className="block px-3 py-2 rounded-md text-sm text-gray-500 hover:text-gray-900 hover:bg-gray-50"
                                onClick={() => setIsMenuOpen(false)} // Close menu when navigating
                              >
                                {link.includes("New") ? (
                                  <>
                                    {link.replace("New", "")}
                                    <span className="ml-2 text-xs bg-[#f9aeaf] text-white px-1 rounded">
                                      New
                                    </span>
                                  </>
                                ) : (
                                  link
                                )}
                              </Link>
                            ))}
                          </div>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      
      {/* Mobile Search Overlay */}
      {isSearchOpen && (
        <div className="md:hidden fixed inset-0 bg-white z-50 p-4">
          <div className="flex items-center gap-2">
            <div className="flex-grow">
              <Suspense fallback={<div className="h-10" role="status" aria-label="Loading search" />}>
                <SearchBar onNavigate={() => setIsSearchOpen(false)} onClose={() => setIsSearchOpen(false)} />
              </Suspense>
            </div>
            <button type="button" aria-label="Close search" className="relative z-50 p-1" onClick={() => setIsSearchOpen(false)}>
              <X className="h-6 w-6 text-gray-600" />
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
