'use client';
import { useEffect, useState } from "react";
import { TextButton } from "@/components/Buttons";

/**
 * Registers the service worker (production builds only) and shows a Material-style snackbar when
 * a new version of the app has been deployed. The new version takes over only when the user taps
 * "Reload", so an open ballot is never swapped out from under them.
 */
export function ServiceWorkerRegistrar() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    const watch = (registration: ServiceWorkerRegistration) => {
      // A worker already waiting from an earlier visit.
      if (registration.waiting && navigator.serviceWorker.controller) setWaiting(registration.waiting);
      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;
        installing?.addEventListener("statechange", () => {
          // Only an update: on the very first install there is no controller yet.
          if (installing.state === "installed" && navigator.serviceWorker.controller) {
            setWaiting(installing);
          }
        });
      });
    };

    let registration: ServiceWorkerRegistration | undefined;
    const checkForUpdate = () => {
      if (document.visibilityState === "visible") registration?.update().catch(() => {});
    };

    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((reg) => {
        registration = reg;
        watch(reg);
        // Installed apps can stay open for days; look for a new deploy when they come back.
        document.addEventListener("visibilitychange", checkForUpdate);
      })
      .catch((error) => console.error("Service worker registration failed", error));

    return () => {
      document.removeEventListener("visibilitychange", checkForUpdate);
    };
  }, []);

  if (!waiting) return null;

  const reload = () => {
    // Reload once the new worker has taken control, so the page loads the new version. (The
    // first install also changes the controller, which is why this only listens after a tap.)
    navigator.serviceWorker.addEventListener("controllerchange", () => window.location.reload(), { once: true });
    waiting.postMessage({ type: "SKIP_WAITING" });
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md
        flex items-center gap-2 rounded-md bg-inverse-surface text-inverse-on-surface shadow-lg ps-4 pe-2 py-2"
    >
      <span className="flex-1 text-sm">A new version is available.</span>
      <TextButton
        className="!text-inverse-primary hover:!bg-inverse-on-surface/10"
        onClick={reload}
      >
        Reload
      </TextButton>
      <TextButton
        className="!text-inverse-on-surface/80 hover:!bg-inverse-on-surface/10"
        onClick={() => setWaiting(null)}
      >
        Dismiss
      </TextButton>
    </div>
  );
}
