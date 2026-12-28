import axios from 'axios';
import { useCallback, useEffect, useRef, useState, Suspense, lazy } from 'react'
import Navbar from './components/Navbar'
import Sidebar from './components/Sidebar'
import ScrollToTop from './components/ScrollToTop'
import PageRefreshOverlay from './components/PageRefreshOverlay'
import { Routes, Route, useLocation } from 'react-router-dom'
import Login from './components/Login'
import ForgetPass from './pages/ForgetPass'
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { isOrderTrackingMutation, notifyOrderTrackingChanged } from './utils/orderTrackingEvents';
import useAdminTheme from './hooks/useAdminTheme';
import ThemeToggle from './components/ThemeToggle';
import useTicketNotifications from './hooks/useTicketNotifications';
import NotificationCenter, { AutomaticNotificationPermission } from './components/NotificationCenter';
import { detachNotificationDevice, notificationRequest } from '../../shared/notificationClient.js';
import { ADMIN_NOTIFICATION_PAGES } from '../../shared/notifications.js';

// Route-level code splitting: each admin page (and its data fetching) only
// loads once its route is actually visited, instead of all pages being
// bundled and parsed upfront on first load.
const Add = lazy(() => import('./pages/Add'))
const List = lazy(() => import('./pages/List'))
const LuxeList = lazy(() => import('./pages/LuxeList..jsx'))
const Orders = lazy(() => import('./pages/Orders'))
const Update = lazy(() => import('./pages/Update'))
const AllUsers = lazy(() => import('./pages/AllUsers'))
const ManageGiftWraps = lazy(() => import('./pages/ManageGiftWraps'))
const PolicyUpdate = lazy(() => import('./pages/PolicyUpdate'))
const Coupons = lazy(() => import('./pages/Coupons'))
const Tickets = lazy(() => import('./pages/Tickets'))
const ReviewsAdmin = lazy(() => import('./pages/ReviewsAdmin'))
const Images = lazy(() => import('./pages/Images/Images'))
const Cms = lazy(() => import('./pages/Texts/Cms'))
const FebeulDashboard = lazy(() => import('./pages/Dashboard'))
const NewUserMail = lazy(() => import('./pages/NewUserMail'))
const OrderEmailTemplate = lazy(() => import('./pages/OrderEmailTemplate'))
const RefundRequests = lazy(() => import('./pages/RefundRequests'))
const ReturnRequests = lazy(() => import('./pages/ReturnRequests'))
const Exchanges = lazy(() => import('./pages/Exchanges'))
const MaintenanceMode = lazy(() => import('./pages/Settings/MaintenanceMode'))
const Configurations = lazy(() => import('./pages/Settings/Configurations'))
const DeliveryControl = lazy(() => import('./pages/DeliveryControl'))
const ImageOptimize = lazy(() => import('./pages/Settings/ImageOptimize'))
const TypographySettings = lazy(() => import('./pages/Settings/TypographySettings'))
const ProductTaxonomy = lazy(() => import('./pages/Settings/ProductTaxonomy'))
const SocialsSettings = lazy(() => import('./pages/SocialsSettings'))
const LuxePage = lazy(() => import('./pages/LuxePage'))
const LuxePopup = lazy(() => import('./pages/LuxePopup'))
const HomeGiftOffer = lazy(() => import('./pages/HomeGiftOffer'))
const Themes = lazy(() => import('./pages/Themes'))
const Stats = lazy(() => import('./pages/Stats/Stats'))
const ResetData = lazy(() => import('./pages/ResetData'))
const ComingSoon = lazy(() => import('./pages/ComingSoon'))
const UserTracking = lazy(() => import('./pages/UserTracking'))
const PushNotifications = lazy(() => import('./pages/PushNotifications'))

const PageFallback = () => (
  <div className='flex items-center justify-center py-24'>
    <div className='w-8 h-8 border-2 border-gray-200 border-t-black rounded-full animate-spin' />
  </div>
)

export const backendUrl = import.meta.env.VITE_BACKEND_URL
export const currency = '₹'

const App = () => {
  const { theme, toggleTheme } = useAdminTheme();

  const [token, setToken] = useState(localStorage.getItem('token')?localStorage.getItem('token'):'');
  const [role, setRole] = useState(localStorage.getItem('role')?localStorage.getItem('role'):'');
  const [userEmail, setUserEmail] = useState(localStorage.getItem('userEmail')?localStorage.getItem('userEmail'):'');
  const [permissions, setPermissions] = useState(JSON.parse(localStorage.getItem('permissions') || '[]'));
  const [notificationSummary, setNotificationSummary] = useState({ token: '', unread: 0, unreadByPage: {} });
  const notificationToken = useRef(token);
  notificationToken.current = token;
  const updateNotificationCounts = useCallback(summary => {
    if (summary.token === notificationToken.current) setNotificationSummary(summary);
  }, []);
  const notificationCounts = notificationSummary.token === token ? { ...notificationSummary.unreadByPage, '/notifications': notificationSummary.unread } : {};

  useEffect(() => {
    const id = axios.interceptors.response.use(response => {
      if (isOrderTrackingMutation(response)) notifyOrderTrackingChanged();
      return response;
    }, error => {
      if (error.response?.status === 401 && error.config?.headers?.token) {
        void detachNotificationDevice({ api: import.meta.env.VITE_BACKEND_URL, audience: 'admin', token: error.config.headers.token });
        setToken(''); setRole(''); setPermissions([]); setUserEmail('');
      }
      return Promise.reject(error);
    });
    return () => axios.interceptors.response.eject(id);
  }, []);

  const location = useLocation();
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [isPageRefreshing, setIsPageRefreshing] = useState(false);
  const refreshTimeoutRef = useRef(null);

  // Sidebar clicks always force the target page to remount (and re-fetch its
  // data), even when clicking the page you're already on — mirrors hitting
  // a browser refresh, but without a full reload.
  const handleSidebarNavigate = () => {
    setIsPageRefreshing(true);
    setRefreshNonce((n) => n + 1);
    if (refreshTimeoutRef.current) clearTimeout(refreshTimeoutRef.current);
    refreshTimeoutRef.current = setTimeout(() => setIsPageRefreshing(false), 550);
  };

  useEffect(() => () => {
    if (refreshTimeoutRef.current) clearTimeout(refreshTimeoutRef.current);
  }, []);

  const isAllowed = (path) => {
    if (role === 'admin') return true;
    return permissions.includes(path);
  };

  const { counts: ticketUnreadCounts, total: unreadTicketCount, refresh: refreshTicketUnreadCounts } = useTicketNotifications(token, isAllowed('/tickets'));
  const canReadPageNotifications = isAllowed(location.pathname);
  useEffect(() => {
    const page = location.pathname;
    if (!token || !canReadPageNotifications || page === '/notifications' || !ADMIN_NOTIFICATION_PAGES.includes(page)) return;
    void notificationRequest(backendUrl, 'admin', token, '/read-page', { page }).catch(() => {});
  }, [token, canReadPageNotifications, location.pathname, location.key, refreshNonce]);

  useEffect(()=>{
    localStorage.setItem('token',token)
    localStorage.setItem('role',role)
    localStorage.setItem('userEmail',userEmail)
    localStorage.setItem('permissions', JSON.stringify(permissions))
  },[token, role, userEmail, permissions])

  return (
    <div className='admin-app bg-gray-50 min-h-screen'>
      <AutomaticNotificationPermission />
      <ScrollToTop />
      <ToastContainer theme={theme} />
      <PageRefreshOverlay show={isPageRefreshing} />
      {token === ""
        ? <><div className="fixed right-4 top-4 z-50"><ThemeToggle theme={theme} onToggle={toggleTheme} /></div><Routes>
            <Route path='/forgot-password' element={<ForgetPass />} />
            <Route path='*' element={<Login setToken={setToken} setRole={setRole} setUserEmail={setUserEmail} setPermissions={setPermissions} />} />
          </Routes></>
        : <>
          <Navbar setToken={setToken} setRole={setRole} setUserEmail={setUserEmail} role={role} email={userEmail} setPermissions={setPermissions} theme={theme} onToggleTheme={toggleTheme} token={token} canCampaign={isAllowed('/send-mail')} onNotificationCounts={updateNotificationCounts} />
          <hr />
          <div className='flex w-full'>
            <Sidebar role={role} permissions={permissions} onNavigate={handleSidebarNavigate} unreadTicketCount={unreadTicketCount} notificationCounts={notificationCounts} />
            <div key={`${location.pathname}-${refreshNonce}`} className={((['/', '/allusers', '/add', '/list', '/tickets', '/orders', '/reviews', '/user-tracking', '/coupons', '/send-mail', '/push-notifications'].includes(location.pathname) && isAllowed(location.pathname)) || (['/home-gift-offer', '/luxe-popup', '/themes'].includes(location.pathname) && isAllowed('/cms')) || (location.pathname.startsWith('/update/') && isAllowed('/update')))
              ? 'min-w-0 flex-1 px-3 py-5 sm:px-6 lg:px-8 lg:py-8 text-gray-600 text-base'
              : 'w-[70%] mx-auto ml-[max(5vw,25px)] my-8 text-gray-600 text-base'}>
              <Suspense fallback={<PageFallback />}>
              <Routes>
                {isAllowed('/push-notifications') && <Route path='/push-notifications' element={<PushNotifications token={token} />} />}
                <Route path='/notifications' element={<NotificationCenter token={token} mode='page' canCampaign={isAllowed('/send-mail')} onCountsChange={updateNotificationCounts} />} />
                {/* Dashboard / Root */}
                {isAllowed('/') ? (
                   <Route path='/' element={<FebeulDashboard token={token} />} />
                ) : (
                   <Route path='/' element={<List token={token} draftOwner={userEmail} canAdd={isAllowed('/add')} />} />
                )}

                {/* Other Routes protected by isAllowed */}
                {isAllowed('/add') && <Route path='/add' element={<Add key={location.search} token={token} draftOwner={userEmail} />} />}
                {isAllowed('/list') && <Route path='/list' element={<List token={token} draftOwner={userEmail} canAdd={isAllowed('/add')} />} />}
                {isAllowed('/luxelist') && <Route path='/luxelist' element={<LuxeList token={token} />} />}
                {isAllowed('/orders') && <Route path='/orders' element={<Orders token={token} />} />}
                {isAllowed('/refund-requests') && <Route path='/refund-requests' element={<RefundRequests token={token} />} />}
                {isAllowed('/return-requests') && <Route path='/return-requests' element={<ReturnRequests token={token} />} />}
                {isAllowed('/exchanges') && <Route path='/exchanges' element={<Exchanges token={token} />} />}
                {isAllowed('/update') && <Route path='/update/:productId' element={<Update token={token} draftOwner={userEmail} />} />}
                {isAllowed('/allusers') && <Route path='/allusers' element={<AllUsers token={token} />} />}
                {isAllowed('/gift-wraps') && <Route path='/gift-wraps' element={<ManageGiftWraps token={token} />} />}
                {isAllowed('/policy-update') && <Route path='/policy-update' element={<PolicyUpdate token={token} />} />}
                {isAllowed('/coupons') && <Route path='/coupons' element={<Coupons token={token} />} />}
                {isAllowed('/tickets') && <Route path='/tickets' element={<Tickets token={token} unreadCounts={ticketUnreadCounts} onUnreadChange={refreshTicketUnreadCounts} />} />}
                {isAllowed('/reviews') && <Route path='/reviews' element={<ReviewsAdmin token={token} />} />}
                {isAllowed('/cms') && <Route path='/cms' element={<Cms token={token} />} />}
                {isAllowed('/images') && <Route path='/images' element={<Images token={token} />} />}
                {isAllowed('/send-mail') && <Route path='/send-mail' element={<NewUserMail token={token} />} />}
                {isAllowed('/email-templates') && <Route path='/email-templates' element={<OrderEmailTemplate token={token} />} />}
                {isAllowed('/maintenance') && <Route path='/maintenance' element={<MaintenanceMode token={token} />} />}
                {isAllowed('/configurations') && <Route path='/configurations' element={<Configurations token={token} />} />}
                {isAllowed('/delivery-control') && <Route path='/delivery-control' element={<DeliveryControl token={token} />} />}
                {isAllowed('/image-optimize') && <Route path='/image-optimize' element={<ImageOptimize token={token} />} />}
                {isAllowed('/typography') && <Route path='/typography' element={<TypographySettings token={token} />} />}
                {isAllowed('/product-taxonomy') && <Route path='/product-taxonomy' element={<ProductTaxonomy token={token} />} />}
                {isAllowed('/cms') && <Route path='/socials-settings' element={<SocialsSettings token={token} />} />}
                {isAllowed('/cms') && <Route path='/luxe-page' element={<LuxePage token={token} />} />}
                {isAllowed('/cms') && <Route path='/luxe-popup' element={<LuxePopup token={token} />} />}
                {isAllowed('/cms') && <Route path='/home-gift-offer' element={<HomeGiftOffer token={token} />} />}
                {isAllowed('/cms') && <Route path='/themes' element={<Themes token={token} />} />}
                {isAllowed('/stats') && <Route path='/stats' element={<Stats token={token} />} />}
                {isAllowed('/reset-data') && <Route path='/reset-data' element={<ResetData token={token} />} />}
                {isAllowed('/staff-tracking') && <Route path='/staff-tracking' element={<ComingSoon title='Staff Tracking' subtitle="Track staff activity and performance — this feature isn't live yet." />} />}
                {isAllowed('/user-tracking') && <Route path='/user-tracking' element={<UserTracking token={token} />} />}
                
                {/* Fallback for update if /list is allowed */}
                {isAllowed('/list') && <Route path='/update/:productId' element={<Update token={token} draftOwner={userEmail} />} />}
              </Routes>
              </Suspense>
            </div>
          </div>
        </>
      }
    </div>
  )
}

export default App
