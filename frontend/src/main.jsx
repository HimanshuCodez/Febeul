import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { GoogleOAuthProvider } from '@react-oauth/google';
import axios from 'axios';
import { installAffiliateTracking } from './affiliate/bridge.js';

const removeAffiliateTracking = installAffiliateTracking(axios, window, import.meta.env.VITE_BACKEND_URL || window.location.origin);
if (import.meta.hot) import.meta.hot.dispose(removeAffiliateTracking);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <GoogleOAuthProvider clientId={import.meta.env.VITE_GOOGLE_CLIENT_ID}>
      <App />
    </GoogleOAuthProvider>
  </StrictMode>,
)
