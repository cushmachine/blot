#!/usr/bin/env node
/**
 * Builds a clean, Chrome Web Store-ready release .zip of `chrome-extension/`
 * into `dist/blot-chrome-extension-v<version>.zip` with zero stray files.
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const extDir = path.join(rootDir, "chrome-extension");
const distDir = path.join(rootDir, "dist");

// 1. Ensure overlay.js and icons are freshly synced
execFileSync("node", [path.join(rootDir, "scripts", "sync-extension.mjs")], {
  stdio: "inherit"
});

// 2. Validate manifest and required files
const manifestPath = path.join(extDir, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const version = manifest.version;
if (!version) throw new Error("manifest.json is missing version.");

const requiredFiles = [
  "manifest.json",
  "background.js",
  "overlay.js",
  "share-bridge.js",
  "icons/icon16.png",
  "icons/icon48.png",
  "icons/icon128.png"
];

for (const rel of requiredFiles) {
  const full = path.join(extDir, rel);
  if (!fs.existsSync(full)) {
    throw new Error(`Missing required extension file: chrome-extension/${rel}`);
  }
}

// 3. Create clean zip in dist/
fs.mkdirSync(distDir, { recursive: true });
const outZip = path.join(distDir, `blot-chrome-extension-v${version}.zip`);
if (fs.existsSync(outZip)) fs.unlinkSync(outZip);

execFileSync("zip", ["-r", "-q", outZip, ...requiredFiles], { cwd: extDir });

const stat = fs.statSync(outZip);
console.log(
  `Packaged ${path.relative(rootDir, outZip)} (${(stat.size / 1024).toFixed(1)} KB, ${requiredFiles.length} files)`
);
