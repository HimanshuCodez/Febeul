import React, { lazy, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import Hero from '../components/HeroSection'
import OfferBar from '../components/ReturnBanner'
import StylesSection from '../components/Banner';
import Spotlight from '../components/Spotlight'
const BlackBanner = lazy(() => import('../components/BlackBanner'));
import LingerieRobeSection from '../components/Pose';
import DiscountBanner from '../components/JoinNow';
const AllProductsCarousel = lazy(() => import('../components/Extras/AllProductsCarousel'));
const BestSellerCarousel = lazy(() => import('../components/Extras/BestSellerCarousel'));
import DeferredSection from '../components/DeferredSection';
import FebeulMembership from '../components/Membership'
import HomeGiftOffer from '../components/HomeGiftOffer'
import { SeasonalAtmosphere } from '../components/SeasonalDecor'
import useThemeStore from '../store/themeStore'
import ShoppingDiscovery from '../components/ShoppingDiscovery'

const SectionHeading = ({ title, subtitle, subtitleLink }) => (
  <div className="home-collection-heading mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
    <div>
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.35em] text-pink-700">
        Collection
      </p>
      <h2 className="text-3xl font-light tracking-tight text-gray-900 sm:text-4xl">
        {title}
      </h2>
    </div>
    {subtitle ? (
      subtitleLink ? (
        <Link
          to={subtitleLink}
          className="max-w-xl text-sm leading-6 text-gray-500 underline decoration-pink-300 underline-offset-4 transition-colors hover:text-pink-600"
        >
          {subtitle}
        </Link>
      ) : (
        <p className="max-w-xl text-sm leading-6 text-gray-500">
          {subtitle}
        </p>
      )
    ) : null}
  </div>
);

const Home = () => {
  const activeTheme = useThemeStore(state => state.activeTheme);
  const [giftOpen, setGiftOpen] = useState(false);
  const location = useLocation();
  const returningToGift = new URLSearchParams(location.search).get('gift') === '1';
  return (
    <main id="main-content" className={activeTheme !== 'none' ? `seasonal-home${activeTheme === 'christmas' ? ' christmas-home' : ''}` : undefined}>
      <FebeulMembership autoOpenDelay={2000} autoOpenPaused={giftOpen || returningToGift} centered />
      <HomeGiftOffer open={giftOpen} onOpenChange={setGiftOpen} />
      {activeTheme !== 'none' && <SeasonalAtmosphere theme={activeTheme} />}
      <Hero />
      <OfferBar />
      <div className="home-deferred-section"><Spotlight /></div>
      <DeferredSection label="Live shopping" height={900}><BlackBanner /></DeferredSection>
     
      <div className="home-deferred-section"><DiscountBanner /></div>
      <div className="home-deferred-section"><LingerieRobeSection /></div>
      <div className="home-deferred-section"><StylesSection /></div>
      <section className="home-deferred-section mx-auto max-w-[1440px] px-4 py-8 sm:px-8">
        <SectionHeading
          title="Trendings"
          subtitle="Browse the full collection"
          subtitleLink="/products"
        />
        <DeferredSection label="Trending products" height={450}><AllProductsCarousel /></DeferredSection>
      </section>
      <section className="home-deferred-section mx-auto max-w-[1440px] px-4 py-8 sm:px-8">
        <SectionHeading
          title="Our Best Seller"
          subtitle="The most popular picks"
          subtitleLink="/bestsellers"
        />
        <DeferredSection label="Bestselling products" height={450}><BestSellerCarousel /></DeferredSection>
      </section>
      <ShoppingDiscovery />

    </main>
  )
}

export default Home
