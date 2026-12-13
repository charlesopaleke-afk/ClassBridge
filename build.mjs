import { cp, mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Cloudflare Pages preview entrypoint: publish only the allowlisted app shell below.
const root = path.dirname(fileURLToPath(import.meta.url));
const output = path.join(root, "dist");

// Explicit allowlist: never publish the repository root or backend/source files.
const publicFiles = [
  "index.html",
  "app.css",
  "app.js",
  "auth-portal.mjs",
  "_worker.js",
  "report-card-engine.mjs",
  "nigeria-defaults.mjs",
  "manifest.webmanifest",
  "icon.svg",
  "sw.js"
];

for (const file of publicFiles) {
  const source = path.join(root, file);
  const info = await stat(source).catch(() => null);
  if (!info?.isFile()) throw new Error(`Required frontend asset is missing: ${file}`);
}

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const file of publicFiles) {
  await cp(path.join(root, file), path.join(output, file));
}

const actual = (await readdir(output)).sort();
const expected = [...publicFiles].sort();
if (JSON.stringify(actual) !== JSON.stringify(expected)) {
  throw new Error(`Unexpected public build contents: ${actual.join(", ")}`);
}

console.log(`ClassBridge preview built to dist/ with ${actual.length} allowlisted frontend assets.`);
console.log("Backend modules, migrations, tests, backups and repository documentation are excluded.");
