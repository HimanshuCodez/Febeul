import { policyImageSource } from '../../../shared/policyImages.js';

export default function PolicyImage({ item }) {
  const source = policyImageSource(item.src);
  if (!source) return null;
  return (
    <figure className="min-w-0 space-y-2">
      <img src={source} alt={typeof item.alt === 'string' ? item.alt : ''} loading="lazy" className="mx-auto block h-auto max-w-full rounded-xl" />
      {typeof item.caption === 'string' && item.caption && <figcaption className="break-words text-center text-sm leading-relaxed text-gray-600">{item.caption}</figcaption>}
    </figure>
  );
}
