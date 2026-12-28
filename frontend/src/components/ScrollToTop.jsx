import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { setScrollTarget } from '../utils/scrollSignals';

const storageKey = 'febeul.scroll-positions.v1';
const limit = 100;
const point = () => ({ x: window.scrollX, y: window.scrollY });
function remember(positions, key, value) {
  positions.delete(key); positions.set(key, value);
  while (positions.size > limit) positions.delete(positions.keys().next().value);
}
function persist(positions) {
  try { sessionStorage.setItem(storageKey, JSON.stringify([...positions])); } catch { /* Memory still works when storage is unavailable. */ }
}
function readPositions() {
  try {
    const entries = JSON.parse(sessionStorage.getItem(storageKey) || '[]');
    return new Map(Array.isArray(entries) ? entries.filter(entry => Array.isArray(entry) && typeof entry[0] === 'string' &&
      ['x', 'y'].every(axis => Number.isFinite(entry[1]?.[axis]) && entry[1][axis] >= 0)).slice(-limit) : []);
  } catch { return new Map(); }
}

export default function ScrollToTop() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const positions = useRef(new Map());
  const active = useRef(null);
  const pending = useRef(null);

  useLayoutEffect(() => {
    positions.current = readPositions();
    const previousRestoration = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    let writeTimer;
    const save = () => {
      const entry = active.current;
      if (!entry || entry.restoring) return;
      entry.point = point(); remember(positions.current, entry.key, entry.point);
    };
    const flush = () => { save(); clearTimeout(writeTimer); persist(positions.current); };
    const onScroll = () => { save(); clearTimeout(writeTimer); writeTimer = setTimeout(() => persist(positions.current), 150); };
    const onInput = event => {
      if (event.type === 'keydown' && ['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
      pending.current?.();
      if (active.current) active.current.restoring = false;
      save();
    };
    const onVisibility = () => { if (document.hidden) flush(); };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('popstate', flush, true);
    document.addEventListener('click', flush, true);
    for (const name of ['wheel', 'touchstart', 'pointerdown', 'keydown']) window.addEventListener(name, onInput, { passive: true, capture: true });
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      flush(); pending.current?.();
      history.scrollRestoration = previousRestoration;
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('popstate', flush, true);
      document.removeEventListener('click', flush, true);
      for (const name of ['wheel', 'touchstart', 'pointerdown', 'keydown']) window.removeEventListener(name, onInput, true);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useLayoutEffect(() => {
    pending.current?.();
    const previous = active.current;
    if (previous) remember(positions.current, previous.key, previous.point);
    const key = JSON.stringify([location.key, location.pathname, location.search, location.hash]);
    const saved = navigationType === 'POP' ? positions.current.get(key) : null;
    const target = saved || (previous?.pathname === location.pathname ? previous.point : { x: 0, y: 0 });
    const entry = { key, pathname: location.pathname, point: { ...target }, restoring: Boolean(saved) };
    active.current = entry; remember(positions.current, key, entry.point);
    let anchor;
    try { anchor = !saved && location.hash ? decodeURIComponent(location.hash.slice(1)) : null; } catch { /* Invalid fragment. */ }
    // A fresh document already has the browser's initial position. Reading its
    // scroll offsets here forces layout of the newly committed storefront before
    // the first frame. Keep early user scrolling and let the browser paint it.
    // Saved positions, fragment links and in-app navigation still restore below.
    if (!previous && !saved && !anchor) return;
    const apply = () => {
      if (entry.restoring) {
        setScrollTarget(entry.point.y);
        // Images above the restored viewport still contribute to its final layout.
        for (const image of document.images) {
          if (image.loading === 'lazy' && image.getBoundingClientRect().top + window.scrollY < entry.point.y + window.innerHeight) image.loading = 'eager';
        }
      }
      if (anchor) {
        const element = document.getElementById(anchor);
        if (element) {
          entry.point = { x: 0, y: Math.max(0, window.scrollY + element.getBoundingClientRect().top - (document.querySelector('header[data-active-theme]')?.offsetHeight || 0) - 16) };
          remember(positions.current, key, entry.point);
        }
      }
      if (Math.abs(window.scrollX - entry.point.x) > 1 || Math.abs(window.scrollY - entry.point.y) > 1) window.scrollTo({ left: entry.point.x, top: entry.point.y, behavior: 'instant' });
    };
    apply();
    // Returning pages can initially be shorter while their API data/images load.
    // Retry on layout changes, rather than saving the browser's clamped position.
    if (!anchor && target.x === 0 && target.y === 0) { entry.restoring = false; return; }
    entry.restoring = true;
    setScrollTarget(entry.point.y);
    const html = document.documentElement;
    const previousAnchor = html.style.overflowAnchor;
    html.style.overflowAnchor = 'none';
    let frame;
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(apply); };
    const observer = new ResizeObserver(schedule);
    observer.observe(document.body);
    const root = document.getElementById('root'); if (root) observer.observe(root);
    const contentObserver = new MutationObserver(schedule);
    if (root) contentObserver.observe(root, { childList: true, subtree: true });
    document.addEventListener('load', schedule, true);
    window.addEventListener('resize', schedule);
    let stopped = false;
    const stop = () => {
      stopped = true; observer.disconnect(); contentObserver.disconnect(); cancelAnimationFrame(frame); clearTimeout(deadline);
      document.removeEventListener('load', schedule, true);
      window.removeEventListener('resize', schedule);
      html.style.overflowAnchor = previousAnchor;
      entry.restoring = false;
      if (pending.current === stop) { pending.current = null; setScrollTarget(null); }
    };
    const deadline = setTimeout(stop, 30000);
    pending.current = stop;
    document.fonts?.ready.then(() => { if (!stopped) schedule(); });
    schedule();
    return stop;
  }, [location, navigationType]);

  return null;
}
