import React, { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import Hero from '../components/HeroSection'
import OfferBar from '../components/ReturnBanner'
import StylesSection from '../components/Banner'
import Spotlight from '../components/Spotlight'
import BlackBanner from '../components/BlackBanner'
import ProductDealBanner from '../components/ProductDealer'
import AboutUs from '../components/AboutUs'
import LingerieRobeSection from '../components/Pose'
import DiscountBanner from '../components/JoinNow'
import Aboutt from '../components/Aboutt'
import AllProductsCarousel from '../components/Extras/AllProductsCarousel'
import BestSellerCarousel from '../components/Extras/BestSellerCarousel'
import FebeulMembership from '../components/Membership'
import HomeGiftOffer from '../components/HomeGiftOffer'
import { SeasonalAtmosphere } from '../components/SeasonalDecor'
import useThemeStore from '../store/themeStore'
import ShoppingDiscovery from '../components/ShoppingDiscovery'

const SectionHeading = ({ title, subtitle, subtitleLink }) => (
  <div className="home-collection-heading mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
    <div>
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.35em] text-pink-500">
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
    <div className={activeTheme !== 'none' ? `seasonal-home${activeTheme === 'christmas' ? ' christmas-home' : ''}` : undefined}>
      <FebeulMembership autoOpenDelay={2000} autoOpenPaused={giftOpen || returningToGift} centered />
      <HomeGiftOffer open={giftOpen} onOpenChange={setGiftOpen} />
      {activeTheme !== 'none' && <SeasonalAtmosphere theme={activeTheme} />}
      <Hero />
      <OfferBar />
      <div className=''><Spotlight /></div>
      <div className=''><BlackBanner /></div>
     
      <div className=''><DiscountBanner /></div>
      <div className=''><LingerieRobeSection /></div>
      <div className=''><StylesSection /></div>
      {/* <AboutUs />
      <div><Aboutt /></div> */}
      <section className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8">
        <SectionHeading
          title="Trendings"
          subtitle="Browse the full collection"
          subtitleLink="/products"
        />
        <AllProductsCarousel />
      </section>
      <section className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8">
        <SectionHeading
          title="Our Best Seller"
          subtitle="The most popular picks"
          subtitleLink="/bestsellers"
        />
        <BestSellerCarousel />
      </section>
      <ShoppingDiscovery />

    </div>
  )
}

export default Home
