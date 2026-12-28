import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { DEFAULT_HERO_INTERVAL_SECONDS, normalizeHeroCarousel } from "../../../shared/heroCarousel.js";
import ResponsiveImage from './ResponsiveImage';
import { bootstrapContent } from '../utils/storefrontBootstrap';
import { heroImageProps } from '../../../shared/responsiveImages.js';

const FALLBACK_IMAGE = "/purple.jpg";
const FALLBACK_SLIDES = [{ desktop: FALLBACK_IMAGE, mobile: FALLBACK_IMAGE, link: "" }];
const backendUrl = import.meta.env.VITE_BACKEND_URL;
const seed = bootstrapContent('hero_carousel');
const initialCarousel = normalizeHeroCarousel(seed);

const Hero = () => {
  const [slides, setSlides] = useState(initialCarousel.slides.length ? initialCarousel.slides : FALLBACK_SLIDES);
  const [intervalSeconds, setIntervalSeconds] = useState(initialCarousel.intervalSeconds || DEFAULT_HERO_INTERVAL_SECONDS);
  const [loading, setLoading] = useState(!seed);
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 768);
  const [currentSlide, setCurrentSlide] = useState(0);
  const [aspectRatios, setAspectRatios] = useState({});
  const [failedSources, setFailedSources] = useState({});
  const [preparedSlides, setPreparedSlides] = useState(() => new Set([0]));

  useEffect(() => {
    const controller = new AbortController();
    const fetchCarouselData = async () => {
      try {
        const response = await axios.get(`${backendUrl}/api/cms/hero_carousel`, { signal: controller.signal });
        const content = response.data.success && response.data.content;
        const carousel = normalizeHeroCarousel(content);
        const validSlides = carousel.slides.filter(slide =>
          slide && [slide.desktop, slide.mobile].some(source => typeof source === "string" && source.trim())
        );
        setSlides(validSlides.length ? validSlides : FALLBACK_SLIDES);
        setIntervalSeconds(carousel.intervalSeconds);
      } catch (error) {
        if (!axios.isCancel(error)) console.error("Error fetching carousel data:", error);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    fetchCarouselData();
    const viewport = window.matchMedia("(max-width: 767px)");
    const updateViewport = () => setIsMobile(viewport.matches);
    viewport.addEventListener("change", updateViewport);
    return () => {
      controller.abort();
      viewport.removeEventListener("change", updateViewport);
    };
  }, []);

  useEffect(() => {
    if (slides.length < 2) return;
    const interval = window.setInterval(() => {
      setCurrentSlide(previous => (previous + 1) % slides.length);
    }, intervalSeconds * 1000);
    return () => window.clearInterval(interval);
  }, [slides.length, intervalSeconds]);

  useEffect(() => {
    if (loading || slides.length < 2) return;
    const next = (currentSlide + 1) % slides.length;
    const timer = setTimeout(() => setPreparedSlides(previous => new Set([...previous, next])), Math.max(0, intervalSeconds * 1000 - 1000));
    return () => clearTimeout(timer);
  }, [currentSlide, intervalSeconds, slides.length, loading]);

  const getSource = (slide) => {
    const sources = isMobile ? [slide?.mobile, slide?.desktop] : [slide?.desktop, slide?.mobile];
    return sources.find(source => typeof source === "string" && source.trim() && !failedSources[source]) || FALLBACK_IMAGE;
  };

  const rememberAspectRatio = useCallback((source, image) => {
    if (!image.naturalWidth || !image.naturalHeight) return;
    const ratio = image.naturalWidth / image.naturalHeight;
    setAspectRatios(previous => previous[source] === ratio ? previous : { ...previous, [source]: ratio });
  }, []);
  const markSourceFailed = useCallback(source => {
    if (source !== FALLBACK_IMAGE) setFailedSources(previous => ({ ...previous, [source]: true }));
  }, []);

  if (loading) {
    return <div className="w-full aspect-[9/16] md:aspect-video bg-gray-100 animate-pulse" aria-label="Loading featured collections" />;
  }

  const activeSource = getSource(slides[currentSlide]);

  return (
    <section
      aria-label="Featured collections"
      aria-roledescription="carousel"
      className="relative w-full overflow-hidden bg-gray-100"
      style={{ aspectRatio: aspectRatios[activeSource] || (isMobile ? "9 / 16" : "16 / 9") }}
    >
      <div
        className="absolute inset-0 flex w-full items-start transition-transform duration-500 ease-in-out motion-reduce:transition-none"
        style={{ transform: `translateX(-${currentSlide * 100}%)` }}
      >
        {slides.map((slide, index) => {
          const source = getSource(slide);
          const avif = heroImageProps(source, { mobile: isMobile, format: 'avif' });
          const media = (
            <picture className="block w-full">
            {avif.srcSet && <source type="image/avif" srcSet={avif.srcSet} sizes="100vw" />}
            <ResponsiveImage
              src={source}
              alt={slide.alt || `Featured nightwear collection ${index + 1}`}
              imageWidth={1280}
              widths={isMobile ? [360, 480, 640, 750, 960] : [640, 960, 1280, 1600, 1920]}
              sizes="100vw"
              width={1280}
              height={Math.round(1280 / (aspectRatios[source] || (isMobile ? 9 / 16 : 16 / 9)))}
              loading={index === 0 || index === currentSlide ? 'eager' : 'lazy'}
              fetchPriority={index === 0 ? 'high' : 'low'}
              className="block w-full h-auto"
              onLoad={event => rememberAspectRatio(source, event.currentTarget)}
              onError={() => markSourceFailed(source)}
            />
            </picture>
          );
          return (
            <div key={index} className="w-full flex-shrink-0" aria-hidden={index !== currentSlide}>
              {(index === currentSlide || preparedSlides.has(index)) && (slide.link ? <Link to={slide.link} className="block w-full" tabIndex={index === currentSlide ? 0 : -1}>{media}</Link> : media)}
            </div>
          );
        })}
      </div>
    </section>
  );
};

export default Hero;
