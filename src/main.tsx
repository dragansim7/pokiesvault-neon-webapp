import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import './index.css';

const isTopLevelWindow = (() => {
  try {
    return window.self === window.top;
  } catch {
    return false;
  }
})();

if ('serviceWorker' in navigator && isTopLevelWindow) {
  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        window.setInterval(() => {
          registration.update().catch(() => {});
        }, 60 * 60 * 1000);
      }
    },
    onRegisterError() {
      // Ignore blocked SW registration in restricted browser contexts
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
