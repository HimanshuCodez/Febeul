import { useMemo, useSyncExternalStore } from 'react';
import axios from 'axios';
import useAuthStore from '../store/authStore';

const backendUrl = import.meta.env.VITE_BACKEND_URL;
const ttl = 60000;
const stores = new Map();
const empty = [];
const waiting = { subscribe: () => () => {}, snapshot: () => empty };

function couponStore(key, token) {
  if (stores.has(key)) return stores.get(key);
  let coupons = empty, fetchedAt = 0, pending, timer;
  const listeners = new Set();
  const refresh = () => {
    if (document.visibilityState === 'hidden' || pending || (fetchedAt && Date.now() - fetchedAt < ttl)) return;
    pending = axios.get(`${backendUrl}/api/coupon/${token ? 'all' : 'active'}`, token ? { headers: { token } } : {})
      .then(({ data }) => {
        coupons = data.success && Array.isArray(data.coupons) ? data.coupons : empty;
        fetchedAt = data.success ? Date.now() : 0;
      })
      .catch(() => { coupons = empty; fetchedAt = 0; })
      .finally(() => { pending = null; for (const listener of listeners) listener(); });
  };
  const store = {
    snapshot: () => coupons,
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) {
        window.addEventListener('focus', refresh);
        document.addEventListener('visibilitychange', refresh);
        timer = setInterval(refresh, ttl);
        refresh();
      }
      return () => {
        listeners.delete(listener);
        if (!listeners.size) {
          clearInterval(timer);
          window.removeEventListener('focus', refresh);
          document.removeEventListener('visibilitychange', refresh);
        }
      };
    },
  };
  stores.set(key, store);
  return store;
}

export default function useActiveProductCoupons() {
  const { token, isAuthenticated, user } = useAuthStore();
  const signedIn = Boolean(token && isAuthenticated);
  const key = signedIn
    ? user ? JSON.stringify([token, user._id, user.email, user.isLuxeMember, user.luxeMembershipExpires]) : null
    : 'guest';
  const store = useMemo(() => key === null ? waiting : couponStore(key, signedIn ? token : null), [key, signedIn, token]);
  return useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
}
