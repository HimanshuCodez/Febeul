import React, { useState, useEffect } from 'react';
import { Heart, ShoppingCart, Eye, Sparkles, Star } from 'lucide-react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { motion as Motion, AnimatePresence } from 'framer-motion';
import useAuthStore from '../store/authStore';
import axios from 'axios';
import { toast } from 'react-hot-toast';
import { getProductLink } from '../utils/productLinks';
import ProductCouponBadges from './ProductCouponBadges';
import ResponsiveImage from './ResponsiveImage';

const backendUrl = import.meta.env.VITE_BACKEND_URL;

const ProductCard = ({ product, onWishlistToggle, initialSku, revealOnScroll = true }) => {
  const [isHovered, setIsHovered] = useState(false);
  const [wishlistedSkus, setWishlistedSkus] = useState([]);
  const [activeVariationIndex, setActiveVariationIndex] = useState(() => {
    const idx = initialSku ? (product.variations || []).findIndex(v => v.sku === initialSku) : -1;
    return idx === -1 ? 0 : idx;
  });

  const user = useAuthStore(state => state.user);
  const token = useAuthStore(state => state.token);
  const isAuthenticated = useAuthStore(state => state.isAuthenticated);
  const fetchWishlistCount = useAuthStore(state => state.fetchWishlistCount);
  const navigate = useNavigate();
  const location = useLocation();

  const isLuxeMember = user?.isLuxeMember;

  const handleProductClick = (e) => {
    if (product.isLuxePrive && !isLuxeMember) {
      e.preventDefault(); 
      navigate('/luxe');
      toast.error("This is a Luxe Prive product. Please become a Luxe Member to view.");
    }
  };

  useEffect(() => {
    const checkWishlist = async () => {
      if (isAuthenticated && user) {
        try {
          const response = await axios.get(`${backendUrl}/api/user/wishlist`, {
            headers: { token }
          });
          if (response.data.success) {
            setWishlistedSkus(
              response.data.wishlist
                .filter(item => item._id === product._id)
                .map(item => item.wishlistSku)
            );
          }
        } catch (error) {
          console.error("Error checking wishlist", error);
        }
      }
    };
    checkWishlist();
  }, [isAuthenticated, user, product._id, token]);
  

  const handleWishlistToggle = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isAuthenticated) {
      toast.error("Please log in to manage your wishlist.");
      navigate("/auth", { state: { from: `${location.pathname}${location.search}` } });
      return;
    }

    const sku = activeVariation.sku;
    if (!sku) {
      toast.error("This item can't be wishlisted right now.");
      return;
    }

    const endpoint = isWishlisted ? 'remove' : 'add';
    try {
      const response = await axios.post(`${backendUrl}/api/user/wishlist/${endpoint}`,
        { productId: product._id, sku },
        { headers: { token } }
      );
      if (response.data.success) {
        const newWishlistState = !isWishlisted;
        setWishlistedSkus(prev => newWishlistState ? [...prev, sku] : prev.filter(s => s !== sku));
        toast.success(newWishlistState ? "Added to wishlist" : "Removed from wishlist");
        fetchWishlistCount();
        if (onWishlistToggle) {
          onWishlistToggle(newWishlistState, sku);
        }
      }
    } catch {
      toast.error("Failed to update wishlist.");
    }
  };

  const variations = product.variations || [];
  const activeVariation = variations[activeVariationIndex] || {};
  const productLink = getProductLink(product._id, activeVariation);
  const isWishlisted = !!activeVariation.sku && wishlistedSkus.includes(activeVariation.sku);

  const firstSize = activeVariation.sizes?.[0];
  const displayPrice = firstSize?.price;
  const displayMrp = firstSize?.mrp;

  const discount = displayMrp && displayPrice
    ? Math.round(((displayMrp - displayPrice) / displayMrp) * 100)
    : 0;

  const defaultImage = activeVariation.images?.[0] || product.variations?.[0]?.images?.[0];
  const hoverImage = activeVariation.images?.[1] || defaultImage;

  return (
    <Motion.div
      initial={revealOnScroll ? { opacity: 0, y: 30 } : false}
      whileInView={revealOnScroll ? { opacity: 1, y: 0 } : undefined}
      viewport={{ once: true, margin: "-50px" }}
      whileHover={{ y: -8 }}
      transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
      className="group relative bg-white rounded-2xl overflow-hidden shadow-sm hover:shadow-2xl transition-shadow duration-500 w-full max-w-[280px] sm:max-w-[300px] mx-auto"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div className="relative">
        <div className="block">
          {/* Image Section */}
          <div className="relative aspect-[3/4] overflow-hidden bg-slate-100">
            <Link to={product.isLuxePrive && !isLuxeMember ? '#' : productLink} onClick={handleProductClick} aria-label={product.name} className="absolute inset-0 block">
            <AnimatePresence mode="wait">
              <ResponsiveImage as={Motion.img}
                key={isHovered ? hoverImage : defaultImage}
                src={isHovered ? hoverImage : defaultImage}
                alt={product.name}
                width={600} height={800} imageWidth={640}
                sizes="(max-width: 640px) 46vw, (max-width: 1024px) 30vw, 280px"
                className="w-full h-full object-cover"
                initial={{ opacity: 0.8, scale: 1.05 }}
                animate={{ opacity: 1, scale: isHovered ? 1.1 : 1 }}
                exit={{ opacity: 0.8 }}
                transition={{ duration: 0.5 }}
              />
            </AnimatePresence>

            {/* Shimmer Overlay */}
            <Motion.div
              className="absolute inset-0 bg-gradient-to-tr from-white/20 to-transparent pointer-events-none"
              initial={{ x: '-100%' }}
              animate={isHovered ? { x: '100%' } : { x: '-100%' }}
              transition={{ duration: 0.8, ease: "easeInOut" }}
            />

            </Link>

            {/* Action Buttons */}
            <div className="absolute top-4 right-4 flex flex-col gap-3 z-20 transition-[opacity,transform] duration-200 md:opacity-0 md:translate-x-4 group-hover:opacity-100 group-hover:translate-x-0 group-focus-within:opacity-100 group-focus-within:translate-x-0">
              <button type="button"
                aria-label={`${isWishlisted ? 'Remove' : 'Add'} ${product.name} ${isWishlisted ? 'from' : 'to'} wishlist`}
                aria-pressed={isWishlisted}
                onClick={handleWishlistToggle}
                className={`p-2.5 rounded-full shadow-lg backdrop-blur-md transition-colors duration-300 ${
                  isWishlisted ? 'bg-pink-500 text-white' : 'bg-white/90 text-gray-700 hover:bg-white'
                }`}
              >
                <Heart className={`w-5 h-5 ${isWishlisted ? 'fill-current' : ''}`} />
              </button>

              <button type="button"
                aria-label={`View ${product.name}`}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (product.isLuxePrive && !isLuxeMember) {
                    navigate('/luxe');
                    toast.error("This is a Luxe Prive product. Please become a Luxe Member to view.");
                  } else {
                    navigate(productLink);
                  }
                }}
                className="p-2.5 bg-white/90 text-gray-700 rounded-full shadow-lg backdrop-blur-md hover:bg-white transition-colors duration-300"
              >
                <Eye className="w-5 h-5" />
              </button>
            </div>

            {/* Badges */}
            <div className="absolute top-4 left-4 flex flex-col gap-2 pointer-events-none">
              {discount > 0 && (
                <Motion.span
                  initial={{ scale: 0.8, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  className="bg-red-600 text-white px-3 py-1 text-[10px] font-black rounded-full shadow-lg tracking-wider"
                >
                  {discount}% OFF
                </Motion.span>
              )}
              {product.isNewProduct && (
                <Motion.span
                  initial={{ scale: 0.8, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ delay: 0.1 }}
                  className="bg-emerald-700 text-white px-3 py-1 text-[10px] font-black rounded-full shadow-lg tracking-wider flex items-center gap-1"
                >
                  <Sparkles size={10} /> NEW
                </Motion.span>
              )}
            </div>

            {/* Luxe Indicator */}
            {product.isLuxePrive && (
              <Motion.div
                  className="pointer-events-none absolute bottom-4 left-4 w-12 h-12"
                animate={{ rotate: [0, 5, -5, 0] }}
                transition={{ duration: 4, repeat: Infinity }}
              >
                <img src="/luxeprive.png" alt="Luxe" width={48} height={48} loading="lazy" decoding="async" className="w-full h-full object-contain drop-shadow-[0_0_8px_rgba(255,215,0,0.5)]" />
              </Motion.div>
            )}
          </div>
        </div>

        {/* Content Section */}
        <div className="p-4 space-y-3">
          <Link
            to={product.isLuxePrive && !isLuxeMember ? '#' : productLink}
            onClick={handleProductClick}
            className="block h-10"
          >
            <h3 className="text-sm font-semibold text-gray-800 line-clamp-2 leading-tight group-hover:text-pink-600 transition-colors duration-300">
              {product.name}
            </h3>
          </Link>

          {product.numOfReviews > 0 && (
            <div className="flex items-center gap-1.5">
              <div className="flex items-center gap-0.5 bg-green-700 text-white px-1.5 py-0.5 rounded text-[11px] font-bold">
                <span>{product.averageRating.toFixed(1)}</span>
                <Star size={10} className="fill-current" />
              </div>
              <span className="text-xs text-gray-500">({product.numOfReviews})</span>
            </div>
          )}

          <div className="flex items-center justify-between">
            <div className="flex flex-col gap-1 text-left w-full">
              <div className="flex items-center gap-2">
                <span className="text-base font-black text-gray-900">₹{displayPrice?.toLocaleString('en-IN')}</span>
                {displayMrp > displayPrice && (
                  <span className="text-xs text-gray-600 line-through font-medium">₹{displayMrp.toLocaleString('en-IN')}</span>
                )}
              </div>
              <ProductCouponBadges sku={activeVariation.sku} />
            </div>
          </div>
          
          {/* Swatches */}
          <div className="h-6 flex items-center">
            {variations.length > 1 && (
                <div className="flex items-center gap-1.5">
                    {variations.slice(0, 4).map((variation, index) => (
                        <Motion.button
                            key={index}
                            type="button"
                            aria-label={`Select ${variation.color || variation.sku}`}
                            aria-pressed={activeVariationIndex === index}
                            whileHover={{ scale: 1.2 }}
                            onClick={() => setActiveVariationIndex(index)}
                            onMouseEnter={() => setActiveVariationIndex(index)}
                            className={`w-6 h-6 rounded-full overflow-hidden border transition-all cursor-pointer flex-shrink-0 ${
                                activeVariationIndex === index ? 'border-pink-500 ring-1 ring-pink-500' : 'border-gray-200 hover:border-gray-400'
                            }`}
                        >
                            <div className="w-full h-full bg-gray-100">
                                {variation.images?.[0] ? (
                                    <ResponsiveImage width={48} height={60} imageWidth={160} sizes="48px"
                                      src={variation.images[0]} 
                                      alt="" 
                                      className="w-full h-full object-cover" 
                                    />
                                ) : (
                                  <div 
                                    className="w-full h-full" 
                                    style={{ backgroundColor: variation.colorCode || '#ddd' }}
                                  />
                                )}
                            </div>
                        </Motion.button>
                    ))}
                    {variations.length > 4 && (
                      <span className="text-[10px] font-bold text-gray-600 ml-1">+{variations.length - 4}</span>
                    )}
                </div>
            )}
          </div>
        </div>
      </div>
    </Motion.div>
  );
};

export default ProductCard;
