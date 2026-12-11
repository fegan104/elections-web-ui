// Builds the service worker for the static export. Runs after `next build` (see the "build"
// script): bundles sw/sw.ts with esbuild and injects the list of files in out/ to precache.
/** @type {import("@serwist/cli").BuildOptions} */
export default {
  swSrc: "sw/sw.ts",
  swDest: "out/sw.js",
  globDirectory: "out",
  globPatterns: [
    // Pages and their RSC payloads (used for client-side navigation).
    "**/*.{html,txt}",
    // Hashed build output and static assets.
    "_next/static/**/*.{js,css,woff,woff2}",
    "icons/*.{png,svg}",
    "manifest.webmanifest",
    "favicon.ico",
  ],
  globIgnores: ["sw.js", "sw.js.map", "404.html", "404/**", "_not-found*", "robots.txt"],
  // Files under _next/static/ already have a content hash in their name.
  dontCacheBustURLsMatching: /^_next\/static\//,
  manifestTransforms: [
    // "foo.html" is served at "/foo" by Firebase's cleanUrls. Precache it under that URL so the
    // service worker answers navigations without a redirect. "index.html" becomes "/".
    async (entries) => ({
      manifest: entries.map((entry) => {
        if (entry.url === "index.html") return { ...entry, url: "/" };
        if (entry.url.endsWith(".html")) return { ...entry, url: "/" + entry.url.slice(0, -".html".length) };
        return { ...entry, url: "/" + entry.url };
      }),
      warnings: [],
    }),
  ],
  esbuildOptions: { target: ["es2020"] },
  maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
};
