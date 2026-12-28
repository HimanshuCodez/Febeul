import { create } from 'zustand';
import axios from 'axios';
import { DEFAULT_STOREFRONT_THEME, isStorefrontTheme, resolveStorefrontTheme } from '../../../shared/storefrontTheme.js';
import { bootstrapContent } from '../utils/storefrontBootstrap';

const cacheKey = 'febeul.storefront-theme';
const initialTheme = () => {
  if (bootstrapContent('themeSettings')) return resolveStorefrontTheme(bootstrapContent('themeSettings'));
  try { return resolveStorefrontTheme(JSON.parse(localStorage.getItem(cacheKey))); }
  catch { return { ...DEFAULT_STOREFRONT_THEME }; }
};
const useThemeStore = create(set => ({
  ...initialTheme(),
  applyTheme: value => {
    if (!isStorefrontTheme(value)) return;
    const theme = resolveStorefrontTheme(value);
    set(theme);
    try { localStorage.setItem(cacheKey, JSON.stringify(theme)); } catch { /* Use the server setting without storage. */ }
  },
}));

let pending;
export function refreshStorefrontTheme() {
  if (pending) return pending;
  pending = (async () => {
    try {
      const { data } = await axios.get(`${import.meta.env.VITE_BACKEND_URL}/api/cms/themeSettings`, { timeout: 5000 });
      if (data.success && isStorefrontTheme(data.content)) useThemeStore.getState().applyTheme(data.content);
    } catch { /* Keep the last confirmed theme; shopping stays available. */ }
  })().finally(() => { pending = undefined; });
  return pending;
}

export function startStorefrontThemeSync() {
  const refreshVisible = () => { if (!document.hidden) void refreshStorefrontTheme(); };
  const timer = window.setInterval(refreshVisible, 15000);
  window.addEventListener('focus', refreshVisible);
  document.addEventListener('visibilitychange', refreshVisible);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener('focus', refreshVisible);
    document.removeEventListener('visibilitychange', refreshVisible);
  };
}

export default useThemeStore;
