// Resize only public ImageKit photos. Preserve signed URLs, animations and other providers.
export function optimizedImage(source, width, { quality = 80, format = 'auto' } = {}) {
  if (typeof source !== 'string' || !source || !Number.isFinite(width)) return source;
  try {
    const url = new URL(source);
    if (!['https:', 'http:'].includes(url.protocol) || !['ik.imagekit.io', 'ik.imgkit.net'].includes(url.hostname) || /\.(gif|svg|mp4|webm|mov)(?:$|\?)/i.test(url.pathname) ||
      url.searchParams.has('ik-s') || url.searchParams.has('tr') || url.pathname.includes('/tr:')) return source;
    const imageQuality = Number.isFinite(quality) ? Math.max(1, Math.min(100, Math.round(quality))) : 80;
    const imageFormat = format === 'avif' ? 'avif' : 'auto';
    url.searchParams.set('tr', `w-${Math.round(width)},c-at_max,q-${imageQuality},f-${imageFormat}`);
    return url.href;
  } catch { return source; }
}

export function responsiveImageProps(source, { width = 640, widths = [160, 320, 480, 640, 960, 1280], sizes = '100vw', quality = 80, format = 'auto' } = {}) {
  const options = { quality, format };
  const src = optimizedImage(source, width, options);
  return src === source ? { src } : { src, srcSet: widths.map(value => `${optimizedImage(source, value, options)} ${value}w`).join(', '), sizes };
}

export function heroImageProps(source, { mobile = false, format = 'auto' } = {}) {
  const compact = mobile && format === 'avif';
  return responsiveImageProps(source, { width: compact ? 640 : 1280, widths: compact ? [360, 480, 640] : mobile ? [360, 480, 640, 750, 960] : [640, 960, 1280, 1600, 1920], format, quality: format === 'avif' ? (compact ? 60 : 65) : 80 });
}
