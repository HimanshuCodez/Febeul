import { LUXE_FONT_GROUPS, luxeFontUrl } from './luxeAppearance.js';

export const LUXE_POPUP_TEXT_FIELDS = [
  ['brandName', 'Brand name', 'FEBEUL', 40],
  ['brandTagline', 'Brand tagline', 'LINGERIE. LOUNGE. LOVE.', 100],
  ['artTitle', 'Artwork heading', 'A little more', 80],
  ['artEmphasis', 'Artwork italic line', 'lovely.', 80],
  ['artDescription', 'Artwork description', 'Soft details. Extra privileges. All yours.', 180],
  ['invitation', 'Invitation text', 'An invitation to something special', 100],
  ['title', 'Popup heading', 'Your VIP era', 80],
  ['titleEmphasis', 'Heading italic line', 'starts here.', 80],
  ['description', 'Popup description', 'Fall for the little luxuries. Join Febeul Luxe for perks that make every order feel special.', 400],
  ['benefitsHeading', 'Benefits heading', 'Six reasons to fall in love', 100],
  ['joinLabel', 'Join button text', 'Join Luxe', 60],
  ['priceSuffix', 'Price suffix', '/mo', 20],
  ['dismissLabel', 'Dismiss button text', 'Maybe later, keep exploring', 100],
  ['signInLabel', 'Sign-in link text', 'Member? Sign in', 80],
  ['footerText', 'Footer text', 'A little luxury, just for you', 140],
  ['memberInvitation', 'Member invitation', 'Your Luxe VIP lounge', 100],
  ['memberTitle', 'Member heading', 'Welcome back,', 80],
  ['memberTitleEmphasis', 'Member italic line', 'beautiful.', 80],
  ['memberDescription', 'Member description', 'Your membership is active. Enjoy the little luxuries you love.', 400],
  ['memberButtonLabel', 'Member button text', 'Explore your Luxe privileges', 100],
  ['activeMemberLabel', 'Active membership label', 'Your Luxe membership is active', 100],
];

export const LUXE_POPUP_COLOR_FIELDS = [
  ['backgroundColor', 'Popup background', '#fff9fc'],
  ['headingColor', 'Heading and benefit titles', '#522239'],
  ['accentColor', 'Italic text and links', '#c13976'],
  ['textColor', 'Description text', '#896575'],
  ['mutedColor', 'Small text', '#986078'],
  ['cardColor', 'Benefit background', '#fff5fa'],
  ['borderColor', 'Borders', '#f3dce6'],
  ['heroColor', 'Artwork background', '#f7c0d7'],
  ['heroAccentColor', 'Artwork gradient', '#ef96bd'],
  ['heroTextColor', 'Artwork text on desktop', '#ffffff'],
  ['heroMobileTextColor', 'Artwork text on mobile', '#742847'],
  ['buttonColor', 'Join button background', '#d33b7e'],
  ['buttonTextColor', 'Join button text colour', '#ffffff'],
];
export const LUXE_POPUP_SIZE_FIELDS = [
  ['headingSize', 'Heading size (px)', 42, 24, 64],
  ['bodySize', 'Body size (px)', 12, 10, 20],
  ['buttonSize', 'Button size (px)', 14, 10, 24],
];
export const LUXE_POPUP_ICONS = ['Zap', 'Gift', 'Sparkles', 'Tag', 'Headphones', 'Truck', 'Crown', 'Heart', 'Gem'];
export const DEFAULT_LUXE_POPUP = {
  enabled: true, autoOpen: true, autoOpenDelaySeconds: 2,
  ...Object.fromEntries(LUXE_POPUP_TEXT_FIELDS.map(([key, , value]) => [key, value])),
  image: '/luxe-lingerie.gif', stillImage: '/luxe-lingerie-still.gif',
  appearance: {
    headingFont: '', bodyFont: '',
    ...Object.fromEntries(LUXE_POPUP_COLOR_FIELDS.map(([key, , value]) => [key, value])),
    ...Object.fromEntries(LUXE_POPUP_SIZE_FIELDS.map(([key, , value]) => [key, value])),
  },
  benefits: [
    { title: 'Priority Delivery', description: 'Shipped on the fast track', icon: 'Zap', color: '#f59e0b', image: '' },
    { title: '15 Gift Wraps', description: 'Complimentary wrap option', icon: 'Gift', color: '#ec4899', image: '' },
    { title: 'Luxe Prive', description: 'Access to prive sales', icon: 'Sparkles', color: '#eab308', image: '' },
    { title: 'Order Rewards', description: 'Exclusive coupon deals', icon: 'Tag', color: '#10b981', image: '' },
    { title: 'VIP Support', description: 'Dedicated fast assistance', icon: 'Headphones', color: '#8b5cf6', image: '' },
    { title: 'Free Shipping', description: 'Zero delivery fees always', icon: 'Truck', color: '#06b6d4', image: '' },
  ],
};

const hasControlCharacters = value => [...value].some(character => {
  const code = character.charCodeAt(0);
  return (code < 32 && code !== 9 && code !== 10) || code === 127;
});

export function isLuxePopupMediaSource(value) {
  if (typeof value !== 'string' || hasControlCharacters(value) || /[\s\\]/.test(value)) return false;
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  try { return ['https:', 'http:'].includes(new URL(value).protocol); }
  catch { return false; }
}

export function validateLuxePopup(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Enter valid Luxe popup settings.');
  const content = { ...DEFAULT_LUXE_POPUP, ...input };
  const result = {};
  for (const key of ['enabled', 'autoOpen']) {
    if (typeof content[key] !== 'boolean') throw new Error('Choose whether to show and automatically open the popup.');
    result[key] = content[key];
  }
  if (typeof content.autoOpenDelaySeconds !== 'number' || !Number.isFinite(content.autoOpenDelaySeconds) || content.autoOpenDelaySeconds < 0 || content.autoOpenDelaySeconds > 120) throw new Error('Popup delay must be between 0 and 120 seconds.');
  result.autoOpenDelaySeconds = content.autoOpenDelaySeconds;
  for (const [key, label, , max] of LUXE_POPUP_TEXT_FIELDS) {
    if (typeof content[key] !== 'string' || content[key].trim().length > max || hasControlCharacters(content[key])) throw new Error(`${label} must be plain text, up to ${max} characters.`);
    result[key] = content[key].trim();
    if (!result[key] && ['title', 'joinLabel', 'dismissLabel', 'signInLabel', 'memberTitle', 'memberButtonLabel'].includes(key)) throw new Error(`${label} is required.`);
  }
  for (const key of ['image', 'stillImage']) {
    if (typeof content[key] !== 'string' || content[key].length > 2048 || (content[key] && !isLuxePopupMediaSource(content[key]))) throw new Error('Use an http:// or https:// artwork URL, or a storefront image path.');
    result[key] = content[key];
  }
  if (!content.appearance || typeof content.appearance !== 'object' || Array.isArray(content.appearance)) throw new Error('Enter valid popup appearance settings.');
  const appearance = { ...DEFAULT_LUXE_POPUP.appearance, ...content.appearance };
  result.appearance = {};
  for (const key of ['headingFont', 'bodyFont']) {
    if (appearance[key] !== '' && !Object.values(LUXE_FONT_GROUPS).flat().includes(appearance[key])) throw new Error('Choose a font from the popup font list.');
    result.appearance[key] = appearance[key];
  }
  for (const [key, label] of LUXE_POPUP_COLOR_FIELDS) {
    if (typeof appearance[key] !== 'string' || !/^#[\da-f]{6}$/i.test(appearance[key])) throw new Error(`${label} must be a six-digit hex colour.`);
    result.appearance[key] = appearance[key].toLowerCase();
  }
  for (const [key, label, , min, max] of LUXE_POPUP_SIZE_FIELDS) {
    if (typeof appearance[key] !== 'number' || !Number.isFinite(appearance[key]) || appearance[key] < min || appearance[key] > max) throw new Error(`${label} must be between ${min} and ${max}.`);
    result.appearance[key] = appearance[key];
  }
  if (!Array.isArray(content.benefits) || content.benefits.length !== 6) throw new Error('Provide all six membership benefits.');
  result.benefits = content.benefits.map((benefit, index) => {
    if (!benefit || typeof benefit.title !== 'string' || !benefit.title.trim() || benefit.title.length > 80 || typeof benefit.description !== 'string' || benefit.description.length > 180) throw new Error(`Benefit ${index + 1} needs a title and description, within their character limits.`);
    if (!LUXE_POPUP_ICONS.includes(benefit.icon) || !/^#[\da-f]{6}$/i.test(benefit.color)) throw new Error(`Choose a valid icon and colour for benefit ${index + 1}.`);
    if (typeof benefit.image !== 'string' || benefit.image.length > 2048 || (benefit.image && !isLuxePopupMediaSource(benefit.image))) throw new Error(`Enter a valid image URL for benefit ${index + 1}.`);
    return { title: benefit.title.trim(), description: benefit.description.trim(), icon: benefit.icon, color: benefit.color.toLowerCase(), image: benefit.image };
  });
  return result;
}

export function resolveLuxePopup(input) {
  try { return validateLuxePopup(input ?? {}); }
  catch { return validateLuxePopup(); }
}

export function luxePopupStyle(content) {
  const { appearance } = resolveLuxePopup(content);
  return {
    ...Object.fromEntries(LUXE_POPUP_COLOR_FIELDS.map(([key]) => [`--popup-${key}`, appearance[key]])),
    ...Object.fromEntries(LUXE_POPUP_SIZE_FIELDS.map(([key]) => [`--popup-${key}`, `${appearance[key]}px`])),
    '--popup-heading-font': appearance.headingFont === 'system-ui' ? 'system-ui' : appearance.headingFont ? `"${appearance.headingFont}", serif` : 'var(--accent-font, "Playfair Display", serif)',
    '--popup-body-font': appearance.bodyFont === 'system-ui' ? 'system-ui' : appearance.bodyFont ? `"${appearance.bodyFont}", sans-serif` : 'var(--primary-font, "Inter", sans-serif)',
  };
}

export const luxePopupFontUrl = content => luxeFontUrl({ headingFont: content?.appearance?.headingFont || 'Arial', bodyFont: content?.appearance?.bodyFont || 'Arial' });
