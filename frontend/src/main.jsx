import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import axios from 'axios';
import { LazyMotion } from 'framer-motion';
import { installAffiliateTracking } from './affiliate/bridge.js';

const removeAffiliateTracking = installAffiliateTracking(axios, window, import.meta.env.VITE_BACKEND_URL || window.location.origin);
if (import.meta.hot) import.meta.hot.dispose(removeAffiliateTracking);
const loadMotionFeatures = () => import('./utils/motionFeatures.js').then(module => module.default);

const mount = () => createRoot(document.getElementById('root')).render(
  <StrictMode>
    <LazyMotion features={loadMotionFeatures}>
      <App />
    </LazyMotion>
  </StrictMode>,
)

const styles = [...document.querySelectorAll('link[data-storefront-style]')];
if (!styles.length) mount();
else Promise.all(styles.map(link => new Promise(resolve => {
  if (link.sheet) return resolve();
  link.addEventListener('load', () => { if (link.rel === 'stylesheet') resolve(); });
  link.addEventListener('error', resolve, { once: true });
  link.rel = 'stylesheet';
  link.removeAttribute('as');
}))).then(mount);
