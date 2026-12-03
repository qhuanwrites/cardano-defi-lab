// patch-pebble-win.mjs
//
// @harmoniclabs/pebble 0.5.x resolves module paths with POSIX-only helpers:
//   - `getEnvRelativePath` rebuilds an absolute path with a leading "/", so on
//     Windows it produces "C:\\root//C:\\root/src/x.pebble";
//   - `joinPath` always prefixes "/", so an import of "./giftcard" resolves to
//     "/C:/root/src/giftcard.pebble".
// Both make `pebble compile` fail on Windows. This script rewrites the two
// helpers in node_modules so paths stay valid. It is idempotent and a no-op on
// non-Windows platforms, so it is safe to run after every npm install.
//
// Usage: node scripts/patch-pebble-win.mjs

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "win32") {
  console.log("patch-pebble-win: not Windows, nothing to do");
  process.exit(0);
}

const here = dirname(fileURLToPath(import.meta.url));
const target = join(
  here,
  "..",
  "node_modules",
  "@harmoniclabs",
  "pebble",
  "dist",
  "compiler",
  "path",
  "getAbsolutePath.js",
);

if (!existsSync(target)) {
  console.log("patch-pebble-win: pebble not installed yet, skipping");
  process.exit(0);
}

let src = readFileSync(target, "utf8");
let changed = 0;

// 1. getEnvRelativePath: join with forward slashes instead of rebuilding with "/".
const oldEnv = /export function getEnvRelativePath\(filePath, projectRoot\) \{[\s\S]*?\n\}/;
const newEnv = `export function getEnvRelativePath(filePath, projectRoot) {
    if (!(typeof filePath === 'string' && typeof projectRoot === 'string'))
        return undefined;
    const root = projectRoot.trim().replace(/\\\\/g, '/').replace(/\\/+$/, '');
    const file = filePath.trim().replace(/\\\\/g, '/');
    if (isAbsolutePath(file))
        return file;
    const rel = file.replace(/^\\.\\//, '').replace(/^\\/+/, '');
    return root + '/' + rel;
}`;
if (oldEnv.test(src) && !src.includes("WINDOWS PATCH")) {
  src = src.replace(oldEnv, newEnv);
  changed++;
}

// 2. joinPath: keep the drive letter instead of prefixing "/".
const oldJoin = "return segments.length > 0 ? PATH_DELIMITER + segments.join(PATH_DELIMITER) : PATH_DELIMITER;";
const newJoin =
  "if (segments.length === 0) return PATH_DELIMITER; " +
  "if (/^[A-Za-z]:$/.test(segments[0])) return segments.join(PATH_DELIMITER); " +
  "return PATH_DELIMITER + segments.join(PATH_DELIMITER);";
if (src.includes(oldJoin)) {
  src = src.replace(oldJoin, newJoin);
  changed++;
}

if (changed > 0) {
  writeFileSync(target, src, "utf8");
  console.log(`patch-pebble-win: applied ${changed} fix(es)`);
} else {
  console.log("patch-pebble-win: already patched");
}
