const channels = value => /^#[a-f\d]{6}$/i.test(value || '') ? [1, 3, 5].map(index => parseInt(value.slice(index, index + 2), 16)) : null;
const luminance = rgb => rgb.map(value => { const c = value / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
export function contrastRatio(foreground, background) {
  const a = channels(foreground), b = channels(background);
  if (!a || !b) return 0;
  const first = luminance(a), second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}
export function readableColor(foreground, background, minimum = 4.5) {
  const rgb = channels(foreground), bg = channels(background);
  if (!rgb || !bg) return foreground;
  if (contrastRatio(foreground, background) >= minimum) return foreground;
  const destination = contrastRatio('#ffffff', background) > contrastRatio('#000000', background) ? 255 : 0;
  for (let amount = 0.02; amount <= 1.01; amount += 0.02) {
    const result = '#' + rgb.map(c => Math.round(c + (destination - c) * Math.min(amount, 1)).toString(16).padStart(2, '0')).join('');
    if (contrastRatio(result, background) >= minimum) return result;
  }
  return destination ? '#ffffff' : '#000000';
}
