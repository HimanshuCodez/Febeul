import { useEffect, useState } from 'react';
export default function useViewport(margin = '200px') {
  const [node, setNode] = useState(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: margin });
    observer.observe(node); return () => observer.disconnect();
  }, [node, margin]);
  return [setNode, visible];
}
