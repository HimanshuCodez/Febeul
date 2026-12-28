import { useEffect, useState } from 'react';

// Give the collection and navigation a frame before mounting secondary tools.
export default function AfterFirstPaint({ children }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let timer;
    const frame = requestAnimationFrame(() => { timer = setTimeout(() => setReady(true), 0); });
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }, []);
  return ready ? children : null;
}
