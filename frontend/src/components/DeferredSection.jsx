import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getScrollTarget, subscribeScrollTarget } from '../utils/scrollSignals';

export default function DeferredSection({ children, label, height = 600, contentHasLandmark = false }) {
  const ref = useRef(null);
  const [ready, setReady] = useState(false);
  const target = useSyncExternalStore(subscribeScrollTarget, getScrollTarget, () => null);
  useEffect(() => {
    const node = ref.current;
    if (!node || ready) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setReady(true); observer.disconnect(); } }, { rootMargin: '300px' });
    observer.observe(node); return () => observer.disconnect();
  }, [ready]);
  useEffect(() => {
    if (target === null || ready || !ref.current) return;
    // Returning to a deep position must also fill the deferred sections above it.
    if (ref.current.getBoundingClientRect().top + window.scrollY <= target + window.innerHeight + 300) setReady(true);
  }, [target, ready]);
  const fallback = <div aria-hidden="true" style={{ minHeight: height }} className="bg-gray-50" />;
  return <div ref={ref} role={ready && contentHasLandmark ? undefined : 'region'} aria-label={ready && contentHasLandmark ? undefined : label} tabIndex={ready ? -1 : 0} onFocus={() => setReady(true)} style={ready ? undefined : { minHeight: height }}>
    {ready ? <Suspense fallback={fallback}>{children}</Suspense> : fallback}
  </div>;
}
