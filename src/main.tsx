import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { initAndroidBridge, isRunningInsideAndroidApk } from './utils/androidBridge';

// Wire native Android printing & Downloads saving when running inside the Android APK
initAndroidBridge();

// Recover once if a stale cached HTML references an outdated hashed JS chunk after an update
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    const reloadKey = 'ghs_chunk_reload_attempted';
    if (!sessionStorage.getItem(reloadKey)) {
      sessionStorage.setItem(reloadKey, '1');
      window.location.reload();
    }
  });
}

// Register PWA service worker in web browsers (skipped inside bundled Android APK assets)
// Automatically checks for newly published versions on startup/focus and reloads once when activated.
if (typeof window !== 'undefined' && 'serviceWorker' in navigator && !isRunningInsideAndroidApk()) {
  const initialController = navigator.serviceWorker.controller;
  let refreshing = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!initialController || refreshing) return;
    const lastSwReload = Number(sessionStorage.getItem('ghs_sw_reload_ts') || '0');
    if (Date.now() - lastSwReload < 10_000) return;
    refreshing = true;
    sessionStorage.setItem('ghs_sw_reload_ts', String(Date.now()));
    window.location.reload();
  });

  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      void registration.update().catch(() => {});

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          void registration.update().catch(() => {});
        }
      });

      setInterval(() => {
        void registration.update().catch(() => {});
      }, 60 * 1000);
    },
    onRegisterError() {
      // Ignore registration failures in restricted/private iframe contexts
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
