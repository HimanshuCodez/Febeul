import { loadRazorpay } from '../utils/razorpay';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { isCouponExpired } from '../../../shared/couponValidity.js';
import { couponMatchesProductItems } from '../../../shared/couponScope.js';
import { motion as Motion, AnimatePresence } from 'framer-motion';
import {
  FaMapMarkerAlt,
  FaMoneyBillWave,
  FaCreditCard,
  FaShoppingBag,
  FaCheck,
  FaChevronRight,
  FaEdit,
  FaTimes,
  FaSearch,
  FaChevronDown,
  FaShieldAlt
} from 'react-icons/fa';
import useAuthStore from '../store/authStore';
import axios from 'axios';
import { toast } from 'react-hot-toast';
import { Link, useNavigate } from 'react-router-dom';
import Loader from '../components/Loader';
import GiftWrapModal from '../components/GiftWrapModal';
import CouponCodeInput from '../components/CouponCodeInput';
import { getProductLink } from '../utils/productLinks';

const backendUrl = import.meta.env.VITE_BACKEND_URL;

const countries = [
  "Afghanistan", "Albania", "Algeria", "Andorra", "Angola", "Antigua and Barbuda", "Argentina", "Armenia", "Australia", "Austria", "Azerbaijan",
  "Bahamas", "Bahrain", "Bangladesh", "Barbados", "Belarus", "Belgium", "Belize", "Benin", "Bhutan", "Bolivia", "Bosnia and Herzegovina", "Botswana", "Brazil", "Brunei", "Bulgaria", "Burkina Faso", "Burundi",
  "Cabo Verde", "Cambodia", "Cameroon", "Canada", "Central African Republic", "Chad", "Chile", "China", "Colombia", "Comoros", "Congo", "Costa Rica", "Croatia", "Cuba", "Cyprus", "Czech Republic",
  "Denmark", "Djibouti", "Dominica", "Dominican Republic",
  "East Timor", "Ecuador", "Egypt", "El Salvador", "Equatorial Guinea", "Eritrea", "Estonia", "Eswatini", "Ethiopia",
  "Fiji", "Finland", "France",
  "Gabon", "Gambia", "Georgia", "Germany", "Ghana", "Greece", "Grenada", "Guatemala", "Guinea", "Guinea-Bissau", "Guyana",
  "Haiti", "Honduras", "Hungary",
  "Iceland", "India", "Indonesia", "Iran", "Iraq", "Ireland", "Israel", "Italy", "Ivory Coast",
  "Jamaica", "Japan", "Jordan",
  "Kazakhstan", "Kenya", "Kiribati", "Korea, North", "Korea, South", "Kosovo", "Kuwait", "Kyrgyzstan",
  "Laos", "Latvia", "Lebanon", "Lesotho", "Liberia", "Libya", "Liechtenstein", "Lithuania", "Luxembourg",
  "Madagascar", "Malawi", "Malaysia", "Maldives", "Mali", "Malta", "Marshall Islands", "Mauritania", "Mauritius", "Mexico", "Micronesia", "Moldova", "Monaco", "Mongolia", "Montenegro", "Morocco", "Mozambique", "Myanmar",
  "Namibia", "Nauru", "Nepal", "Netherlands", "New Zealand", "Nicaragua", "Niger", "Nigeria", "North Macedonia", "Norway",
  "Oman",
  "Pakistan", "Palau", "Palestine", "Panama", "Papua New Guinea", "Paraguay", "Peru", "Philippines", "Poland", "Portugal",
  "Qatar",
  "Romania", "Russia", "Rwanda",
  "Saint Kitts and Nevis", "Saint Lucia", "Saint Vincent and the Grenadines", "Samoa", "San Marino", "Sao Tome and Principe", "Saudi Arabia", "Senegal", "Serbia", "Seychelles", "Sierra Leone", "Singapore", "Slovakia", "Slovenia", "Solomon Islands", "Somalia", "South Africa", "South Sudan", "Spain", "Sri Lanka", "Sudan", "Suriname", "Sweden", "Switzerland", "Syria",
  "Taiwan", "Tajikistan", "Tanzania", "Thailand", "Togo", "Tonga", "Trinidad and Tobago", "Tunisia", "Turkey", "Turkmenistan", "Tuvalu",
  "Uganda", "Ukraine", "United Arab Emirates", "United Kingdom", "United States", "Uruguay", "Uzbekistan",
  "Vanuatu", "Vatican City", "Venezuela", "Vietnam",
  "Yemen",
  "Zambia", "Zimbabwe"
];

const ORDER_SUCCESS_REDIRECT_DELAY_MS = 1600;

// Flipkart-style full-screen success tick — deliberately shows nothing
// beyond the checkmark itself before handing off to the order detail page.
const OrderPlacedOverlay = () => (
  <Motion.div
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    exit={{ opacity: 0 }}
    className="fixed inset-0 bg-white z-[200] flex flex-col items-center justify-center"
  >
    <Motion.div
      initial={{ scale: 0 }}
      animate={{ scale: 1 }}
      transition={{ type: 'spring', stiffness: 260, damping: 20 }}
      className="w-28 h-28 rounded-full bg-green-500 flex items-center justify-center shadow-xl"
    >
      <Motion.svg viewBox="0 0 24 24" className="w-14 h-14" fill="none">
        <Motion.path
          d="M5 13l4 4L19 7"
          stroke="white"
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.5, delay: 0.2, ease: 'easeInOut' }}
        />
      </Motion.svg>
    </Motion.div>
    <Motion.p
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.5 }}
      className="text-xl font-black text-gray-800 mt-6"
    >
      Order Placed!
    </Motion.p>
  </Motion.div>
);

// Shown the instant Razorpay hands control back to us, while we call
// verifyRazorpay server-side (~3-4s) — covers the gap so the user never
// sees a blank/frozen checkout page after paying.
const VerifyingPaymentOverlay = () => (
  <Motion.div
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    exit={{ opacity: 0 }}
    className="fixed inset-0 bg-white/95 backdrop-blur-sm z-[200] flex flex-col items-center justify-center px-6"
  >
    <div className="relative w-20 h-20 flex items-center justify-center">
      <Motion.div
        className="absolute inset-0 rounded-full border-4 border-[#f9d7d8]"
      />
      <Motion.div
        className="absolute inset-0 rounded-full border-4 border-transparent border-t-[#e8767a]"
        animate={{ rotate: 360 }}
        transition={{ duration: 0.9, repeat: Infinity, ease: 'linear' }}
      />
      <FaShieldAlt className="text-[#e8767a] text-2xl" />
    </div>
    <Motion.p
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.15 }}
      className="text-lg font-bold text-gray-800 mt-6 text-center"
    >
      Verifying your payment...
    </Motion.p>
    <Motion.p
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.25 }}
      className="text-sm text-gray-500 mt-2 text-center max-w-xs"
    >
      Please wait, do not refresh or close this window.
    </Motion.p>
  </Motion.div>
);

export default function CheckoutPage() {
  const { user, token, isAuthenticated, getProfile, siteSettings, fetchSiteSettings, getStateServiceability, getPincodeServiceability } = useAuthStore();
  const navigate = useNavigate();

  const [cartItems, setCartItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [cartLoadError, setCartLoadError] = useState(false);
  const [isSavingAddress, setIsSavingAddress] = useState(false);
  const [selectedAddress, setSelectedAddress] = useState(0);
  const [selectedPayment, setSelectedPayment] = useState('');
  const [step, setStep] = useState(1);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [razorpayKey, setRazorpayKey] = useState("");
  const [selectedGiftWrap, setSelectedGiftWrap] = useState(null);
  const [giftWrapUpdating, setGiftWrapUpdating] = useState(false);
  const [isGiftWrapModalOpen, setIsGiftWrapModalOpen] = useState(false);
  const [couponUpdating, setCouponUpdating] = useState(false);
  const [autoCouponUpdating, setAutoCouponUpdating] = useState(false);
  const removingCoupon = useRef(false);
  const autoCouponAttempt = useRef('');
  const autoCouponRequest = useRef(0);
  const [activeOffers, setActiveOffers] = useState([]);
  const [isPlacingOrder, setIsPlacingOrder] = useState(false);
  const [placedOrderId, setPlacedOrderId] = useState(null);
  const [isVerifyingPayment, setIsVerifyingPayment] = useState(false);

  const cartItemsForCoupon = cartItems.map(item => {
    const variation = item.variations?.find(variant => variant.color === item.color);
    const size = variation?.sizes?.find(size => size.size === item.size);
    return {
      productId: item._id, color: item.color, size: item.size,
      sku: item.sku || variation?.sku, price: item.price || size?.price || 0,
      quantity: item.quantity, appliedCoupon: item.appliedCoupon, discountAmount: item.discountAmount || 0,
      couponOfferType: item.couponOfferType || 'none',
    };
  });
  const couponCartKey = JSON.stringify(cartItemsForCoupon);

  const couponBusy = couponUpdating || autoCouponUpdating;
  const appliedCoupon = useMemo(() => {
    const codes = [...new Set(cartItems.map(item => item.appliedCoupon).filter(Boolean))];
    return codes.length ? { code: codes.join(', ') } : null;
  }, [cartItems]);

  useEffect(() => {
    fetchSiteSettings();
  }, [fetchSiteSettings]);

  // Address Form State
  const [addressName, setAddressName] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [addressLocality, setAddressLocality] = useState('');
  const [addressLandmark, setAddressLandmark] = useState('');
  const [addressCity, setAddressCity] = useState('');
  const [addressZip, setAddressZip] = useState('');
  const [addressCountry, setAddressCountry] = useState('India');
  const [addressPhone, setAddressPhone] = useState('');
  const [addressAlternatePhone, setAddressAlternatePhone] = useState('');
  const [addressState, setAddressState] = useState('');
  const [addressType, setAddressType] = useState('Home');
  const [saturdayDelivery, setSaturdayDelivery] = useState(true);
  const [sundayDelivery, setSundayDelivery] = useState(true);
  const [isWeekendAccordionOpen, setIsWeekendAccordionOpen] = useState(false);
  const [isPincodeLoading, setPincodeLoading] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState(null);

  // Searchable Country States
  const [countrySearch, setCountrySearch] = useState("");
  const [isCountryDropdownOpen, setIsCountryDropdownOpen] = useState(false);
  const countryDropdownRef = React.useRef(null);

  const filteredCountries = countries.filter(c =>
      c.toLowerCase().includes(countrySearch.toLowerCase())
  );

  // Close dropdown when clicking outside
  useEffect(() => {
      const handleClickOutside = (event) => {
          if (countryDropdownRef.current && !countryDropdownRef.current.contains(event.target)) {
              setIsCountryDropdownOpen(false);
          }
      };
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Fetch City/State from Pincode in Checkout
  useEffect(() => {
    const fetchPincodeDetails = async () => {
      if (addressZip.length === 6 && addressCountry === 'India') {
        setPincodeLoading(true);
        try {
          const response = await axios.get(`${backendUrl}/api/user/pincode-check/${addressZip}`);
          const data = response.data[0];

          if (data.Status === 'Success' && data.PostOffice && data.PostOffice.length > 0) {
            const { District, State } = data.PostOffice[0];
            setAddressCity(District);
            setAddressState(State);
            toast.success(`Detected: ${District}, ${State}`);

            const zoneInfo = getStateServiceability(State);
            const pinInfo = getPincodeServiceability(addressZip);
            if ((zoneInfo && zoneInfo.active === false) || (pinInfo && pinInfo.blockPincode)) {
              toast.error('This pincode is not currently serviceable.');
            } else if (pinInfo && pinInfo.blockCod) {
              toast('Cash on Delivery is not available in your area.', { icon: '⚠️' });
            }
          } else {
            toast.error("Invalid Pincode or no data found.");
          }
        } catch (error) {
          console.error("Pincode API error:", error);
          toast.error("Failed to fetch location.");
        } finally {
          setPincodeLoading(false);
        }
      }
    };

    fetchPincodeDetails();
  }, [addressZip, addressCountry, getPincodeServiceability, getStateServiceability]);

  // Fetch Razorpay Key
  useEffect(() => {
    const fetchRazorpayKey = async () => {
      try {
        const response = await axios.get(`${backendUrl}/api/order/get-key`);
        if (response.data.success) {
          setRazorpayKey(response.data.key);
        }
      } catch (error) {
        console.error("Failed to fetch razorpay key", error);
      }
    };
    fetchRazorpayKey();
  }, []);

  // Fetch Cart Items & Check Auth
  useEffect(() => {
    if (!isAuthenticated) {
      navigate('/auth');
    }

    const fetchCart = async () => {
      if (!user) return;
      try {
        const response = await axios.get(
          `${backendUrl}/api/cart/get`,
          { headers: { token } }
        );
        if (response.data.success) {
          setCartLoadError(false);
          setCartItems(response.data.cartItems);
          useAuthStore.getState().setCartItems(response.data.cartItems);
          setSelectedGiftWrap(response.data.giftWrap || null);
        } else {
          throw new Error('Unable to load checkout.');
        }
      } catch {
        setCartLoadError(true);
        toast.error("Failed to fetch cart.");
      } finally {
        setLoading(false);
      }
    };

    fetchCart();
  }, [isAuthenticated, user, navigate, token]);

  // Handle Address Form Visibility
  useEffect(() => {
    if (user && user.addresses && user.addresses.length === 0 && !showAddressForm) {
      setShowAddressForm(true);
    }
  }, [user, showAddressForm]);

  // Handle Coupon Validation on Payment Method Change
  useEffect(() => {
    if (selectedPayment && cartItemsForCoupon.some(item => item.appliedCoupon &&
      ((item.couponOfferType === 'prepaid' && selectedPayment !== 'card') ||
       (item.couponOfferType === 'cod' && selectedPayment !== 'cod')))) {
      handleCouponRemove().then(removed => {
        if (removed) toast.error('Coupon removed: It is not valid for the selected payment method.');
      }).catch(() => {});
    }
  }, [selectedPayment, couponCartKey]);

  // Fetch active, user-eligible offers (respects Luxe / specific-user restrictions server-side)
  useEffect(() => {
    const fetchOffers = async () => {
      if (!token) return;
      try {
        const response = await axios.get(`${backendUrl}/api/coupon/all`, { headers: { token } });
        if (response.data.success) {
          setActiveOffers(response.data.coupons.filter(c => c.isActive && c.userType !== 'membership' && !isCouponExpired(c)));
        }
      } catch (error) {
        console.error("Failed to fetch active offers", error);
      }
    };
    fetchOffers();
  }, [token]);

  const getBestOffer = (offerType) => {
    const candidates = activeOffers.filter(o => o.offerType === offerType && couponMatchesProductItems(o, cartItemsForCoupon));
    if (candidates.length === 0) return null;
    return candidates.reduce((best, curr) => (curr.discountValue > best.discountValue ? curr : best));
  };

  const bestPrepaidOffer = getBestOffer('prepaid');

  const formatDiscount = (offer) => offer.discountType === 'percentage' ? `${offer.discountValue}%` : `₹${offer.discountValue}`;

  // Auto-apply the best matching online/COD-only coupon the moment the user picks a payment method
  useEffect(() => {
    if (!selectedPayment || cartItems.length === 0) return;
    const attemptKey = JSON.stringify([token, selectedPayment, cartItemsForCoupon.map(({ productId, color, size, price, quantity }) => [productId, color, size, price, quantity])]);
    if (autoCouponAttempt.current === attemptKey) return;
    if (appliedCoupon) { autoCouponAttempt.current = attemptKey; return; }
    const offerType = selectedPayment === 'card' ? 'prepaid' : selectedPayment === 'cod' ? 'cod' : null;
    if (!offerType) return;

    const candidates = activeOffers
      .filter(o => o.offerType === offerType && couponMatchesProductItems(o, cartItemsForCoupon))
      .sort((a, b) => b.discountValue - a.discountValue);
    if (candidates.length === 0) return;
    autoCouponAttempt.current = attemptKey;

    let cancelled = false;
    const controller = new AbortController();
    const requestId = ++autoCouponRequest.current;
    setAutoCouponUpdating(true);
    (async () => {
      try {
        for (const offer of candidates) {
          if (cancelled) break;
          try {
            const response = await axios.post(`${backendUrl}/api/coupon/apply`,
              { code: offer.code, items: cartItemsForCoupon, userId: user._id, paymentMethod: selectedPayment },
              { headers: { token }, signal: controller.signal }
            );
            if (response.data.success && !cancelled && couponMatchesProductItems(response.data, cartItemsForCoupon)) {
              handleCouponApply(response.data);
              toast.success(`🎉 ${offer.code} auto-applied — you're saving ${formatDiscount(offer)}!`, { icon: '✨' });
              break;
            }
          } catch (error) {
            if (cancelled) break;
            if (!error.response || error.response.status === 409 || error.response.status >= 500) {
              setCartLoadError(true);
              break;
            }
            // Silently skip ineligible candidates during auto-apply.
          }
        }
      } finally {
        if (requestId === autoCouponRequest.current) setAutoCouponUpdating(false);
      }
    })();

    return () => { cancelled = true; controller.abort(); };
  }, [selectedPayment, couponCartKey, activeOffers, token]);

  // Combines the state-level "Active" toggle with pincode-level overrides
  // from Delivery Control to decide if an address can be delivered to at all.
  const isAddressServiceable = (addr) => {
    if (!addr) return true;
    const zoneInfo = getStateServiceability(addr.state);
    if (zoneInfo && zoneInfo.active === false) return false;
    const pinInfo = getPincodeServiceability(addr.zip);
    if (pinInfo && pinInfo.blockPincode) return false;
    return true;
  };

  const isCodBlockedForAddress = (addr) => {
    if (!addr) return false;
    const pinInfo = getPincodeServiceability(addr.zip);
    return !!(pinInfo && pinInfo.blockCod);
  };

  const handleCountrySelect = (c) => {
    setAddressCountry(c);
    setCountrySearch("");
    setIsCountryDropdownOpen(false);
  };

  const clearAddressForm = () => {
    setAddressName('');
    setAddressLine('');
    setAddressLocality('');
    setAddressLandmark('');
    setAddressCity('');
    setAddressZip('');
    setAddressState('');
    setAddressCountry('India');
    setAddressPhone('');
    setAddressAlternatePhone('');
    setAddressType('Home');
    setSaturdayDelivery(true);
    setSundayDelivery(true);
    setEditingAddressId(null);
  }

  const handleEditAddress = (addr) => {
    setAddressName(addr.name);
    setAddressLine(addr.address);
    setAddressLocality(addr.locality || '');
    setAddressLandmark(addr.landmark || '');
    setAddressCity(addr.city);
    setAddressZip(addr.zip);
    setAddressState(addr.state);
    setAddressCountry(addr.country);
    setAddressPhone(addr.phone);
    setAddressAlternatePhone(addr.alternatePhone || '');
    setAddressType(addr.addressType || 'Home');
    setSaturdayDelivery(addr.saturdayDelivery !== undefined ? addr.saturdayDelivery : true);
    setSundayDelivery(addr.sundayDelivery !== undefined ? addr.sundayDelivery : true);
    setEditingAddressId(addr._id);
    setShowAddressForm(true);
  }

  const handleAddAddress = async (e) => {
    e.preventDefault();
    if (isSavingAddress) return;

    if (!isAddressServiceable({ state: addressState, zip: addressZip })) {
      toast.error('This pincode is not currently serviceable.');
      return;
    }

    const addressData = {
        name: addressName,
        address: addressLine,
        locality: addressLocality,
        landmark: addressLandmark,
        city: addressCity,
        zip: addressZip,
        state: addressState,
        country: addressCountry,
        phone: addressPhone,
        alternatePhone: addressAlternatePhone,
        addressType: addressType,
        saturdayDelivery,
        sundayDelivery
    };

    setIsSavingAddress(true);
    try {
        let response;
        if (editingAddressId) {
            response = await axios.post(`${backendUrl}/api/user/update-address`,
                { userId: user._id, addressId: editingAddressId, address: addressData },
                { headers: { token } }
            );
        } else {
            response = await axios.post(`${backendUrl}/api/user/add-address`,
                { userId: user._id, address: addressData },
                { headers: { token } }
            );
        }

        if(response.data.success) {
            toast.success(editingAddressId ? "Address updated!" : "Address added!");
            await getProfile();
            setShowAddressForm(false);
            clearAddressForm();
        } else {
            toast.error(response.data.message);
        }
    } catch {
        toast.error(editingAddressId ? "Failed to update address." : "Failed to add address.");
    } finally {
        setIsSavingAddress(false);
    }
  }
    const subtotal = cartItems.reduce((sum, item) => {
        const selectedVariation = item.variations?.find(
            (v) => v.color === item.color
        );
        const itemPrice = selectedVariation?.sizes?.find(
            (s) => s.size === item.size
        )?.price;
        const actualPrice = item.price || itemPrice || 0; // Prioritize item.price if backend provides it directly, else use derived, fallback to 0

        return sum + (actualPrice * item.quantity);
    }, 0);

    const totalProductDiscount = cartItems.reduce((sum, item) => {
        return sum + (item.discountAmount || 0);
    }, 0);

    const isLuxeMember = user?.isLuxeMember && (user?.giftWrapsLeft > 0);

    let shippingCharge = 0;
    if (selectedPayment !== 'cod' && !user?.isLuxeMember && (subtotal - totalProductDiscount) < (siteSettings.shippingThreshold || 499)) {
        shippingCharge = siteSettings.defaultShippingCharge || 50.00;
    }

    const codCharge = selectedPayment === 'cod' ? (siteSettings.codCharge || 50.00) : 0;

    const giftWrapPrice = selectedGiftWrap ? (isLuxeMember ? 0 : selectedGiftWrap.price) : 0;

    const total = parseFloat((subtotal - totalProductDiscount + shippingCharge + codCharge + giftWrapPrice).toFixed(2));

    const selectedAddr = user?.addresses?.[selectedAddress];

    const addresses = user?.addresses || [];
    const codBlockedForSelectedAddress = isCodBlockedForAddress(selectedAddr);

  useEffect(() => {
    if (selectedPayment === 'cod' && isCodBlockedForAddress(addresses[selectedAddress])) {
      toast.error('Cash on Delivery is not available in your area.');
      setSelectedPayment('');
    }
  }, [selectedAddress]);

  const handleSelectGiftWrap = async (wrap) => {
    setGiftWrapUpdating(true);
    try {
      const { data } = await axios.post(`${backendUrl}/api/cart/add-giftwrap`, { giftWrapId: wrap._id, message: wrap.message }, { headers: { token } });
      if (!data.success || !data.giftWrap) throw new Error(data.message || 'Could not save your gift wrap.');
      setSelectedGiftWrap(data.giftWrap);
      toast.success(`${data.giftWrap.name} gift wrap added!`);
    } finally { setGiftWrapUpdating(false); }
  }

  const handleRemoveGiftWrap = async () => {
    setGiftWrapUpdating(true);
    try {
      const { data } = await axios.post(`${backendUrl}/api/cart/remove-giftwrap`, {}, { headers: { token } });
      if (!data.success) throw new Error(data.message || 'Could not remove gift wrap.');
      setSelectedGiftWrap(null);
    } catch (error) { toast.error(error.response?.data?.message || error.message); }
    finally { setGiftWrapUpdating(false); }
  };

  const handleCouponApply = (couponData) => {
    if (couponData && couponData.success && couponMatchesProductItems(couponData, cartItemsForCoupon)) {
        if (!Array.isArray(couponData.cartItems)) {
          setCartLoadError(true);
          throw new Error('Unable to refresh coupon totals. Please retry checkout.');
        }
        setCartItems(couponData.cartItems);
        useAuthStore.getState().setCartItems(couponData.cartItems);
    }
  }

  const handleCouponRemove = async () => {
    if (removingCoupon.current) return false;
    removingCoupon.current = true;
    setCouponUpdating(true);
    try {
      const { data } = await axios.post(`${backendUrl}/api/cart/remove-coupons`, {}, { headers: { token } });
      if (!data.success || !Array.isArray(data.cartItems)) throw new Error(data.message || 'Unable to refresh coupon totals.');
      if (useAuthStore.getState().token !== token) return false;
      setCartItems(data.cartItems);
      useAuthStore.getState().setCartItems(data.cartItems);
      return true;
    } catch (error) {
      setCartLoadError(true);
      throw error;
    } finally {
      removingCoupon.current = false;
      setCouponUpdating(false);
    }
  };

  const placeCodOrder = async () => {
    const orderItems = cartItems.map((item) => {
        const selectedVariation = item.variations?.find(
            (v) => v.color === item.color
        );
        const itemPrice = selectedVariation?.sizes?.find(
            (s) => s.size === item.size
        )?.price;
        const actualPrice = item.price || itemPrice || 0;

        const itemImage = selectedVariation?.images?.[0]; // Get the first image of the selected variation
        const actualImage = item.image || itemImage;

        return {
            productId: item._id, // Use item._id as it's the product ID
            quantity: item.quantity,
            size: item.size,
            name: item.name,
            image: actualImage, // Use item.image directly
            price: actualPrice, // Use item.price directly
            color: item.color,
            sku: selectedVariation?.sku, // Add SKU here
            discountAmount: item.discountAmount || 0,
            appliedCoupon: item.appliedCoupon || null
        }
    });
    const orderData = {
        userId: user._id,
        items: orderItems,
        amount: total,
        address: addresses[selectedAddress],
        giftWrap: selectedGiftWrap,
        couponDiscount: totalProductDiscount,
    }
    try {
        const response = await axios.post(`${backendUrl}/api/order/place`, orderData, { headers: { token } });
        if (response.data.success) {
            const newOrderId = response.data.order._id;
            setPlacedOrderId(newOrderId);
            setTimeout(() => {
                navigate(`/order-detail/${newOrderId}`);
            }, ORDER_SUCCESS_REDIRECT_DELAY_MS);
        } else {
            toast.error(response.data.message || "Failed to place order.");
        }
    } catch (error) {
        toast.error(error.response?.data?.message || "Failed to place order.");
    }
  }

  const handlePlaceOrder = async () => {
    if (isPlacingOrder || giftWrapUpdating || couponBusy) return;
    if (!selectedAddr || !selectedPayment || cartItems.length === 0 || cartLoadError) {
      toast.error('Please confirm your delivery address and payment method.');
      return;
    }

    if (total <= 0) {
      toast.error('Order amount must be greater than ₹0.');
      return;
    }

    if (!isAddressServiceable(addresses[selectedAddress])) {
      toast.error('This pincode is not currently serviceable.');
      return;
    }

    if (selectedPayment === 'cod' && isCodBlockedForAddress(addresses[selectedAddress])) {
      toast.error('Cash on Delivery is not available in your area.');
      return;
    }

    setIsPlacingOrder(true);
    try {
      if (selectedPayment === 'cod') {
        await placeCodOrder();
      } else if (selectedPayment === 'card') {
        await handleRazorpayPayment();
      }
    } finally {
      setIsPlacingOrder(false);
    }
  }

  const handleRazorpayPayment = async () => {
    try {
      const Razorpay = await loadRazorpay();
      const orderItems = cartItems.map((item) => {
        const selectedVariation = item.variations?.find(
            (v) => v.color === item.color
        );
        const itemPrice = selectedVariation?.sizes?.find(
            (s) => s.size === item.size
        )?.price;
        const actualPrice = item.price || itemPrice || 0;

        const itemImage = selectedVariation?.images?.[0]; // Get the first image of the selected variation
        const actualImage = item.image || itemImage;

        return {
            productId: item._id, // Use item._id as it's the product ID
            quantity: item.quantity,
            size: item.size,
            name: item.name,
            image: actualImage, // Use item.image directly
            price: actualPrice, // Use item.price directly
            color: item.color,
            sku: selectedVariation?.sku, // Add SKU here
            discountAmount: item.discountAmount || 0,
            appliedCoupon: item.appliedCoupon || null
        }
      });      const orderPayload = {
        userId: user._id,
        items: orderItems,
        amount: total,
        address: addresses[selectedAddress],
        giftWrap: selectedGiftWrap,
        couponDiscount: totalProductDiscount,
        currency: 'INR',
      };

      const orderResponse = await axios.post(`${backendUrl}/api/order/razorpay`, orderPayload, { headers: { token } });

      if (!orderResponse.data.success) {
        toast.error(orderResponse.data.message || "Order creation failed");
        return;
      }

      const { order } = orderResponse.data;

      const options = {
        key: razorpayKey,
        amount: order.amount,
        currency: "INR",
        name: "FEBEUL",
        description: "Order Payment",
        order_id: order.id,
        handler: async function (response) {
          setIsVerifyingPayment(true);
          try {
            const verifyResponse = await axios.post(
              `${backendUrl}/api/order/verifyRazorpay`,
              {
                userId: user._id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_signature: response.razorpay_signature,
              },
              { headers: { token } }
            );

            if (verifyResponse.data.success) {
              const newOrderId = order.receipt;
              setPlacedOrderId(newOrderId);
              setTimeout(() => {
                navigate(`/order-detail/${newOrderId}`);
              }, ORDER_SUCCESS_REDIRECT_DELAY_MS);
            } else {
              setIsVerifyingPayment(false);
              toast.error("Payment verification failed.");
            }
          } catch {
            setIsVerifyingPayment(false);
            toast.error("Payment verification failed.");
          }
        },
        prefill: {
          name: user.name,
          email: user.email,
          contact: user.mobile,
        },
        theme: {
          color: "#f9aeaf",
        },
        modal: {
          ondismiss: function () {
            toast('Payment cancelled. Your order was not placed.', { icon: '⚠️' });
          },
        },
      };

      const rzp = new Razorpay(options);
      rzp.open();
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || "Payment failed. Please try again.");
    }
  };

  if (loading) return <Loader />;

  if (cartLoadError || cartItems.length === 0) return (
    <main className="min-h-screen bg-[#f9aeaf] py-8 px-4">
      <div className="max-w-6xl mx-auto bg-white rounded-lg shadow-md p-6 text-center">
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-800 mb-6">Checkout</h1>
        <h2 className="text-xl font-bold text-gray-800">{cartLoadError ? 'We couldn’t load your checkout' : 'Your cart is empty'}</h2>
        <p className="mt-3 text-sm text-gray-600">{cartLoadError ? 'Please refresh to try again. Your order has not been placed.' : 'Add items to your cart before continuing.'}</p>
        {cartLoadError ? <button type="button" onClick={() => window.location.reload()} className="mt-6 bg-[#e8767a] text-white rounded-lg py-3 px-6">Retry checkout</button> : <Link to="/" className="inline-block mt-6 bg-[#e8767a] text-white rounded-lg py-3 px-6">Continue Shopping</Link>}
      </div>
    </main>
  );

  return (
    <main className="min-h-screen bg-[#f9aeaf] py-8 px-4">
      <AnimatePresence>
        {placedOrderId ? (
          <OrderPlacedOverlay key="order-placed" />
        ) : isVerifyingPayment ? (
          <VerifyingPaymentOverlay key="verifying-payment" />
        ) : null}
      </AnimatePresence>
      <GiftWrapModal
        isOpen={isGiftWrapModalOpen}
        onClose={() => setIsGiftWrapModalOpen(false)}
        onSelect={handleSelectGiftWrap}
      />
      <div className="max-w-6xl mx-auto">
        <Motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white rounded-lg shadow-md p-6 mb-6"
        >
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-800">Checkout</h1>
          <div className="flex items-center mt-4 text-[11px] sm:text-sm overflow-x-auto">
            <span className={`flex items-center shrink-0 ${step >= 1 ? 'text-[#e8767a]' : 'text-gray-400'}`}>
              <span className={`w-6 h-6 sm:w-8 sm:h-8 rounded-full flex items-center justify-center mr-1.5 sm:mr-2 shrink-0 ${step >= 1 ? 'bg-[#e8767a] text-white' : 'bg-gray-200'}`}>
                {step > 1 ? <FaCheck size={12} /> : '1'}
              </span>
              Address
            </span>
            <FaChevronRight className="mx-1.5 sm:mx-4 text-gray-400 shrink-0" size={12} />
            <span className={`flex items-center shrink-0 ${step >= 2 ? 'text-[#e8767a]' : 'text-gray-400'}`}>
              <span className={`w-6 h-6 sm:w-8 sm:h-8 rounded-full flex items-center justify-center mr-1.5 sm:mr-2 shrink-0 ${step >= 2 ? 'bg-[#e8767a] text-white' : 'bg-gray-200'}`}>
                {step > 2 ? <FaCheck size={12} /> : '2'}
              </span>
              Payment
            </span>
            <FaChevronRight className="mx-1.5 sm:mx-4 text-gray-400 shrink-0" size={12} />
            <span className={`flex items-center shrink-0 ${step >= 3 ? 'text-[#e8767a]' : 'text-gray-400'}`}>
              <span className={`w-6 h-6 sm:w-8 sm:h-8 rounded-full flex items-center justify-center mr-1.5 sm:mr-2 shrink-0 ${step >= 3 ? 'bg-[#e8767a] text-white' : 'bg-gray-200'}`}>
                3
              </span>
              Review
            </span>
          </div>
        </Motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <Motion.div
              variants={{
                hidden: { opacity: 0, y: 20 },
                visible: { opacity: 1, y: 0, transition: { duration: 0.4 } }
              }}
              initial="hidden"
              animate="visible"
              className="bg-white rounded-lg shadow-md p-6"
            >
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-xl font-bold text-gray-800 flex items-center">
                  <FaMapMarkerAlt className="mr-2 text-[#e8767a]" />
                  Delivery Address
                </h2>
                {step > 1 && (
                  <button
                    aria-label="Change delivery address"
                    onClick={() => setStep(1)}
                    className="text-[#e8767a] hover:text-[#d5666a] flex items-center text-sm"
                  >
                    <FaEdit className="mr-1" /> Change
                  </button>
                )}
              </div>

              {step === 1 ? (
                showAddressForm ? (
                    <form onSubmit={handleAddAddress} className="space-y-4">
                        <div className="flex items-center justify-between">
                            <h3 className='font-semibold text-lg'>{editingAddressId ? 'Update Address' : 'Add a new address'}</h3>
                            <button
                                type="button"
                                onClick={() => { setShowAddressForm(false); clearAddressForm(); }}
                                className="text-gray-500 hover:text-gray-700 flex items-center text-sm"
                            >
                                <FaTimes className="mr-1" /> Back
                            </button>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <input type="text" aria-label="Full name" placeholder="Full Name" value={addressName} onChange={e => setAddressName(e.target.value)} className="w-full p-2 border rounded" required />
                          <div className="grid grid-cols-2 gap-2">
                            <input type="tel" aria-label="Phone number" placeholder="Phone Number" value={addressPhone} onChange={e => setAddressPhone(e.target.value)} className="w-full p-2 border rounded" required pattern="[0-9]{10}" title="Phone number must be 10 digits." />
                            <input type="tel" aria-label="Alternate phone" placeholder="Alt. Phone" value={addressAlternatePhone} onChange={e => setAddressAlternatePhone(e.target.value)} className="w-full p-2 border rounded" pattern="[0-9]{10}" title="Phone number must be 10 digits." />
                          </div>
                        </div>
                        <input type="text" aria-label="House number & building" placeholder="House No., Building Name" value={addressLine} onChange={e => setAddressLine(e.target.value)} className="w-full p-2 border rounded" required />
                        <input type="text" aria-label="Area & street" placeholder="Road name, Area, Colony" value={addressLocality} onChange={e => setAddressLocality(e.target.value)} className="w-full p-2 border rounded" required />
                        <input type="text" aria-label="Landmark" placeholder="Nearby Landmark (Optional)" value={addressLandmark} onChange={e => setAddressLandmark(e.target.value)} className="w-full p-2 border rounded" />

                        <div className="grid grid-cols-2 gap-4 mt-2">
                            <input type="text" aria-label="Pincode" placeholder="ZIP Code" value={addressZip} onChange={e => setAddressZip(e.target.value)} className="w-full p-2 border rounded" required pattern="[0-9]{6}" title="ZIP Code must be 6 digits." />

                            {/* Searchable Country Dropdown */}
                            <div className="relative" ref={countryDropdownRef}>
                                <div
                                    className="w-full p-2 border rounded flex items-center justify-between cursor-pointer bg-white"
                                    onClick={() => setIsCountryDropdownOpen(!isCountryDropdownOpen)}
                                >
                                    <span className="truncate">{addressCountry || "Select Country"}</span>
                                    <FaChevronDown size={14} className={`transition-transform ${isCountryDropdownOpen ? 'rotate-180' : ''} text-gray-400`} />
                                </div>

                                {isCountryDropdownOpen && (
                                    <div className="absolute bottom-full mb-1 left-0 w-full bg-white border border-gray-300 rounded-lg shadow-xl z-[60] overflow-hidden flex flex-col max-h-60">
                                        <div className="p-2 border-b bg-gray-50 flex items-center gap-2">
                                            <FaSearch size={12} className="text-gray-400" />
                                            <input
                                                type="text"
                                                placeholder="Search country..."
                                                className="bg-transparent border-none outline-none text-sm w-full"
                                                value={countrySearch}
                                                onChange={(e) => setCountrySearch(e.target.value)}
                                                autoFocus
                                                onClick={(e) => e.stopPropagation()}
                                            />
                                        </div>
                                        <div className="overflow-y-auto flex-1">
                                            {filteredCountries.length > 0 ? (
                                                filteredCountries.map((c) => (
                                                    <div
                                                        key={c}
                                                        className={`px-3 py-2 text-sm cursor-pointer hover:bg-pink-50 transition-colors ${addressCountry === c ? 'bg-pink-100 text-pink-700 font-medium' : ''}`}
                                                        onClick={() => handleCountrySelect(c)}
                                                    >
                                                        {c}
                                                    </div>
                                                ))
                                            ) : (
                                                <div className="px-3 py-2 text-sm text-gray-500">No country found</div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4 mt-2">
                            {/* State Input */}
                            <div className="relative">
                                <input
                                    type="text"
                                    aria-label="State" placeholder="State"
                                    value={addressState}
                                    onChange={e => { setAddressState(e.target.value); setAddressCity(''); }}
                                    required
                                    className="w-full p-2 border rounded"
                                />
                            </div>

                            {/* City Input */}
                            <div className="relative">
                                <input
                                    type="text"
                                    aria-label="City" placeholder="City"
                                    value={addressCity}
                                    onChange={e => setAddressCity(e.target.value)}
                                    required
                                    className="w-full p-2 border rounded"
                                />
                            </div>
                        </div>

                        <div className="mt-2">
                            <label className="block text-sm font-medium text-gray-700 mb-2">Address Type</label>
                            <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:gap-4">
                                {['Home', 'Business', 'Other'].map((type) => (
                                    <label key={type} className="flex items-center cursor-pointer min-w-0">
                                        <input
                                            type="radio"
                                            name="addressType"
                                            value={type}
                                            checked={addressType === type}
                                            onChange={e => setAddressType(e.target.value)}
                                            className="sr-only"
                                        />
                                        <div className={`w-full sm:w-auto text-center px-2 sm:px-4 py-2 rounded-full border text-xs sm:text-sm truncate transition-colors ${
                                            addressType === type
                                                ? 'bg-[#e8767a] border-[#e8767a] text-white'
                                                : 'bg-white border-gray-300 text-gray-700 hover:border-[#e8767a]'
                                        }`}>
                                            {type === 'Home' ? 'House/Apartment' : type}
                                        </div>
                                    </label>
                                ))}
                            </div>
                        </div>

                        <div className="mt-4 border rounded-lg overflow-hidden">
                            <button
                                type="button"
                                onClick={() => setIsWeekendAccordionOpen(!isWeekendAccordionOpen)}
                                className="w-full flex items-center justify-between p-3 bg-gray-50 hover:bg-gray-100 transition-colors"
                            >
                                <div className="text-left">
                                    <label className="block text-sm font-bold text-gray-700">Weekend Deliveries</label>
                                    <p className="text-[10px] text-gray-500">Can you receive deliveries at this address on weekends?</p>
                                </div>
                                <FaChevronDown size={14} className={`text-gray-400 transition-transform ${isWeekendAccordionOpen ? 'rotate-180' : ''}`} />
                            </button>

                            {isWeekendAccordionOpen && (
                                <div className="p-3 bg-white border-t space-y-3 animate-in fade-in slide-in-from-top-2 duration-200">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3">
                                        <div className="flex items-center justify-between gap-2 p-2.5 border rounded-lg bg-gray-50/50">
                                            <span className="text-xs font-medium text-gray-700 shrink-0">Saturdays</span>
                                            <div className="flex bg-white rounded-md border p-1 shadow-sm shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={() => setSaturdayDelivery(true)}
                                                    className={`px-2.5 sm:px-3 py-1 text-[10px] font-bold rounded transition-all ${saturdayDelivery ? 'bg-[#e8767a] text-white shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                                                >
                                                    YES
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setSaturdayDelivery(false)}
                                                    className={`px-2.5 sm:px-3 py-1 text-[10px] font-bold rounded transition-all ${!saturdayDelivery ? 'bg-[#e8767a] text-white shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                                                >
                                                    NO
                                                </button>
                                            </div>
                                        </div>

                                        <div className="flex items-center justify-between gap-2 p-2.5 border rounded-lg bg-gray-50/50">
                                            <span className="text-xs font-medium text-gray-700 shrink-0">Sundays</span>
                                            <div className="flex bg-white rounded-md border p-1 shadow-sm shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={() => setSundayDelivery(true)}
                                                    className={`px-2.5 sm:px-3 py-1 text-[10px] font-bold rounded transition-all ${sundayDelivery ? 'bg-[#e8767a] text-white shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                                                >
                                                    YES
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setSundayDelivery(false)}
                                                    className={`px-2.5 sm:px-3 py-1 text-[10px] font-bold rounded transition-all ${!sundayDelivery ? 'bg-[#e8767a] text-white shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                                                >
                                                    NO
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>

                        <button type="submit" disabled={isSavingAddress || isPincodeLoading} className="w-full bg-[#e8767a] hover:bg-[#d5666a] text-white font-bold py-3 px-6 rounded-lg transition-colors mt-4 disabled:cursor-not-allowed disabled:opacity-50">{isSavingAddress ? 'Saving address…' : editingAddressId ? 'Update Address' : 'Save Address'}</button>
                    </form>
                ) : (
                <div className="space-y-3">
                  {addresses.map((addr, idx) => (
                    <Motion.div
                      key={addr._id}
                      role="radio"
                      aria-label={`Deliver to ${addr.name}, ${addr.address}`}
                      aria-checked={selectedAddress === idx}
                      aria-disabled={!isAddressServiceable(addr)}
                      tabIndex={isAddressServiceable(addr) ? 0 : -1}
                      onKeyDown={event => {
                        if (event.target === event.currentTarget && ['Enter', ' '].includes(event.key)) {
                          event.preventDefault();
                          event.currentTarget.click();
                        }
                      }}
                      variants={{hidden: { opacity: 0, x: -20 }, visible: { opacity: 1, x: 0 }}}
                      whileHover={{ scale: 1.02 }}
                      onClick={() => {
                        if (!isAddressServiceable(addr)) {
                          toast.error('This pincode is not currently serviceable.');
                          return;
                        }
                        setSelectedAddress(idx);
                      }}
                      className={`border-2 rounded-lg p-4 cursor-pointer transition-all ${
                        selectedAddress === idx
                          ? 'border-[#e8767a] bg-[#fff5f5]'
                          : 'border-gray-200 hover:border-[#f9aeaf]'
                      }`}
                    >
                       <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 mb-1">
                            <p className="font-bold text-gray-800 break-words">{addr.name}</p>
                            <span className="px-2 py-0.5 bg-gray-100 text-gray-600 text-[10px] rounded-full uppercase font-bold border shrink-0">
                                {addr.addressType === 'Home' ? 'House/Apartment' : addr.addressType}
                            </span>
                          </div>
                          <p className="text-gray-600 text-sm break-words">{addr.address}, {addr.locality}</p>
                          {addr.landmark && <p className="text-gray-500 text-xs italic break-words">Landmark: {addr.landmark}</p>}
                          <p className="text-gray-600 text-sm break-words">{addr.zip}, {addr.city}</p>
                          <p className="text-gray-600 text-sm break-words">{addr.state}, {addr.country}</p>
                          <p className="text-gray-600 text-sm mt-1 break-words">Phone: {addr.phone}{addr.alternatePhone ? `, ${addr.alternatePhone}` : ''}</p>
                        </div>
                        <div className="flex flex-col items-end gap-2 shrink-0">
                            {selectedAddress === idx && (
                            <Motion.div
                                initial={{ scale: 0 }}
                                animate={{ scale: 1 }}
                                className="w-6 h-6 bg-[#e8767a] rounded-full flex items-center justify-center"
                            >
                                <FaCheck className="text-white text-xs" />
                            </Motion.div>
                            )}
                            <button
                                aria-label={`Edit address for ${addr.name}`}
                                onClick={(e) => { e.stopPropagation(); handleEditAddress(addr); }}
                                className="text-[#e8767a] hover:text-[#d5666a] text-xs font-semibold underline"
                            >
                                Edit
                            </button>
                        </div>
                      </div>
                    </Motion.div>
                  ))}
                  <button onClick={() => { clearAddressForm(); setShowAddressForm(true); }} className="text-blue-600 mt-2">Add a new address</button>
                  <Motion.button
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    disabled={!selectedAddr || !isAddressServiceable(selectedAddr)}
                    onClick={() => {
                      if (!isAddressServiceable(addresses[selectedAddress])) {
                        toast.error('This pincode is not currently serviceable.');
                        return;
                      }
                      setStep(2);
                    }}
                    className="w-full bg-[#e8767a] hover:bg-[#d5666a] text-white font-bold py-3 px-6 rounded-lg transition-colors mt-4"
                  >
                    Use this address
                  </Motion.button>
                </div>
                )
              ) : (
                addresses.length > 0 &&
                <Motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="border-2 border-[#e8767a] bg-[#fff5f5] rounded-lg p-4"
                >
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <p className="font-bold text-gray-800 break-words">{addresses[selectedAddress].name}</p>
                    <span className="px-2 py-0.5 bg-white text-[#e8767a] text-[10px] rounded-full uppercase font-bold border border-[#e8767a] shrink-0">
                        {addresses[selectedAddress].addressType === 'Home' ? 'House/Apartment' : addresses[selectedAddress].addressType}
                    </span>
                  </div>
                  <p className="text-gray-600 text-sm break-words">{addresses[selectedAddress].address}, {addresses[selectedAddress].locality}</p>
                  {addresses[selectedAddress].landmark && <p className="text-gray-500 text-xs italic break-words">Landmark: {addresses[selectedAddress].landmark}</p>}
                  <p className="text-gray-600 text-sm break-words">{addresses[selectedAddress].zip}, {addresses[selectedAddress].city}</p>
                  <p className="text-gray-600 text-sm break-words">{addresses[selectedAddress].state}, {addresses[selectedAddress].country}</p>
                  <p className="text-gray-600 text-sm mt-1 break-words">Phone: {addresses[selectedAddress].phone}{addresses[selectedAddress].alternatePhone ? `, ${addresses[selectedAddress].alternatePhone}` : ''}</p>
                </Motion.div>
              )}
            </Motion.div>

            {step >= 2 && (
              <Motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4 }}
                className="bg-white rounded-lg shadow-md p-6"
              >
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-xl font-bold text-gray-800 flex items-center">
                    <FaCreditCard className="mr-2 text-[#e8767a]" />
                    Payment Method
                  </h2>
                  {step > 2 && (
                    <button
                      aria-label="Change payment method"
                      onClick={() => setStep(2)}
                      className="text-[#e8767a] hover:text-[#d5666a] flex items-center text-sm"
                    >
                      <FaEdit className="mr-1" /> Change
                    </button>
                  )}
                </div>

                {step === 2 ? (
                  <div className="space-y-3">
                    {bestPrepaidOffer && (
                      <Motion.div
                        initial={{ opacity: 0, y: -10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="relative overflow-hidden rounded-lg p-3 flex items-center gap-3 text-white shadow-lg"
                        style={{ background: 'linear-gradient(120deg, #f97316, #ec4899, #a855f7, #f97316)', backgroundSize: '300% 100%' }}
                      >
                        <Motion.div
                          className="absolute inset-0"
                          style={{ background: 'inherit', backgroundSize: 'inherit' }}
                          animate={{ backgroundPosition: ['0% 50%', '100% 50%', '0% 50%'] }}
                          transition={{ duration: 5, repeat: Infinity, ease: 'linear' }}
                        />
                        <Motion.span
                          className="relative text-2xl"
                          animate={{ rotate: [0, 15, -15, 0] }}
                          transition={{ duration: 1.6, repeat: Infinity }}
                        >
                          ⚡
                        </Motion.span>
                        <div className="relative">
                          <p className="font-black text-sm leading-tight">Pay Online & Save {formatDiscount(bestPrepaidOffer)}!</p>
                          <p className="text-[11px] opacity-90 leading-tight">Applied instantly with UPI / Card / Net Banking</p>
                        </div>
                      </Motion.div>
                    )}

                    <Motion.div
                      whileHover={{ scale: 1.02 }}
                      role="radio"
                      aria-label="UPI / Net Banking / Card"
                      aria-checked={selectedPayment === 'card'}
                      tabIndex={0}
                      onKeyDown={event => {
                        if (['Enter', ' '].includes(event.key)) { event.preventDefault(); setSelectedPayment('card'); }
                      }}
                      onClick={() => setSelectedPayment('card')}
                      className={`relative border-2 rounded-lg p-4 cursor-pointer transition-all ${
                        selectedPayment === 'card'
                          ? 'border-[#e8767a] bg-[#fff5f5]'
                          : bestPrepaidOffer ? 'border-orange-300 hover:border-[#f9aeaf]' : 'border-gray-200 hover:border-[#f9aeaf]'
                      }`}
                    >
                      {bestPrepaidOffer && selectedPayment !== 'card' && (
                        <Motion.span
                          animate={{ scale: [1, 1.12, 1] }}
                          transition={{ duration: 1.2, repeat: Infinity }}
                          className="absolute -top-2 -right-2 bg-gradient-to-r from-orange-500 to-pink-500 text-white text-[10px] font-black px-2 py-1 rounded-full shadow-lg"
                        >
                          SAVE {formatDiscount(bestPrepaidOffer)}
                        </Motion.span>
                      )}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center">
                          <FaCreditCard className="text-2xl text-[#e8767a] mr-3" />
                          <div>
                            <p className="font-bold text-gray-800">Upi / Net Banking / Card</p>
                            <p className="text-sm text-gray-600">Pay with your via payment gateway</p>
                          </div>
                        </div>
                        {selectedPayment === 'card' && (
                          <Motion.div
                            initial={{ scale: 0 }}
                            animate={{ scale: 1 }}
                            className="w-6 h-6 bg-[#e8767a] rounded-full flex items-center justify-center"
                          >
                            <FaCheck className="text-white text-xs" />
                          </Motion.div>
                        )}
                      </div>
                    </Motion.div>

                    <Motion.div
                      whileHover={!codBlockedForSelectedAddress ? { scale: 1.02 } : {}}
                      role="radio"
                      aria-label="Cash on Delivery"
                      aria-checked={selectedPayment === 'cod'}
                      aria-disabled={codBlockedForSelectedAddress}
                      tabIndex={codBlockedForSelectedAddress ? -1 : 0}
                      onKeyDown={event => {
                        if (!codBlockedForSelectedAddress && ['Enter', ' '].includes(event.key)) { event.preventDefault(); setSelectedPayment('cod'); }
                      }}
                      onClick={() => {
                        if (codBlockedForSelectedAddress) {
                          toast.error('Cash on Delivery is not available in your area.');
                          return;
                        }
                        setSelectedPayment('cod');
                      }}
                      className={`border-2 rounded-lg p-4 transition-all ${
                        codBlockedForSelectedAddress
                          ? 'border-gray-200 bg-gray-50 cursor-not-allowed opacity-60'
                          : selectedPayment === 'cod'
                            ? 'border-[#e8767a] bg-[#fff5f5] cursor-pointer'
                            : 'border-gray-200 hover:border-[#f9aeaf] cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center">
                          <FaMoneyBillWave className={`text-2xl mr-3 ${codBlockedForSelectedAddress ? 'text-gray-400' : 'text-[#e8767a]'}`} />
                          <div>
                            <p className="font-bold text-gray-800">Cash on Delivery</p>
                            <p className="text-sm text-gray-600">
                              {codBlockedForSelectedAddress ? 'COD not available in your area' : 'Pay with cash when you receive'}
                            </p>
                            {bestPrepaidOffer && !codBlockedForSelectedAddress && (
                              <Motion.p
                                animate={{ opacity: [0.6, 1, 0.6] }}
                                transition={{ duration: 1.8, repeat: Infinity }}
                                className="text-[10px] text-orange-500 font-bold mt-1"
                              >
                                😬 You're missing {formatDiscount(bestPrepaidOffer)} off by choosing COD
                              </Motion.p>
                            )}
                          </div>
                        </div>
                        {selectedPayment === 'cod' && !codBlockedForSelectedAddress && (
                          <Motion.div
                            initial={{ scale: 0 }}
                            animate={{ scale: 1 }}
                            className="w-6 h-6 bg-[#e8767a] rounded-full flex items-center justify-center"
                          >
                            <FaCheck className="text-white text-xs" />
                          </Motion.div>
                        )}
                      </div>
                    </Motion.div>

                    <Motion.button
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                      onClick={() => selectedPayment && setStep(3)}
                      disabled={couponBusy || !selectedPayment || (selectedPayment === 'cod' && codBlockedForSelectedAddress)}
                      className={`w-full font-bold py-3 px-6 rounded-lg transition-colors mt-4 ${
                        selectedPayment
                          ? 'bg-[#e8767a] hover:bg-[#d5666a] text-white'
                          : 'bg-gray-300 text-gray-500 cursor-not-allowed'
                      }`}
                    >
                      Continue
                    </Motion.button>
                  </div>
                ) : (
                  <Motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="border-2 border-[#e8767a] bg-[#fff5f5] rounded-lg p-4 flex items-center"
                  >
                    {selectedPayment === 'card' ? (
                      <>
                        <FaCreditCard className="text-2xl text-[#e8767a] mr-3" />
                        <div>
                          <p className="font-bold text-gray-800">Upi / Net Banking / Card</p>
                          <p className="text-sm text-gray-600">Payment Gateway</p>
                        </div>
                      </>
                    ) : (
                      <>
                        <FaMoneyBillWave className="text-2xl text-[#e8767a] mr-3" />
                        <div>
                          <p className="font-bold text-gray-800">Cash on Delivery</p>
                          <p className="text-sm text-gray-600">Pay on delivery</p>
                        </div>
                      </>
                    )}
                  </Motion.div>
                )}
              </Motion.div>
            )}
          </div>

          <div className="lg:col-span-1">
            <Motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              className="bg-white rounded-lg shadow-md p-6 sticky top-8"
              role="complementary"
              aria-label="Order Summary"
            >
              <h2 className="text-xl font-bold text-gray-800 flex items-center mb-4">
                <FaShoppingBag className="mr-2 text-[#e8767a]" />
                Order Summary
              </h2>

              <div className="space-y-3 mb-4">
                {cartItems.map(item => {
                  const selectedVariation = item.variations?.find(v => v.color === item.color);
                  const selectedSizePrice = selectedVariation?.sizes?.find(s => s.size === item.size)?.price;

                  const actualPrice = item.price || selectedSizePrice || 0; // Use 0 as fallback if price is still not found
                  const actualImage = selectedVariation?.images?.[0] || item.variations?.[0]?.images?.[0]; // Fallback to first variation's first image

                  return (
                    <div key={item._id + item.size + item.color} className="flex items-start justify-between gap-2 text-sm">
                        <div className="flex items-start flex-1 min-w-0">
                        <img src={actualImage} className="w-10 h-10 object-cover mr-2 rounded shrink-0" />
                        <div className="min-w-0">
                            <p className="text-gray-800 font-medium break-words">
                              <Link to={getProductLink(item._id, { ...selectedVariation, ...item })} className="hover:underline">
                                {item.name}
                              </Link>
                            </p>
                            <p className="text-gray-500 text-xs">Qty: {item.quantity}</p>
                        </div>
                        </div>
                        <p className="font-bold text-gray-800 shrink-0 whitespace-nowrap">₹{(actualPrice * item.quantity).toFixed(2)}</p>
                    </div>
                  )
                })}
              </div>

              {/* Coupon Application */}
              <div className="mb-4">
                <CouponCodeInput
                  items={cartItemsForCoupon}
                  onCouponApply={handleCouponApply}
                  onCouponRemove={handleCouponRemove}
                  onCouponFailure={() => setCartLoadError(true)}
                  onBusyChange={setCouponUpdating}
                  busy={couponBusy}
                  selectedPayment={selectedPayment}
                  appliedCoupon={appliedCoupon}
                />
              </div>


              <div className="border-t pt-4 mt-6 space-y-2 text-sm">
                <div className="flex justify-between text-gray-600">
                  <span>Subtotal</span>
                  <span>₹{subtotal.toFixed(2)}</span>
                </div>
                {totalProductDiscount > 0 && (
                    <div className="flex justify-between text-green-600 font-semibold">
                        <span>Coupon Discount</span>
                        <span>- ₹{totalProductDiscount.toFixed(2)}</span>
                    </div>
                )}
                <div className="flex justify-between text-gray-600">
                  <span>Shipping</span>
                  {shippingCharge > 0 ? (
                    <span>₹{shippingCharge.toFixed(2)}</span>
                  ) : (
                    <span>FREE</span>
                  )}
                </div>
                {codCharge > 0 && (
                  <div className="flex justify-between text-gray-600">
                    <span>COD Charges</span>
                    <span>₹{codCharge.toFixed(2)}</span>
                  </div>
                )}
                {selectedGiftWrap && (
                  <div className="flex justify-between items-start gap-2 text-gray-600">
                    <div className="min-w-0">
                      <span>Gift Wrap:</span>
                      <p className="text-xs break-words">{selectedGiftWrap.name}</p>
                      {selectedGiftWrap.message && (
                        <p className="text-xs italic text-gray-500 whitespace-pre-wrap break-words">"{selectedGiftWrap.message}"</p>
                      )}
                    </div>
                    <div className='flex items-center gap-2 shrink-0'>
                    <span>{giftWrapPrice === 0 ? 'Free' : `₹${giftWrapPrice.toFixed(2)}`}</span>
                    <button aria-label="Remove gift wrap" disabled={giftWrapUpdating || isPlacingOrder} onClick={handleRemoveGiftWrap} className="text-red-500 hover:text-red-700 text-xs">
                        <FaTimes/>
                    </button>
                    </div>
                  </div>
                )}

                {/* <div className="flex justify-between text-gray-600">
                  <span>Taxable Value</span>
                  <span>₹{taxableValue.toFixed(2)}</span>
                </div> */}
                {/* {isDelhi ? (
                  <>
                    <div className="flex justify-between text-gray-500 text-xs">
                      <span>CGST (2.5%)</span>
                      <span>₹{cgst.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between text-gray-500 text-xs">
                      <span>SGST (2.5%)</span>
                      <span>₹{sgst.toFixed(2)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between text-gray-500 text-xs">
                    <span>IGST (5%)</span>
                    <span>₹{igst.toFixed(2)}</span>
                  </div>
                )} */}

                <div className="border-t pt-2 flex justify-between text-lg font-bold text-gray-800">
                  <span>Total(including taxes)</span>
                  <span aria-label="Order total" className="text-[#e8767a]">₹{total.toFixed(2)}</span>
                </div>
              </div>

              {!selectedGiftWrap && (
                 <Motion.button
                 onClick={() => setIsGiftWrapModalOpen(true)}
                 whileHover={{ scale: 1.05 }}
                 className="w-full bg-gray-200 hover:bg-gray-300 text-gray-800 font-bold py-2 px-4 rounded-lg transition-colors mt-4 text-sm"
               >
                 Add Gift Wrap?
               </Motion.button>
              )}

              {step === 3 && (
                <Motion.button
                  onClick={handlePlaceOrder}
                  disabled={isPlacingOrder || giftWrapUpdating || couponBusy || !selectedAddr || !selectedPayment || (selectedPayment === 'cod' && codBlockedForSelectedAddress) || !isAddressServiceable(selectedAddr) || total <= 0}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  whileHover={!isPlacingOrder && total > 0 ? { scale: 1.05 } : {}}
                  whileTap={!isPlacingOrder && total > 0 ? { scale: 0.95 } : {}}
                  className={`w-full font-bold py-3 px-6 rounded-lg transition-colors mt-6 ${
                    isPlacingOrder || total <= 0
                      ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                      : 'bg-[#e8767a] hover:bg-[#d5666a] text-white'
                  }`}
                >
                  {isPlacingOrder ? 'Placing Order...' : 'Place Order'}
                </Motion.button>
              )}
            </Motion.div>
          </div>
        </div>
      </div>
    </main>
  );
}
