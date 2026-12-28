export function policyImageSource(value) {
  if (typeof value !== 'string') return '';
  const source = value.trim();
  if (!source || source.length > 4096 || /[\\\u0000-\u001f\u007f]/.test(source)) return '';
  if (source.startsWith('/') && !source.startsWith('//')) return source;
  try {
    const url = new URL(source);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? source : '';
  } catch { return ''; }
}

export function policyImageError(sections) {
  for (const section of Array.isArray(sections) ? sections : []) {
    for (const item of Array.isArray(section?.content) ? section.content : []) {
      if (item?.type === 'image' && !policyImageSource(item.src)) return 'Upload an image or enter a valid image URL before saving.';
      if (item?.type === 'image' && ['alt', 'caption'].some(key => item[key] !== undefined && typeof item[key] !== 'string')) return 'Image descriptions and captions must be text.';
    }
  }
  return '';
}
