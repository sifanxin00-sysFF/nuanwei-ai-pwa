import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distDir = path.join(root, "dist");
const swPath = path.join(distDir, "service-worker.js");
const skipFiles = new Set(["_worker.js", "_redirects", "404.html"]);

async function listFiles(dir, prefix = "") {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const rel = path.posix.join(prefix, entry.name);
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await listFiles(abs, rel));
    } else if (!skipFiles.has(rel)) {
      files.push(`/${rel.replaceAll("\\", "/")}`);
    }
  }
  return files;
}

const files = await listFiles(distDir);
const indexHtml = await readFile(path.join(distDir, "index.html"), "utf8");
const assetMatches = [...indexHtml.matchAll(/(?:href|src)="([^"]+)"/g)].map((match) => match[1]);
const precache = Array.from(new Set(["/", "/index.html", ...files, ...assetMatches]))
  .filter((item) => item.startsWith("/") && !item.startsWith("//"))
  .sort();

const cacheVersion = `nuanwei-pwa-${Date.now()}-${precache.length}`;
const template = await readFile(swPath, "utf8");
const output = template
  .replace("__CACHE_VERSION__", cacheVersion)
  .replace(/\/\* __PRECACHE_MANIFEST__ \*\/ \[[\s\S]*?\];/, `/* __PRECACHE_MANIFEST__ */ ${JSON.stringify(precache, null, 2)};`);

await writeFile(swPath, output, "utf8");
console.log(`Generated service worker with ${precache.length} cached routes.`);
