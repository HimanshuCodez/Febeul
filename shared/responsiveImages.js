// Resize only public ImageKit photos. Preserve signed URLs, animations and other providers.
export function optimizedImage(source, width) {
  if (typeof source !== 'string' || !source || !Number.isFinite(width)) return source;
  try {
    const url = new URL(source);
    if (!['https:', 'http:'].includes(url.protocol) || !['ik.imagekit.io', 'ik.imgkit.net'].includes(url.hostname) || /\.(gif|svg|mp4|webm|mov)(?:$|\?)/i.test(url.pathname) ||
      url.searchParams.has('ik-s') || url.searchParams.has('tr') || url.pathname.includes('/tr:')) return source;
    url.searchParams.set('tr', `w-${Math.round(width)},c-at_max,q-80,f-auto`);
    return url.href;
  } catch { return source; }
}

export function responsiveImageProps(source, { width = 640, widths = [160, 320, 480, 640, 960, 1280], sizes = '100vw' } = {}) {
  const src = optimizedImage(source, width);
  return src === source ? { src } : { src, srcSet: widths.map(value => `${optimizedImage(source, value)} ${value}w`).join(', '), sizes };
}
