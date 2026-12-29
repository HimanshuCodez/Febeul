// App.jsx
import React, { lazy, Suspense, useState, useEffect, useLayoutEffect } from "react";
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
  useLocation,
} from "react-router-dom";
import axios from "axios";
import useAuthStore from "./store/authStore";
import Home from "./Pages/Home";
import "./index.css";
const Profile = lazy(() => import('./Pages/Profile'));
const Wishlist = lazy(() => import('./Pages/Wishlist'));
const Cart = lazy(() => import('./Pages/Cart'));
const Address = lazy(() => import('./Pages/Address'));
const Support = lazy(() => import('./Pages/Support'));
const Chatbot = lazy(() => import('./components/Chatbot'));
const FebeulMembership = lazy(() => import('./components/Membership'));
import AfterFirstPaint from './components/AfterFirstPaint';
const AuthPage = lazy(() => import('./Pages/AuthPage'));
const ProductPage = lazy(() => import('./Pages/ProductPage'));
const AllProducts = lazy(() => import('./Pages/AllProducts'));
const ForgotPassword = lazy(() => import('./Pages/ForgetPass'));
const NewAndNow = lazy(() => import('./Pages/NewAndNow'));
const ReviewRating = lazy(() => import('./components/FooterItems/ReviewRating'));
const Faq = lazy(() => import('./components/FooterItems/Faq'));
const LuxePolicy = lazy(() => import('./components/FooterItems/LuxePolicy'));
const DataPrivacy = lazy(() => import('./components/FooterItems/DataPrivacy'));
const GrievanceRedressals = lazy(() => import('./components/FooterItems/GrievanceRedressals'));
const PaymentPolicy = lazy(() => import('./components/FooterItems/PaymentPolicy'));
const ReturnRefund = lazy(() => import('./components/FooterItems/ReturnRefund'));
const TermsConditions = lazy(() => import('./components/FooterItems/TermsConditions'));
const GiftWrapPolicy = lazy(() => import('./components/FooterItems/GiftWrapPolicy'));
const DynamicPolicy = lazy(() => import('./components/FooterItems/DynamicPolicy'));
const BrandInformation = lazy(() => import('./Pages/BrandInformation'));
const GiftWrapSelector = lazy(() => import('./Pages/GiftWrap'));
const Footer = lazy(() => import('./components/Footer'));
import DeferredSection from './components/DeferredSection';
import Header from "./components/Navbar";
const LuxePage = lazy(() => import('./Pages/Luxe'));
const Bestseller = lazy(() => import('./Pages/BestSeller'));

const CheckoutPage = lazy(() => import('./Pages/Checkout'));
const MyOrders = lazy(() => import('./Pages/MyOrders'));
const OrderDetailPage = lazy(() => import('./Pages/OrderDetail'));
import { Toaster } from "react-hot-toast";
const MaintenancePage = lazy(() => import('./Pages/Maintenance'));
const BlockedPage = lazy(() => import('./Pages/Blocked'));
import SwipingMessages from "./components/SwippingMsgs";
import FebeulLoader from "./components/RouteLoader";
import ScrollToTop from "./components/ScrollToTop";
import BackToTop from "./components/BackToTop";
import AnalyticsConsent from "./analytics/AnalyticsConsent";
import AffiliateTracking from './affiliate/AffiliateTracking';
import useThemeStore, { refreshStorefrontTheme, startStorefrontThemeSync } from './store/themeStore';
import { storefrontThemeStyle } from '../../shared/storefrontTheme.js';
const NotificationCenter = lazy(() => import('./components/NotificationCenter'));
import AutomaticNotificationPermission from './components/AutomaticNotificationPermission';
import { SeoCatalogProvider } from './seo/catalog';
import SeoManager from './seo/SeoManager';
import { bootstrapContent } from './utils/storefrontBootstrap';
import { typographyFontUrl } from '../../shared/storefrontTypography.js';
const SatinCollection = lazy(() => import('./Pages/SatinCollection'));
const ShoppingGuide = lazy(() => import('./Pages/ShoppingGuide'));

const AppContent = () => {
  const location = useLocation();
  const activeTheme = useThemeStore(state => state.activeTheme);
  const user = useAuthStore(state => state.user);
  const token = useAuthStore(state => state.token);
  const [isMaintenanceMode, setIsMaintenanceMode] = useState(() => bootstrapContent('settings')?.maintenanceMode === true);
  const [isLoading, setIsLoading] = useState(() => !bootstrapContent('settings'));

  useLayoutEffect(() => {
    const settings = bootstrapContent('typographySettings');
    if (settings && Object.keys(settings).length) applyTypography(settings);
  }, []);

  useEffect(() => {
    let handleResize;
    const fetchSettings = async () => {
      try {
        const [settingsRes, typographyRes] = await Promise.all([
          axios.get(`${import.meta.env.VITE_BACKEND_URL}/api/cms/settings`),
          axios.get(`${import.meta.env.VITE_BACKEND_URL}/api/cms/typographySettings`),
          refreshStorefrontTheme(),
        ]);

        if (settingsRes.data.success && settingsRes.data.content) {
          setIsMaintenanceMode(settingsRes.data.content.maintenanceMode || false);
        }

        if (typographyRes.data.success && typographyRes.data.content) {
          const settings = typographyRes.data.content;
          applyTypography(settings);
          
          // Add resize listener for responsive font sizing
          handleResize = () => applyTypography(settings);
          window.addEventListener('resize', handleResize);
        }
      } catch (error) {
        console.error("Error fetching CMS settings:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchSettings();
    
    return () => {
      if (handleResize) {
        window.removeEventListener('resize', handleResize);
      }
    };
  }, []);

  useEffect(() => startStorefrontThemeSync(), []);

  const applyTypography = (settings) => {
    if (!settings) return;
    const mobileTypography = window.matchMedia('(max-width: 767px)').matches;

    const fontUrl = typographyFontUrl(settings);
    if (fontUrl) {
      const linkId = 'google-fonts-typography';
      let link = document.getElementById(linkId);

      if (!link) {
        link = document.createElement('link');
        link.id = linkId;
        link.rel = 'stylesheet';
        document.head.appendChild(link);
      }
      if (link.getAttribute('href') !== fontUrl) link.href = fontUrl;
      link.rel = 'stylesheet';
      link.removeAttribute('as');
    }

    // Apply CSS Variables
    const root = document.documentElement;
    
    // Fonts
    root.style.setProperty('--primary-font', `"${settings.primaryFont}", sans-serif`);
    root.style.setProperty('--accent-font', `"${settings.accentFont}", serif`);
    
    // Primary Body Metrics
    root.style.setProperty('--primary-weight', settings.primaryWeight || '400');
    root.style.setProperty('--primary-line-height', settings.primaryLineHeight || '1.6');
    root.style.setProperty('--primary-letter-spacing', `${settings.primaryLetterSpacing || 0}px`);
    
    // Accent/Heading Metrics
    root.style.setProperty('--accent-weight', settings.accentWeight || '700');
    root.style.setProperty('--accent-line-height', settings.accentLineHeight || '1.2');
    root.style.setProperty('--accent-letter-spacing', `${settings.accentLetterSpacing || 0}px`);
    root.style.setProperty('--heading-transform', settings.headingTransform || 'none');
    
    // Desktop sizes
    root.style.setProperty('--base-font-size', `${settings.baseFontSize}px`);
    root.style.setProperty('--h1-size', `${settings.h1Size}px`);
    root.style.setProperty('--h2-size', `${settings.h2Size}px`);
    root.style.setProperty('--h3-size', `${settings.h3Size}px`);

    // Mobile sizes
    if (mobileTypography) {
      root.style.setProperty('--base-font-size', `${settings.mobileBaseFontSize}px`);
      root.style.setProperty('--h1-size', `${settings.mobileH1Size || settings.h1Size * 0.7}px`);
    }
  };

  const showHeaderFooter = !["/auth", "/forgot-password"].includes(
    location.pathname
  );

  // Check if we are waiting for user profile to load (if token exists)
  const isAuthLoading = !!token && !user;

  // Show loader while fetching maintenance settings OR waiting for auth profile
  if (isLoading || isAuthLoading) {
    return <FebeulLoader />;
  }

  // If maintenance mode is on and user is NOT an admin/staff, show maintenance page
  const showMaintenance = isMaintenanceMode && user?.role !== 'admin' && user?.role !== 'staff';

  if (showMaintenance) {
    return <MaintenancePage />;
  }

  // Blocked customers are locked out of the entire site until an admin unblocks them
  const showBlocked = user?.isBlocked === true && user?.role !== 'admin' && user?.role !== 'staff';

  if (showBlocked) {
    return <BlockedPage />;
  }

  return (
    <div data-storefront-theme={activeTheme} style={storefrontThemeStyle(activeTheme)}>
      <Toaster />
      {showHeaderFooter && <SwipingMessages className={activeTheme !== 'none' ? 'mobile-only seasonal-mobile-message' : 'mobile-only'} showSocials={false}/>}
      {showHeaderFooter && <Header />}
      <Suspense fallback={<FebeulLoader />}><Routes>
        {/* Default route - Home */}
        <Route path="/" element={<Home />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/address" element={<Address />} /> {/* Added route for Address */}

        <Route path="/wishlist" element={<Wishlist />} />
        <Route path="/notifications" element={<NotificationCenter mode="page" />} />
        <Route path="/cart" element={<Cart />} />

        <Route path="/support" element={<Support />} />
        <Route path="/about" element={<BrandInformation />} />
        <Route path="/contact" element={<BrandInformation />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/product/:productId" element={<ProductPage />} />
        <Route path="/products" element={<AllProducts />} />
        <Route path="/collections/satin-nightwear" element={<SatinCollection />} />
        <Route path="/collections/babydoll-nightwear" element={<Navigate to="/products/babydoll" replace />} />
        <Route path="/guides" element={<ShoppingGuide />} />
        <Route path="/guides/:slug" element={<ShoppingGuide />} />
        <Route
          path="/products/:category/:filterKey/:filterValue"
          element={<AllProducts />}
        />
        <Route path="/products/:category" element={<AllProducts />} />
        <Route path="/GiftWrap" element={<GiftWrapSelector />} />
        <Route path="/luxe" element={<LuxePage />} />
        <Route path="/PrimeMember" element={<Navigate to="/luxe" replace />} />
        <Route path="/new-and-now" element={<NewAndNow />} />
        <Route path="/bestsellers" element={<Bestseller />} />
       
        <Route path="/Checkout" element={<CheckoutPage />} />
        <Route path="/myorders" element={<MyOrders />} /> {/* Route for MyOrders component */}
        <Route path="/order-detail/:orderId" element={<OrderDetailPage />} /> {/* New Order Detail Page */}

        {/* Footer items */}
        <Route path="/ReviewRating" element={<ReviewRating />} />
        <Route path="/Faq" element={<Faq />} />
        <Route path="/log" element={<FebeulLoader />} />
        <Route path="/LuxePolicy" element={<LuxePolicy />} />
        <Route path="/DataPrivacy" element={<DataPrivacy />} />
        <Route path="/GrievanceRedressals" element={<GrievanceRedressals />} />
        <Route path="/PaymentPolicy" element={<PaymentPolicy />} />
        <Route path="/ReturnRefund" element={<ReturnRefund />} />
        <Route path="/TermsConditions" element={<TermsConditions />} />
        <Route path="/GiftWrapPolicy" element={<GiftWrapPolicy />} />
        <Route path="/policy/:policyName" element={<DynamicPolicy />} />
        {/*      
        <Route path="/contact" element={<Contact />} />  */}
        {/* Other routes */}
        {/* Catch-all (404) */}
        <Route path="*" element={<h2>404 Page Not Found</h2>} />
      </Routes></Suspense>
      <AfterFirstPaint><Suspense fallback={null}><Chatbot /></Suspense></AfterFirstPaint>
      {showHeaderFooter && <BackToTop />}
      {location.pathname !== "/" && <AfterFirstPaint><Suspense fallback={null}><FebeulMembership /></Suspense></AfterFirstPaint>}
      {showHeaderFooter && <DeferredSection label="Footer" height={900} contentHasLandmark><Footer /></DeferredSection>}
    </div>
  );
};

const App = () => {
  useLayoutEffect(() => {
    document.documentElement.classList.remove('storefront-booting');
    document.documentElement.classList.add('storefront-ready');
    document.getElementById('storefront-boot-loader')?.remove();
    window.dispatchEvent(new Event('febeul:mounted'));
  }, []);
  return (
    <Router>
      <ScrollToTop />
      <SeoCatalogProvider>
        <SeoManager />
        <AffiliateTracking />
        <AutomaticNotificationPermission />
        <AnalyticsConsent />
        <AppContent />
      </SeoCatalogProvider>
    </Router>
  );
};

export default App;
