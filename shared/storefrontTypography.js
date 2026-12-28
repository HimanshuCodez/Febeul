const SYSTEM_FONTS = new Set(['Arial', 'Verdana', 'Georgia', 'Times New Roman', 'Courier New', 'system-ui']);

// Share the exact URL between the initial HTML and CMS updates so the browser
// discovers the configured fonts early and reuses the same stylesheet.
export function typographyFontUrl(settings = {}) {
  const fonts = [...new Set([settings.primaryFont, settings.accentFont])]
    .filter(font => typeof font === 'string' && font.trim() && !SYSTEM_FONTS.has(font));
  if (!fonts.length) return '';
  const families = fonts.map(font => `family=${encodeURIComponent(font).replace(/%20/g, '+')}:wght@300;400;500;600;700;800`);
  return `https://fonts.googleapis.com/css2?${families.join('&')}&display=swap`;
}
