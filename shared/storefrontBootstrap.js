import { normalizeHeroCarousel } from './heroCarousel.js';
import { resolveStorefrontTheme } from './storefrontTheme.js';
export const STOREFRONT_BOOTSTRAP_NAMES = ['settings', 'typographySettings', 'themeSettings', 'hero_carousel'];
const typographyFields = ['primaryFont', 'accentFont', 'primaryWeight', 'primaryLineHeight', 'primaryLetterSpacing', 'accentWeight', 'accentLineHeight', 'accentLetterSpacing', 'headingTransform', 'baseFontSize', 'h1Size', 'h2Size', 'h3Size', 'mobileBaseFontSize', 'mobileH1Size'];
export function publicStorefrontBootstrap(input = {}) {
  const hero = normalizeHeroCarousel(input.hero_carousel);
  return {
    settings: { maintenanceMode: input.settings?.maintenanceMode === true },
    typographySettings: Object.fromEntries(typographyFields.filter(key => ['string', 'number'].includes(typeof input.typographySettings?.[key])).map(key => [key, input.typographySettings[key]])),
    themeSettings: resolveStorefrontTheme(input.themeSettings),
    hero_carousel: { ...hero, slides: hero.slides.slice(0, 30).map(slide => Object.fromEntries(['desktop', 'mobile', 'link', 'alt'].filter(key => typeof slide?.[key] === 'string').map(key => [key, slide[key].slice(0, 4096)]))) },
  };
}
