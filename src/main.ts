import './styles/global.css';
import { Router } from './core/router/router.ts';
// The scene and tools, and window.surface, exist before any page loads.
import './core/app.ts';

const router = Router.getInstance();
router.notFound = 'not-found-page';
router.registerRoute({ path: '/', component: 'surface-page' });
router.start();

// Offline support (production builds only, so it never caches dev modules).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const firstVisit = !navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js');
  navigator.serviceWorker.ready.then(({ active }) => {
    // This load happened before the worker could cache it; hand it the URLs.
    if (firstVisit) {
      const loaded = performance.getEntriesByType('resource');
      active?.postMessage(loaded.map((entry) => entry.name));
    }
  });
}
