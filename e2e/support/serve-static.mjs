// Minimal static file server for the Next.js export in `out/`, with clean URLs
// (`/vote` -> `vote.html`) to match Firebase Hosting. Used only by the e2e tests.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";

const root = resolve(process.argv[2] ?? "out");
const port = Number(process.argv[3] ?? 3100);
const types = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".png": "image/png", ".ico": "image/x-icon", ".svg": "image/svg+xml", ".txt": "text/plain",
  ".woff2": "font/woff2", ".woff": "font/woff",
};

async function resolveFile(pathname) {
  const safe = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
  const base = join(root, safe);
  const candidates = safe.endsWith("/") ? [join(base, "index.html"), base.replace(/\/$/, "") + ".html"] : [base, base + ".html", join(base, "index.html")];
  for (const file of candidates) {
    if (!file.startsWith(root)) continue;
    try { if ((await stat(file)).isFile()) return file; } catch { /* try next */ }
  }
  return null;
}

createServer(async (req, res) => {
  const { pathname } = new URL(req.url ?? "/", "http://localhost");
  const file = await resolveFile(pathname);
  if (!file) {
    res.writeHead(404, { "content-type": "text/html" });
    res.end(await readFile(join(root, "404.html")).catch(() => "Not found"));
    return;
  }
  res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
  res.end(await readFile(file));
}).listen(port, () => console.log(`Serving ${root} on http://localhost:${port}`));
