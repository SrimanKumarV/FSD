import React from 'react';
import ReactDOM from 'react-dom/client';
import { GoogleOAuthProvider } from '@react-oauth/google';
import './index.css';
import './styles/themeTokens.css';
import App from './App';
import { registerServiceWorker } from './utils/streakPushNotification';
import { initFrontendSentry } from './utils/sentry';
// Simple-Peer Polyfills for CRA v5 (Webpack 5)
import process from 'process';
import { Buffer } from 'buffer';

initFrontendSentry();
window.process = process;
window.Buffer = Buffer;
window.global = window;

const googleClientId = process.env.REACT_APP_GOOGLE_CLIENT_ID || '';

// Initialize Web Push & Streak Service Worker
registerServiceWorker();

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <GoogleOAuthProvider clientId={googleClientId}>
      <App />
    </GoogleOAuthProvider>
  </React.StrictMode>
);
