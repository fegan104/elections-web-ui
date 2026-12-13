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
// - Shows "Results are in" push notifications (sent by the API when an election closes) and opens
//   the results when one is tapped.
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

/** What the API sends when an election closes (see ResultsNotifier in elections-api). */
interface ResultsNotification {
  title: string;
  body: string;
  /** Same-origin path to open, e.g. /view-results?electionId=... */
  url: string;
  /** One notification per election: a newer one replaces it. */
  tag: string;
}

// Every push must show a notification: Safari revokes push permission from a site whose service
// worker receives a push without showing one (and Chrome shows a generic one).
self.addEventListener("push", (event) => {
  let message: Partial<ResultsNotification> = {};
  try {
    message = event.data?.json() ?? {};
  } catch {
    // Not JSON. Still show something: browsers penalise a push that shows no notification.
  }
  event.waitUntil(
    self.registration.showNotification(message.title ?? "Cascade", {
      body: message.body,
      tag: message.tag,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: message.url ?? "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Only ever open pages of this app.
  const target = new URL(event.notification.data?.url ?? "/", self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin + "/";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // Reuse an open window of the app (the installed app's, on a phone) instead of a new one.
      const existing = windows.find((client) => client.url === url) ?? windows[0];
      if (existing) {
        try {
          const focused = await existing.focus();
          // navigate() only works on a window this worker controls, and not every browser has it.
          if (focused.url !== url) await focused.navigate(url);
          return;
        } catch {
          // Fall through and open the results instead.
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});

serwist.addEventListeners();
