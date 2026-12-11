/// <reference lib="webworker" />
// Service worker for the static export. Built by `serwist build` (see serwist.config.mjs) into
// out/sw.js after `next build`, with the list of files to precache injected into
// `self.__SW_MANIFEST`.
//
// What it does:
// - Precaches the app shell (every exported page, its RSC payload, JS, CSS, fonts and icons) so the
//   app opens instantly and works offline.
// - Never caches the elections API. Election status and results always come from the network, so a
//   cached copy can never show stale results.
// - Leaves cross-origin requests (Firebase Auth, Google APIs, profile photos) alone.
// - Waits for the user to accept an update (see ServiceWorkerRegistrar) instead of taking over an
//   open tab mid-session.
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { NetworkOnly, Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  precacheOptions: {
    cleanupOutdatedCaches: true,
    // Pages are static; their data comes from query params (e.g. /vote?electionId=...), so
    // ignore every query param when matching a request against the precache.
    ignoreURLParametersMatching: [/.*/],
  },
  skipWaiting: false,
  clientsClaim: true,
  navigationPreload: false,
  runtimeCaching: [
    {
      // The elections API is same-origin on Firebase Hosting (rewritten to Cloud Run).
      // Always go to the network and never store a response.
      matcher: ({ sameOrigin, url }) => sameOrigin && url.pathname.startsWith("/api/"),
      handler: new NetworkOnly(),
    },
  ],
});

// The page asks the waiting worker to take over once the user taps "Reload".
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

serwist.addEventListeners();
