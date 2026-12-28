import { useState } from 'react';

export default function BrandLogo(props) {
  const [fallback, setFallback] = useState(false);
  return <img {...props} src={fallback ? '/removebgLogo.png' : '/brand-logo.webp'} onError={() => setFallback(true)} />;
}
