let target = null;
const listeners = new Set();
export const getScrollTarget = () => target;
export const subscribeScrollTarget = callback => { listeners.add(callback); return () => listeners.delete(callback); };
export function setScrollTarget(value) {
  if (target === value) return;
  target = value; for (const listener of listeners) listener();
}
