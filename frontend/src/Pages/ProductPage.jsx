import DOMPurify from 'dompurify';
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate, useSearchParams, useLocation, Link } from "react-router-dom";
import axios from "axios";
import { motion, AnimatePresence } from "framer-motion";
import {
  Share2,
  Truck,
  RotateCcw,
  ShieldCheck,
  Star,
  MapPin,
  Lock,
  Heart,
  XCircle,
  X,
  ChevronDown,
  ChevronLeft,
  ChevronRight
} from "lucide-react";
import Loader from "../components/Loader";
import useAuthStore from "../store/authStore";
import { toast } from "react-hot-toast";
import ProductCard from "../components/ProductCard";
import SimilarItems from "../components/SimilarItems";
import Reviews from "../components/Reviews";
import AddressModal from "../components/AddressModal";
import CouponShows from "../components/CouponShows";
import { getProductLink, getProductVariationIndex } from '../utils/productLinks';

const backendUrl = import.meta.env.VITE_BACKEND_URL;

const sanitizeProductDescription = (description) => {
  const content = DOMPurify.sanitize(description || '', {
    USE_PROFILES: { html: true },
    RETURN_DOM: true,
  });
  // Quill's semantic HTML uses nonbreaking spaces even between ordinary words.
  const textNodes = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  while (textNodes.nextNode()) {
    textNodes.currentNode.textContent = textNodes.currentNode.textContent.replace(/\u00a0/g, ' ');
  }
  return content.innerHTML;
};

const ImageZoom = ({ src, alt, isOutOfStock, onMobileClick, settings, onSwipeLeft, onSwipeRight, currentIndex, totalImages }) => {
  const containerRef = useRef(null);
  const [isZooming, setIsZooming] = useState(false);
  const [zoomPosition, setZoomPosition] = useState({ x: 50, y: 50 });
  const [canHoverZoom] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches
  );

  const handleMouseMove = (e) => {
    if (!canHoverZoom || !containerRef.current) return;
    const { left, top, width, height } = containerRef.current.getBoundingClientRect();
    setZoomPosition({
      x: Math.min(100, Math.max(0, ((e.clientX - left) / width) * 100)),
      y: Math.min(100, Math.max(0, ((e.clientY - top) / height) * 100)),
    });
  };

  return (
    <div
      ref={containerRef}
      className={`relative mx-auto overflow-hidden bg-white shadow-sm w-full aspect-[3/4] lg:aspect-auto lg:h-[calc(100vh-100px)] flex items-center justify-center cursor-default ${canHoverZoom ? 'lg:cursor-zoom-in' : ''}`}
      onMouseEnter={() => canHoverZoom && setIsZooming(true)}
      onMouseLeave={() => setIsZooming(false)}
      onMouseMove={handleMouseMove}
    >
      <AnimatePresence initial={false} mode="wait">
        <motion.div
          key={src}
          className="w-full h-full touch-pan-y"
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -20 }}
          transition={{ duration: 0.2 }}
          drag="x"
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.2}
          onDragEnd={(e, info) => {
            if (info.offset.x > 50) onSwipeRight?.();
            else if (info.offset.x < -50) onSwipeLeft?.();
          }}
          onTap={() => onMobileClick()}
        >
          <img
            src={src}
            alt={alt}
            draggable={false}
            className={`w-full h-full object-cover lg:object-contain ${isOutOfStock ? 'opacity-50 grayscale' : 'opacity-100'}`}
            style={{
              transformOrigin: `${zoomPosition.x}% ${zoomPosition.y}%`,
              transform: isZooming ? 'scale(2.2)' : 'scale(1)',
              transition: isZooming ? 'transform 0.1s ease-out' : 'transform 0.3s ease-out',
            }}
          />
        </motion.div>
      </AnimatePresence>
      {isOutOfStock && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
          <div className="bg-red-600/90 text-white px-6 py-2 rounded-sm font-bold text-xl uppercase tracking-widest flex items-center gap-2 transform -rotate-12 border-2 border-white shadow-2xl">
             <XCircle size={28} />
             Out Of Stock
          </div>
        </div>
      )}

      {/* Pagination Dots (Mobile) */}
      {totalImages > 1 && (
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 flex gap-1.5 lg:hidden z-20">
          {Array.from({ length: totalImages }).map((_, idx) => (
            <div
              key={idx}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                currentIndex === idx ? "bg-pink-500 w-4" : "bg-gray-300 w-1.5"
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
};

const FullScreenGallery = ({ images, initialIndex, onClose }) => {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [scale, setScale] = useState(1);
  const [translate, setTranslate] = useState({ x: 0, y: 0 });
  const containerRef = useRef(null);
  const stateRef = useRef({ scale: 1, translate: { x: 0, y: 0 } });
  const gestureRef = useRef({ initialDistance: 0, initialScale: 1, lastTouch: null, lastTapTime: 0, isPinching: false });

  useEffect(() => {
    stateRef.current = { scale, translate };
  }, [scale, translate]);

  const resetZoom = () => {
    setScale(1);
    setTranslate({ x: 0, y: 0 });
  };

  useEffect(() => {
    resetZoom();
  }, [currentIndex]);

  const clampTranslate = (next, currentScale) => {
    const el = containerRef.current;
    if (!el) return next;
    const { width, height } = el.getBoundingClientRect();
    const maxX = (width * (currentScale - 1)) / 2;
    const maxY = (height * (currentScale - 1)) / 2;
    return {
      x: Math.min(maxX, Math.max(-maxX, next.x)),
      y: Math.min(maxY, Math.max(-maxY, next.y)),
    };
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const getDistance = (touches) =>
      Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);

    const onTouchStart = (e) => {
      const g = gestureRef.current;
      if (e.touches.length === 2) {
        g.isPinching = true;
        g.initialDistance = getDistance(e.touches);
        g.initialScale = stateRef.current.scale;
      } else if (e.touches.length === 1) {
        g.lastTouch = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        const now = Date.now();
        if (now - g.lastTapTime < 300) {
          if (stateRef.current.scale > 1) {
            resetZoom();
          } else {
            setScale(2.5);
          }
        }
        g.lastTapTime = now;
      }
    };

    const onTouchMove = (e) => {
      const g = gestureRef.current;
      if (e.touches.length === 2) {
        e.preventDefault();
        const newDistance = getDistance(e.touches);
        if (g.initialDistance > 0) {
          const ratio = newDistance / g.initialDistance;
          const newScale = Math.min(4, Math.max(1, g.initialScale * ratio));
          setScale(newScale);
          setTranslate((prev) => clampTranslate(prev, newScale));
        }
      } else if (e.touches.length === 1 && stateRef.current.scale > 1 && g.lastTouch) {
        e.preventDefault();
        const touch = e.touches[0];
        const dx = touch.clientX - g.lastTouch.x;
        const dy = touch.clientY - g.lastTouch.y;
        setTranslate((prev) => clampTranslate({ x: prev.x + dx, y: prev.y + dy }, stateRef.current.scale));
        g.lastTouch = { x: touch.clientX, y: touch.clientY };
      }
    };

    const onTouchEnd = (e) => {
      const g = gestureRef.current;
      if (e.touches.length < 2) g.isPinching = false;
      if (e.touches.length === 0 && stateRef.current.scale < 1.05) {
        resetZoom();
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
    };
  }, []);

  const handleDragEnd = (event, info) => {
    if (scale > 1) return;
    const swipeThreshold = 50;
    if (info.offset.x > swipeThreshold) {
      setCurrentIndex((prev) => (prev > 0 ? prev - 1 : images.length - 1));
    } else if (info.offset.x < -swipeThreshold) {
      setCurrentIndex((prev) => (prev < images.length - 1 ? prev + 1 : 0));
    }
  };

  return (
    <div className="fixed inset-0 z-[999] bg-black flex flex-col lg:hidden">
      <button
        onClick={onClose}
        className="absolute top-4 right-4 z-30 p-2 bg-white/90 backdrop-blur-sm rounded-full text-gray-800 shadow-md active:scale-95 transition-transform"
      >
        <X size={22} />
      </button>
      <div
        ref={containerRef}
        className="flex-1 relative flex items-center justify-center bg-black overflow-hidden touch-none"
      >
        <AnimatePresence initial={false} mode="wait">
          <motion.div
            key={currentIndex}
            className="absolute inset-0 flex items-center justify-center"
            initial={{ opacity: 0, x: 50 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -50 }}
            transition={{ type: "spring", stiffness: 300, damping: 30 }}
            drag={scale === 1 ? "x" : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.7}
            onDragEnd={handleDragEnd}
          >
            <img
              src={images[currentIndex]}
              alt={`Product ${currentIndex + 1}`}
              draggable={false}
              className="w-full h-full object-contain select-none"
              style={{
                transform: `scale(${scale}) translate(${translate.x / scale}px, ${translate.y / scale}px)`,
                transition: gestureRef.current.isPinching ? 'none' : 'transform 0.2s ease-out',
              }}
            />
          </motion.div>
        </AnimatePresence>
      </div>
      {images.length > 1 && (
        <div className="absolute bottom-0 inset-x-0 z-20 p-3 flex gap-2 overflow-x-auto bg-gradient-to-t from-black/80 via-black/50 to-transparent no-scrollbar">
          {images.map((img, idx) => (
            <div
              key={idx}
              onClick={() => setCurrentIndex(idx)}
              className={`flex-shrink-0 w-14 h-14 rounded-md border-2 transition-all overflow-hidden ${
                currentIndex === idx ? "border-pink-500 scale-105" : "border-white/40"
              }`}
            >
              <img src={img} alt={`Thumbnail ${idx}`} className="w-full h-full object-cover" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const ProductDetailPage = () => {
  const { productId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const colorParam = searchParams.get('color');
  const skuParam = searchParams.get('sku');
  const sizeParam = searchParams.get('size');
  const couponParam = searchParams.get('coupon');
  const navigate = useNavigate();
  const location = useLocation();
  const { user, token, isAuthenticated, fetchWishlistCount, fetchCartCount, getStateServiceability, siteSettings: globalSiteSettings } = useAuthStore();
  const goToAuth = useCallback(() => navigate("/auth", { state: { from: `${location.pathname}${location.search}` } }), [navigate, location.pathname, location.search]);

  const [product, setProduct] = useState(null);
  const descriptionHtml = useMemo(() => sanitizeProductDescription(product?.description), [product?.description]);
  const [loading, setLoading] = useState(true);
  const [imageSettings, setImageSettings] = useState(null);
  const [siteSettings, setSiteSettings] = useState(null);
  const [selectedImage, setSelectedImage] = useState(0);
  const [selectedVariationIndex, setSelectedVariationIndex] = useState(0);
  const [selectedSizeValue, setSelectedSizeValue] = useState(null);
  const [isProdDetailsExpanded, setIsProdDetailsExpanded] = useState(false);
  const [wishlistedSkus, setWishlistedSkus] = useState([]);
  const [averageRating, setAverageRating] = useState(0);
  const [numOfReviews, setNumOfReviews] = useState(0);
  const [isAddressModalOpen, setIsAddressModalOpen] = useState(false);
  const [selectedAddress, setSelectedAddress] = useState(null);
  const [couponResult, setCouponResult] = useState(null);
  const couponRequestRef = useRef(null);
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  const couponAttemptRef = useRef(null);

  const [luxeProducts, setLuxeProducts] = useState([]);
  const [loadingLuxeProducts, setLoadingLuxeProducts] = useState(true);
  const luxeCarouselRef = useRef(null);
  const [luxeScrollState, setLuxeScrollState] = useState({ left: false, right: false });

  useEffect(() => {
    const carousel = luxeCarouselRef.current;
    if (!carousel) return;

    const updateScrollState = () => {
      const left = carousel.scrollLeft > 1;
      const right = carousel.scrollWidth - carousel.clientWidth - carousel.scrollLeft > 1;
      setLuxeScrollState(previous => previous.left === left && previous.right === right ? previous : { left, right });
    };

    updateScrollState();
    carousel.addEventListener('scroll', updateScrollState, { passive: true });
    const observer = new ResizeObserver(updateScrollState);
    observer.observe(carousel);

    return () => {
      carousel.removeEventListener('scroll', updateScrollState);
      observer.disconnect();
    };
  }, [luxeProducts.length, product?._id]);

  const scrollLuxeProducts = (direction) => {
    const carousel = luxeCarouselRef.current;
    if (!carousel) return;
    const cardWidth = carousel.firstElementChild?.getBoundingClientRect().width || carousel.clientWidth;
    const gap = parseFloat(window.getComputedStyle(carousel).columnGap) || 0;
    carousel.scrollBy({
      left: direction * (cardWidth + gap),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  };

  // Derived variables
  const variations = product?.variations || [];
  const selectedVariation = variations[selectedVariationIndex] || {};
  const images = selectedVariation.images || [];
  const isWishlisted = !!selectedVariation.sku && wishlistedSkus.includes(selectedVariation.sku);

  const currentSizeData = selectedVariation.sizes?.find(s => s.size === selectedSizeValue);
  const displayPrice = currentSizeData?.price;
  const displayMrp = currentSizeData?.mrp;
  const isOutOfStock = !currentSizeData || Number(currentSizeData.stock) <= 0;

  // A discount belongs to the exact selection and price that the API validated.
  const couponSelectionKey = JSON.stringify([
    productId, product?._id, colorParam, skuParam, selectedVariation.sku, selectedSizeValue, displayPrice, token,
  ]);
  const appliedCoupon = isAuthenticated && couponResult?.selectionKey === couponSelectionKey
    ? couponResult
    : null;

  useEffect(() => {
    setCouponResult(null);
    return () => couponRequestRef.current?.abort();
  }, [couponSelectionKey]);

  const finalDisplayPrice = appliedCoupon
    ? Math.max(0, displayPrice - appliedCoupon.discountAmount)
    : displayPrice;

  const discount =
    displayMrp > displayPrice
      ? Math.round(((displayMrp - displayPrice) / displayMrp) * 100)
      : 0;

  const productSKUs = selectedVariation.sku ? [selectedVariation.sku] : [];

  useEffect(() => {
    const fetchLuxePriveProducts = async () => {
      setLoadingLuxeProducts(true);
      try {
        const response = await axios.get(
          `${backendUrl}/api/product/list?isLuxePrive=true`,
          { headers: { token } }
        );
        if (response.data.success) {
          setLuxeProducts(response.data.products);
        }
      } catch (error) {
        console.error("Failed to fetch Luxe Prive products", error);
      } finally {
        setLoadingLuxeProducts(false);
      }
    };
    fetchLuxePriveProducts();
  }, [token]);

  useEffect(() => {
    const fetchAllSettings = async () => {
      try {
        const [imgRes, siteRes] = await Promise.all([
          axios.get(`${backendUrl}/api/cms/imageSettings`),
          axios.get(`${backendUrl}/api/cms/siteSettings`)
        ]);
        if (imgRes.data.success) {
          setImageSettings(imgRes.data.content);
        }
        if (siteRes.data.success) {
          setSiteSettings(siteRes.data.content);
        }
      } catch (error) {
        console.error("Error fetching settings:", error);
      }
    };
    fetchAllSettings();
  }, []);

  useEffect(() => {
    if (isAuthenticated && user && user.addresses && user.addresses.length > 0) {
      setSelectedAddress(user.addresses[0]);
    }
  }, [user, isAuthenticated]);

  const handleSelectAddress = (address) => {
    setSelectedAddress(address);
    setIsAddressModalOpen(false);
  };

  const onRedeemCoupon = useCallback(async (couponCode) => {
    if (!isAuthenticated) {
      toast.error("Please log in to apply coupons.");
      goToAuth();
      return;
    }
    if (!selectedSizeValue) {
      toast.error("Please select a size first.");
      return;
    }
    if (!selectedVariation.sku) {
      toast.error("Product SKU not found for selected variation.");
      return;
    }

    couponRequestRef.current?.abort();
    couponAttemptRef.current = JSON.stringify([productId, colorParam, skuParam, couponCode, token]);
    const controller = new AbortController();
    couponRequestRef.current = controller;

    try {
      const response = await axios.post(`${backendUrl}/api/coupon/apply-product-coupon`, {
        code: couponCode,
        productItem: {
          sku: selectedVariation.sku,
          price: displayPrice,
          quantity: 1,
        },
        userId: user._id,
      }, { headers: { token }, signal: controller.signal });

      // Ignore responses for a selection the shopper has already left.
      if (controller.signal.aborted) return;

      if (response.data.success) {
        toast.success(`Coupon '${couponCode}' applied! You save ₹${response.data.discountAmount.toFixed(2)}.`); 
        setCouponResult({
          selectionKey: couponSelectionKey,
          code: couponCode,
          discountAmount: response.data.discountAmount,
          discountType: response.data.discountType,
          discountValue: response.data.discountValue,
        });

        // Update URL
        const newParams = new URLSearchParams(searchParams);
        newParams.set('coupon', couponCode);
        setSearchParams(newParams, { replace: true });

      } else {
        toast.error(response.data.message);
        setCouponResult(null);

        // Remove from URL if invalid
        const newParams = new URLSearchParams(searchParams);
        newParams.delete('coupon');
        setSearchParams(newParams, { replace: true });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error('Error applying product coupon:', error);
      toast.error(error.response?.data?.message || 'Failed to apply coupon.');
      setCouponResult(null);
    }
  }, [isAuthenticated, goToAuth, selectedSizeValue, selectedVariation.sku, productId, colorParam, skuParam, token, displayPrice, user, couponSelectionKey, searchParams, setSearchParams]);

  const onRemoveCoupon = () => {
    couponRequestRef.current?.abort();
    setCouponResult(null);
    toast.success("Coupon removed.");

    // Update URL
    const newParams = new URLSearchParams(searchParams);
    newParams.delete('coupon');
    setSearchParams(newParams, { replace: true });
  };

  // Auto-apply coupon from URL
  useEffect(() => {
    if (!couponParam) {
      if (!appliedCoupon) couponAttemptRef.current = null;
      return;
    }
    const attemptKey = JSON.stringify([productId, colorParam, skuParam, couponParam, token]);
    // Wait for the linked SKU/colour before validating its coupon.
    const requestedIndex = getProductVariationIndex(product?.variations, { sku: skuParam, color: colorParam });
    if (!loading && product?._id === productId && selectedVariationIndex === requestedIndex && isAuthenticated && !appliedCoupon && couponAttemptRef.current !== attemptKey && selectedSizeValue) {
      onRedeemCoupon(couponParam);
    }
  }, [couponParam, colorParam, skuParam, token, product, productId, loading, selectedVariationIndex, isAuthenticated, selectedSizeValue, appliedCoupon, onRedeemCoupon]);

  useEffect(() => {
    const controller = new AbortController();
    let loadingTimer;
    const fetchProduct = async () => {
      setLoading(true);
      setProduct(null);
      try {
        const { data } = await axios.post(`${backendUrl}/api/product/single`, {
          productId,
        }, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (data.success) {
          setProduct(data.product);

          const initialVariationIndex = getProductVariationIndex(data.product.variations, { sku: skuParam, color: colorParam });

          setSelectedVariationIndex(initialVariationIndex);
          setSelectedImage(0);

          const selectedVar = data.product.variations[initialVariationIndex];
          setSelectedSizeValue(selectedVar?.sizes?.find(size => size.size === sizeParam)?.size || selectedVar?.sizes?.[0]?.size || null);

          setAverageRating(data.product.averageRating || 0);
          setNumOfReviews(data.product.numOfReviews || 0);
        } else {
          console.error(data.message);
        }
      } catch (error) {
        if (!axios.isCancel(error)) console.error("Failed to fetch product:", error);
      } finally {
        if (!controller.signal.aborted) loadingTimer = setTimeout(() => setLoading(false), 2000);
      }
    };
    fetchProduct();
    return () => { controller.abort(); clearTimeout(loadingTimer); };
  }, [productId, colorParam, skuParam, sizeParam]);

  useEffect(() => {
    const checkWishlist = async () => {
      if (isAuthenticated && user) {
        try {
          const response = await axios.get(`${backendUrl}/api/user/wishlist`,
          {
            headers: { token },
          });
          if (response.data.success) {
            setWishlistedSkus(
              response.data.wishlist
                .filter(item => item._id === productId)
                .map(item => item.wishlistSku)
            );
          }
        } catch (error) {
          console.error("Error checking wishlist", error);
        }
      }
    };
    checkWishlist();
  }, [isAuthenticated, user, productId, token]);

  const handleWishlistToggle = async () => {
    if (!isAuthenticated) {
      toast.error("Please log in to manage your wishlist.");
      goToAuth();
      return;
    }

    const sku = selectedVariation.sku;
    if (!sku) {
      toast.error("Please select a variation.");
      return;
    }

    const endpoint = isWishlisted ? 'remove' : 'add';
    try {
      const response = await axios.post(`${backendUrl}/api/user/wishlist/${endpoint}`,
        { userId: user._id, productId: product._id, sku },
        { headers: { token } }
      );
      if (response.data.success) {
        setWishlistedSkus(prev => isWishlisted ? prev.filter(s => s !== sku) : [...prev, sku]);
        toast.success(isWishlisted ? "Removed from wishlist" : "Added to wishlist");
        fetchWishlistCount();
      }
    } catch (error) {
      toast.error("Failed to update wishlist.");
    }
  };

  const handleAddToCart = async () => {
    if (!isAuthenticated) {
      toast.error("Please log in to add items to your cart.");
      goToAuth();
      return;
    }
    if (!selectedSizeValue) {
      toast.error("Please select a size.");
      return;
    }
    if (!selectedVariation || !selectedVariation.color) {
      toast.error("Please select a color.");
      return;
    }
    try {
      const response = await axios.post(`${backendUrl}/api/cart/add`,
        {
          userId: user._id,
          itemId: product._id,
          size: selectedSizeValue,
          color: selectedVariation.color,
          appliedCoupon: appliedCoupon?.code,
          discountAmount: appliedCoupon?.discountAmount
        },
        { headers: { token } }
      );
      if (response.data.success) {
        toast.success("Added to cart!");
        fetchCartCount();
      } else {
        toast.error(response.data.message);
      }
    } catch (error) {
      toast.error("Failed to add to cart.");
    }
  };

  const handleBuyNow = async () => {
    if (!isAuthenticated) {
      toast.error("Please log in to add items to your cart.");
      goToAuth();
      return;
    }
    if (!selectedSizeValue) {
      toast.error("Please select a size.");
      return;
    }
    try {
      await axios.post(`${backendUrl}/api/cart/add`,
        {
          userId: user._id,
          itemId: product._id,
          size: selectedSizeValue,
          color: selectedVariation.color,
          appliedCoupon: appliedCoupon?.code,
          discountAmount: appliedCoupon?.discountAmount
        },
        { headers: { token } }
      );
      fetchCartCount();
      navigate("/cart");
    } catch (error) {
      toast.error("Failed to add to cart.");
    }
  };

  const allSpecifications = product ? [
    { label: "Product Category", value: product.category },
    { label: "Material Type", value: product.materialType },
    { label: "Material Composition", value: product.materialComposition },
    { label: "Fabric", value: product.fabric },
    { label: "Pattern", value: product.pattern },
    { label: "Neck", value: product.neck },
    { label: "Sleeve Style", value: product.sleeveStyle },
    { label: "Sleeve Length", value: product.sleeveLength },
    { label: "Closure Type", value: product.closureType },
    { label: "Care Instructions", value: product.careInstructions },
    { label: "Included Components", value: product.includedComponents },
    { label: "Net Quantity", value: product.netQuantity },
    { label: "Generic Name", value: product.genericName },
    { label: "Item Weight", value: product.itemWeight },
    { label: "Item Dimensions LxWxH", value: product.itemDimensionsLxWxH },
    { label: "Country of Origin", value: product.countryOfOrigin },
    { label: "Manufacturer", value: product.manufacturer },
    { label: "Packer", value: product.packer },
  ].filter((row) => row.value) : [];

  const specsToShow = isProdDetailsExpanded
    ? allSpecifications
    : allSpecifications.slice(0, 6);

  // Zone info for the customer's currently selected shipping address, if any.
  const addressZoneInfo = selectedAddress?.state ? getStateServiceability(selectedAddress.state) : null;

  const getProductEDD = () => {
    if (addressZoneInfo && addressZoneInfo.active === false) {
      return null; // signals "not serviceable" to the caller
    }

    // No selected address (or its state isn't in the zone map) — fall back to
    // the generic delivery text configured in Settings > Configurations.
    if (!addressZoneInfo) {
      return globalSiteSettings?.expectedDeliveryDays || '5 to 7 Days';
    }

    const today = new Date();
    const minDate = new Date(today);
    minDate.setDate(today.getDate() + addressZoneInfo.minDays);
    const maxDate = new Date(today);
    maxDate.setDate(today.getDate() + addressZoneInfo.maxDays);

    const options = { day: 'numeric', month: 'short' };
    const minStr = minDate.toLocaleDateString('en-IN', options);
    const maxStr = maxDate.toLocaleDateString('en-IN', { ...options, year: 'numeric' });
    return `${minStr} - ${maxStr}`;
  };

  return (
    <div className="min-h-screen bg-white font-sans text-slate-900 overflow-x-hidden selection:bg-pink-100 selection:text-pink-900">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@200;300;400;500;600;700;800&family=Playfair+Display:ital,wght@0,400;0,500;0,600;0,700;1,400&family=Cormorant+Garamond:ital,wght@0,300;0,600;0,700;1,400&family=Raleway:wght@200;300;400;700&display=swap');

        .font-jakarta { font-family: 'Plus Jakarta Sans', sans-serif; }
        .font-playfair { font-family: 'Playfair Display', serif; }
      `}</style>

      {loading && <Loader />}
      {product ? (
        <div className="w-full mx-auto px-0 lg:px-4 py-0 lg:py-6 font-jakarta">
          <nav className="flex items-center text-[10px] text-gray-400 uppercase tracking-[0.2em] mb-4 lg:mb-6 px-6 py-4 lg:py-0 font-bold overflow-hidden">
            <Link to="/" className="hover:text-black transition-colors shrink-0">Home</Link>
            <ChevronRight size={12} className="mx-2 shrink-0" />
            <Link
              to={`/products/${product.category.toLowerCase().replace(/\s+/g, '-')}`}
              className="hover:text-black transition-colors shrink-0"
            >
              {product.category}
            </Link>
            <ChevronRight size={12} className="mx-2 shrink-0" />
            <span className="text-gray-900 truncate min-w-0">{product.name}</span>
          </nav>

          <div className="bg-white pb-12">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 lg:gap-16 items-start">
              {/* --- Image Gallery (Left) --- */}
              <div className="lg:col-span-7 lg:sticky lg:top-12">
                <div className="flex flex-col-reverse xl:flex-row gap-0 xl:gap-6">
                  <div className="flex xl:flex-col gap-3 justify-start overflow-x-auto xl:overflow-y-auto xl:max-h-[calc(100vh-120px)] no-scrollbar py-4 xl:py-0 px-6 xl:px-4">
                    {images.map((img, idx) => (
                      <div
                        key={idx}
                        onClick={() => setSelectedImage(idx)}
                        className={`flex-shrink-0 rounded-xl border-2 cursor-pointer overflow-hidden transition-all duration-500 ${
                          selectedImage === idx
                            ? "border-pink-500 shadow-xl scale-105"
                            : "border-gray-50 hover:border-pink-200"
                        }`}
                        style={{
                          width: `${imageSettings?.thumbnailSize || 75}px`,
                          height: `${imageSettings?.thumbnailSize || 100}px`
                        }}
                      >
                        <img
                          src={img}
                          alt={`Thumbnail ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="flex-1 w-full">
                    <ImageZoom
                      src={images[selectedImage]}
                      alt={product.name}
                      isOutOfStock={isOutOfStock}
                      onMobileClick={() => setIsGalleryOpen(true)}
                      settings={imageSettings}
                      onSwipeLeft={() => setSelectedImage((prev) => (prev < images.length - 1 ? prev + 1 : 0))} 
                      onSwipeRight={() => setSelectedImage((prev) => (prev > 0 ? prev - 1 : images.length - 1))}
                    />
                  </div>
                </div>
              </div>

              {/* --- Product Info & Buy Box (Right) --- */}
              <div className="lg:col-span-5 px-6 lg:px-2 py-8 lg:py-0">
                  {/* Product Header Box (Name, Reviews & Price) */}
                  <div className="border border-gray-200 rounded-2xl overflow-hidden shadow-sm divide-y divide-gray-200 bg-white">
                    {/* Title */}
                    <div className="p-5 bg-slate-50/10">
                      <h1 className="text-2xl lg:text-3xl font-playfair font-medium text-gray-900 leading-[1.2] tracking-tight">
                        {product.name}
                      </h1>
                    </div>

                    {/* Ratings */}
                    <div className="px-5 py-3.5 flex items-center gap-3 bg-slate-50/30">
                      <div className="flex items-center gap-1 bg-white border border-gray-200 px-2 py-0.5 rounded-full shadow-sm">
                        <span className="text-xs font-black text-gray-800">{averageRating.toFixed(1)}</span>
                        <Star size={10} className="text-yellow-500 fill-current" />
                      </div>
                      <span className="text-[10px] text-gray-400 font-black uppercase tracking-widest border-l border-gray-200 pl-3">
                        {numOfReviews} reviews
                      </span>
                    </div>

                    {/* Price */}
                    <div className="p-5">
                      <div className="flex items-baseline gap-3 mb-1">
                        <span className="text-3xl font-black text-gray-900 tracking-tighter">
                          ₹{finalDisplayPrice?.toLocaleString('en-IN')}
                        </span>
                        {displayMrp > displayPrice && (
                          <span className="text-lg text-gray-400 line-through font-light decoration-pink-500/30"> 
                            ₹{displayMrp?.toLocaleString('en-IN')}
                          </span>
                        )}
                      </div>
                      {discount > 0 && (
                        <span className="inline-block bg-pink-500 text-white text-[10px] font-black px-2 py-0.5 rounded-sm uppercase tracking-wider shadow-sm shadow-pink-100">
                          {discount}% OFF
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Product Options Box (Color, Size & Shipping) */}
                  <div className="border border-gray-200 rounded-2xl overflow-hidden shadow-sm mt-6 divide-y divide-gray-200 bg-white">
                    {/* Variations */}
                    <div className="p-5">
                      <div className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] mb-3">    
                        Color: <span className="text-black">{selectedVariation.color}</span>
                      </div>
                      <div className="flex gap-2 flex-wrap">
                        {variations.map((variation, index) => {
                          const isFullyOutOfStock = variation.sizes?.every(s => Number(s.stock) <= 0);
                          return (
                            <div
                              key={index}
                              onClick={() => {
                                if (index !== selectedVariationIndex) {
                                  couponRequestRef.current?.abort();
                                  setCouponResult(null);
                                }
                                setSelectedVariationIndex(index);
                                if (variation.sizes && variation.sizes.length > 0) {
                                  setSelectedSizeValue(variation.sizes[0].size);
                                } else {
                                  setSelectedSizeValue(null);
                                }
                                navigate(getProductLink(productId, variation), { replace: true });
                              }}
                              className={`p-0.5 border-2 rounded-xl cursor-pointer transition-all relative ${   
                                index === selectedVariationIndex
                                  ? "border-pink-500 shadow-md scale-105"
                                  : "border-transparent hover:border-gray-300"
                              } ${isFullyOutOfStock ? 'opacity-50' : ''}`}
                            >
                              <img
                                src={variation.images[0]}
                                alt={`Color ${variation.color}`}
                                className="object-cover rounded-[10px]"
                                style={{
                                  width: `${imageSettings?.variationSize || 45}px`,
                                  height: `${imageSettings?.variationSize || 58}px`
                                }}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Sizes */}
                    <div className="p-5">
                      <div className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] mb-3">    
                         Size: <span className="text-black">{selectedSizeValue || 'Select'}</span>
                      </div>
                      <p className="mb-3 text-xs text-gray-600"><Link to="/guides/nightwear-size-guide" className="underline underline-offset-4 hover:text-pink-700">How to measure and choose your nightwear size</Link></p>
                      <div className="flex gap-2 flex-wrap">
                        {selectedVariation.sizes?.map((sizeData) => {
                          const isSizeOutOfStock = Number(sizeData.stock) <= 0;
                          return (
                            <button
                              key={sizeData.size}
                              onClick={() => {
                                if (sizeData.size !== selectedSizeValue) {
                                  couponRequestRef.current?.abort();
                                  setCouponResult(null);
                                  const newParams = new URLSearchParams(searchParams);
                                  newParams.delete('coupon');
                                  setSearchParams(newParams, { replace: true });
                                }
                                setSelectedSizeValue(sizeData.size);
                              }}
                              className={`min-w-[50px] h-10 border rounded-xl transition-all relative overflow-hidden text-[11px] font-black tracking-widest ${
                                selectedSizeValue === sizeData.size
                                  ? "border-black bg-black text-white shadow-lg"
                                  : "border-gray-400 bg-white hover:border-black text-gray-900"
                              } ${isSizeOutOfStock ? 'text-gray-300 border-gray-100 cursor-not-allowed' : ''}`}  
                            >
                              {sizeData.size}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    {/* Shipping & Location info */}
                    <div className="p-5 space-y-4 text-sm font-medium text-gray-500">
                      <div className="flex items-center gap-4 group">
                        <div className="w-10 h-10 rounded-full bg-gray-50 flex items-center justify-center group-hover:bg-pink-50 transition-colors">
                          <Truck size={18} className="text-gray-400 group-hover:text-pink-500 transition-colors" />
                        </div>
                        <div>
                           <p className="font-black text-black uppercase tracking-widest text-xs">Express Shipping</p>
                           {getProductEDD() ? (
                             <p className="text-sm">Estimated arrival: {getProductEDD()}</p>
                           ) : (
                             <p className="text-sm text-red-500 font-semibold">Not deliverable to your selected address</p>
                           )}
                        </div>
                      </div>
                      <div className="flex items-center gap-4 group">
                        <div className="w-10 h-10 rounded-full bg-gray-50 flex items-center justify-center group-hover:bg-pink-50 transition-colors">
                          <MapPin size={18} className="text-gray-400 group-hover:text-pink-500 transition-colors" />
                        </div>
                        <button onClick={() => setIsAddressModalOpen(true)} className="text-sm font-black uppercase tracking-widest hover:text-pink-600 transition-colors text-left">
                          {selectedAddress ? `Shipping to ${selectedAddress.city}, ${selectedAddress.zip}` : "Select destination"}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="space-y-3 py-6 border-b border-gray-400">
                    <div className="flex gap-3">
                      <button
                        disabled={isOutOfStock}
                        onClick={handleAddToCart}
                        className={`flex-[3] h-14 rounded-2xl font-black text-sm uppercase tracking-[0.2em] transition-all ${isOutOfStock ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : 'bg-white text-black border-2 border-black hover:bg-black hover:text-white active:scale-95'}`}
                      >
                        {isOutOfStock ? 'Sold Out' : 'Add to Bag'}
                      </button>
                      <button
                        onClick={handleWishlistToggle}
                        className={`flex-1 h-14 flex items-center justify-center border-2 border-gray-200 rounded-2xl hover:border-pink-500 transition-all active:scale-95 ${isWishlisted ? 'text-pink-500 border-pink-100 bg-pink-50' : 'text-gray-300'}`}
                      >
                        <Heart className={`w-5 h-5 ${isWishlisted ? 'fill-current' : ''}`} />
                      </button>
                    </div>
                    <button
                      disabled={isOutOfStock}
                      onClick={handleBuyNow}
                      className={`w-full h-14 rounded-2xl font-black text-sm uppercase tracking-[0.2em] transition-all ${isOutOfStock ? 'bg-gray-200 text-gray-500 cursor-not-allowed' : 'bg-pink-500 text-white hover:bg-pink-600 shadow-xl shadow-pink-100 active:scale-[0.98]'}`}
                    >
                      Buy It Now
                    </button>
                  </div>

                  <div className="pt-6">
                    <CouponShows
                      key={couponSelectionKey}
                      showDesktopNavigation
                      productSKUs={productSKUs}
                      onRedeem={onRedeemCoupon}
                      onRemove={onRemoveCoupon}
                      appliedCoupon={appliedCoupon}
                    />
                  </div>
              </div>
            </div>
          </div>

          {/* Luxe Prive Section */}
          {luxeProducts.length > 0 && (
            <div className="mt-0 pt-16 border-t border-gray-200 bg-white pb-16">
              <div className="relative max-w-7xl mx-auto px-6 lg:px-28 text-center mb-10 flex flex-col items-center gap-2">
                <p className="font-['Raleway'] tracking-[0.5em] text-[#c98a8b] uppercase text-[10px] font-bold">Member Exclusive</p>
                <h2 className="text-4xl font-['Cormorant_Garamond'] font-bold text-[#b87a7b] italic">LUXE PRIVE COLLECTION</h2>
                {(luxeScrollState.left || luxeScrollState.right) && (
                  <div className="hidden lg:flex items-center gap-2 absolute right-6 top-1/2 -translate-y-1/2">
                    <button
                      type="button"
                      onClick={() => scrollLuxeProducts(-1)}
                      disabled={!luxeScrollState.left}
                      aria-label="Previous Luxe items"
                      aria-controls="luxe-products-carousel"
                      className="h-9 w-9 inline-flex items-center justify-center rounded-full border border-gray-200 bg-white text-gray-700 transition-colors hover:border-pink-500 hover:text-pink-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink-500 focus-visible:ring-offset-2 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:border-gray-200 disabled:hover:text-gray-700"
                    >
                      <ChevronLeft size={18} />
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollLuxeProducts(1)}
                      disabled={!luxeScrollState.right}
                      aria-label="Next Luxe items"
                      aria-controls="luxe-products-carousel"
                      className="h-9 w-9 inline-flex items-center justify-center rounded-full border border-gray-200 bg-white text-gray-700 transition-colors hover:border-pink-500 hover:text-pink-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink-500 focus-visible:ring-offset-2 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:border-gray-200 disabled:hover:text-gray-700"
                    >
                      <ChevronRight size={18} />
                    </button>
                  </div>
                )}
              </div>
              <div className="max-w-7xl mx-auto px-6">
                <div
                  ref={luxeCarouselRef}
                  id="luxe-products-carousel"
                  className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-none lg:grid-flow-col lg:auto-cols-[calc((100%-4.5rem)/4)] gap-4 md:gap-6 lg:overflow-x-auto lg:snap-x lg:snap-mandatory no-scrollbar pt-3 pb-6"
                >
                  {luxeProducts.map((product) => (
                    <div key={product._id} className="min-w-0 lg:snap-start">
                      <ProductCard product={product} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Specifications & Description Section */}
          <div className="max-w-full mx-auto px-0 border-t border-gray-200 mt-0">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-0">
              <div className="p-6 sm:p-8 lg:p-16 border-b lg:border-b-0 lg:border-r border-gray-200">
                <h2 className="text-xl font-playfair font-bold text-gray-900 mb-8 uppercase tracking-[0.3em]">  
                  Specifications
                </h2>
                <div className="border border-gray-200 rounded-xl overflow-hidden shadow-sm">
                  {specsToShow.map((detail, index) => (
                    <DetailRow
                      key={index}
                      label={detail.label}
                      value={detail.value}
                      isEven={index % 2 === 0}
                      isLast={index === specsToShow.length - 1}
                    />
                  ))}
                </div>
                {allSpecifications.length > 6 && (
                  <button
                    onClick={() =>
                      setIsProdDetailsExpanded(!isProdDetailsExpanded)
                    }
                    className="text-[10px] font-black uppercase tracking-[0.2em] text-pink-600 mt-8 hover:underline flex items-center gap-2"
                  >
                    {isProdDetailsExpanded ? "Collapse" : "View All Specifications"}
                    <ChevronDown size={14} className={isProdDetailsExpanded ? 'rotate-180 transition-transform' : ''} />
                  </button>
                )}
              </div>
              <div className="min-w-0 p-6 sm:p-8 lg:p-16">
                <h2 className="text-xl font-playfair font-bold text-gray-900 mb-8 uppercase tracking-[0.3em]">  
                  Product Description
                </h2>
                <div
                  className="product-description min-w-0 max-w-full text-sm text-black leading-relaxed font-medium"
                  dangerouslySetInnerHTML={{ __html: descriptionHtml }}
                />
              </div>
            </div>
          </div>

          <div className="bg-white py-16 border-t border-gray-200 mt-0">
             <div className="max-w-full mx-auto px-8">
                
                <Reviews productId={productId} />
             </div>
          </div>
        </div>
      ) : !loading && (
        <div className="flex items-center justify-center h-screen text-xl text-gray-700 font-playfair italic">  
          Collection item not found.
        </div>
      )}
      <div className="mt-0 pt-12 border-t border-gray-200 bg-white p-8">
        
        <SimilarItems productId={productId} token={token} showDesktopNavigation />
      </div>
      <AddressModal
        isOpen={isAddressModalOpen}
        onClose={() => setIsAddressModalOpen(false)}
        addresses={user?.addresses || []}
        selectedAddress={selectedAddress}
        onSelectAddress={handleSelectAddress}
      />

      {isGalleryOpen && (
        <FullScreenGallery
          images={images}
          initialIndex={selectedImage}
          onClose={() => setIsGalleryOpen(false)}
        />
      )}
    </div>
  );
};

const DetailRow = ({ label, value, isLast = false, isEven = false }) => (
  <div
    className={`grid grid-cols-12 items-stretch ${
      !isLast ? "border-b border-gray-200" : ""
    } ${isEven ? "bg-slate-50/50" : "bg-white"}`}
  >
    <div className="px-3 sm:px-4 py-[18px] bg-slate-50/50 flex items-center col-span-4 border-r border-gray-200">
      <span className="text-[10px] sm:text-xs font-bold text-slate-700 uppercase tracking-normal sm:tracking-wider leading-tight break-words w-full">
        {label}
      </span>
    </div>
    <div className="px-3 sm:px-4 py-[18px] flex items-center col-span-8">
      <span className="text-xs sm:text-sm text-slate-800 font-medium tracking-tight break-words w-full">
        {value}
      </span>
    </div>
  </div>
);

export default ProductDetailPage;
