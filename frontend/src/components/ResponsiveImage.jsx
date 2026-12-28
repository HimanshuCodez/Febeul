import { responsiveImageProps } from '../../../shared/responsiveImages.js';
import { createElement } from 'react';

export default function ResponsiveImage({ as: Component = 'img', src, sizes, widths, imageWidth = 640, loading = 'lazy', decoding = 'async', ...props }) {
  return createElement(Component, { ...responsiveImageProps(src, { width: imageWidth, widths, sizes }), loading, decoding, ...props });
}
