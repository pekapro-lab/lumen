#!/usr/bin/env node
/**
 * Nitro bundles `@electric-sql/pglite` into `.output/server/_libs/` but does
 * not copy the sidecar wasm/data files the driver loads at runtime. Without
 * them the PGLite fallback (no DATABASE_URL) fails to open.
 */
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const pkgDir = join(root, "node_modules/@electric-sql/pglite");
const destDir = join(root, ".output/server/_libs");
mkdirSync(destDir, { recursive: true });

let copied = 0;
for (const file of ["pglite.data", "pglite.wasm", "initdb.wasm"]) {
  const src = join(pkgDir, "dist", file);
  if (!existsSync(src)) continue;
  copyFileSync(src, join(destDir, file));
  copied += 1;
}
if (!copied) {
  console.warn("[copy-pglite-assets] no sidecar files found in", join(pkgDir, "dist"));
} else {
  console.log(`[copy-pglite-assets] copied ${copied} file(s) to ${destDir}`);
}
