/**
 * HOT MIX as an installed app: the service worker (scripts/sw-template.js,
 * built into sw.js) keeps the app shell so it opens offline, and takes
 * over at once when a new release is out. The page says so quietly.
 *
 * The rest of what makes it feel like a device is already kept in this
 * browser: the document autosaves (hotmix.doc), the open instrument's name
 * (hotmix.currentInstrument), and MIDI reconnects silently once it has
 * been allowed (connectMIDIIfAllowed in app.js).
 */

/* global __HOTMIX_BUILD__ */
export const BUILD = typeof __HOTMIX_BUILD__ === 'string' ? __HOTMIX_BUILD__ : 'dev';

/**
 * What to say when a new service worker has taken over: nothing when it
 * serves this very build (the page came from the network already), a
 * quiet "updated" otherwise, with a reload to start the new one.
 * @returns {null | 'updated'}
 */
export function updateMessage(pageBuild, workerBuild) {
  if (!workerBuild || workerBuild === pageBuild) return null;
  return 'updated';
}

/**
 * Register the service worker (built sites only, on https or this
 * machine). `onUpdated()` is called when a newer release has taken over
 * a page that is running an older one.
 */
export function registerServiceWorker({ onUpdated = () => {}, env = import.meta.env } = {}) {
  if (!env?.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (location.protocol !== 'https:' && !local) return false;
  const sw = navigator.serviceWorker;
  const hadController = !!sw.controller;
  sw.addEventListener('controllerchange', () => {
    if (!hadController) return; // the first install: nothing has changed
    sw.controller?.postMessage('version');
  });
  sw.addEventListener('message', (event) => {
    if (updateMessage(BUILD, event.data?.version)) onUpdated(event.data.version);
  });
  // After the page has loaded, so the first visit's caching doesn't
  // compete with it
  const register = () => sw.register('./sw.js', { scope: './' })
    .then((reg) => {
      // An installed app can stay open for days: look for a release now and then
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
    })
    .catch((e) => console.warn('Service worker not registered:', e));
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
  return true;
}
