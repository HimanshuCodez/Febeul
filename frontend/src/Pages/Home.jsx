import React, { lazy, Suspense } from 'react'
import { Link } from 'react-router-dom'
import Hero from '../components/HeroSection'
import OfferBar from '../components/ReturnBanner'
const StylesSection = lazy(() => import('../components/Banner'));
const Spotlight = lazy(() => import('../components/Spotlight'));
const BlackBanner = lazy(() => import('../components/BlackBanner'));
const LingerieRobeSection = lazy(() => import('../components/Pose'));
const DiscountBanner = lazy(() => import('../components/JoinNow'));
const AllProductsCarousel = lazy(() => import('../components/Extras/AllProductsCarousel'));
const BestSellerCarousel = lazy(() => import('../components/Extras/BestSellerCarousel'));
import DeferredSection from '../components/DeferredSection';
import AfterFirstPaint from '../components/AfterFirstPaint';
const HomeEnhancements = lazy(() => import('../components/HomeEnhancements'));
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
  return (
    <main id="main-content" className={activeTheme !== 'none' ? `seasonal-home${activeTheme === 'christmas' ? ' christmas-home' : ''}` : undefined}>
      <AfterFirstPaint><Suspense fallback={null}><HomeEnhancements activeTheme={activeTheme} /></Suspense></AfterFirstPaint>
      <Hero />
      <OfferBar />
      <DeferredSection label="Shop by category" height={550}><Spotlight /></DeferredSection>
      <DeferredSection label="Live shopping" height={900}><BlackBanner /></DeferredSection>
     
      <DeferredSection label="Membership offers" height={300}><DiscountBanner /></DeferredSection>
      <DeferredSection label="Pose collection" height={700} contentHasLandmark><LingerieRobeSection /></DeferredSection>
      <DeferredSection label="Style categories" height={700} contentHasLandmark><StylesSection /></DeferredSection>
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
