#!/usr/bin/env node
/**
 * Syncs the standalone Chrome Extension bundle (`chrome-extension/`):
 *   1. Copies canonical `src/overlay.js` -> `chrome-extension/overlay.js`
 *   2. Generates crisp anti-aliased Acid Lime PNG icons (16, 48, 128 px) with zero deps
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const srcOverlay = path.join(rootDir, "src", "overlay.js");
const extDir = path.join(rootDir, "chrome-extension");
const iconsDir = path.join(extDir, "icons");

// --- Minimal Zero-Dep PNG Encoder ---
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}

function renderIconPng(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const ss = 4;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let aAcc = 0;

      for (let sy = 0; sy < ss; sy += 1) {
        for (let sx = 0; sx < ss; sx += 1) {
          const u = ((x + (sx + 0.5) / ss) / size) * 2 - 1;
          const v = ((y + (sy + 0.5) / ss) / size) * 2 - 1;
          const dist = Math.hypot(u, v);

          if (dist <= 0.92) {
            // Acid Lime (#A3E635) badge with dark slate (#0F172A) "C" mark
            let cr = 163;
            let cg = 230;
            let cb = 53;

            const inRing = dist >= 0.30 && dist <= 0.57;
            const angle = Math.atan2(v, u);
            const inOpening = Math.abs(angle) < 0.62 && u > 0;
            const capR = 0.135;
            const midR = 0.435;
            const capTop = Math.hypot(u - midR * Math.cos(0.62), v - midR * Math.sin(0.62)) <= capR;
            const capBot = Math.hypot(u - midR * Math.cos(-0.62), v - midR * Math.sin(-0.62)) <= capR;

            if ((inRing && !inOpening) || capTop || capBot) {
              cr = 15;
              cg = 23;
              cb = 42;
            }
            rAcc += cr;
            gAcc += cg;
            bAcc += cb;
            aAcc += 255;
          }
        }
      }

      const samples = ss * ss;
      const idx = (y * size + x) * 4;
      const alpha = aAcc / samples;
      if (alpha > 0) {
        rgba[idx] = Math.round(rAcc / (aAcc / 255));
        rgba[idx + 1] = Math.round(gAcc / (aAcc / 255));
        rgba[idx + 2] = Math.round(bAcc / (aAcc / 255));
        rgba[idx + 3] = Math.round(alpha);
      }
    }
  }
  return encodePng(size, size, rgba);
}

fs.mkdirSync(iconsDir, { recursive: true });
fs.copyFileSync(srcOverlay, path.join(extDir, "overlay.js"));

for (const size of [16, 48, 128]) {
  fs.writeFileSync(path.join(iconsDir, `icon${size}.png`), renderIconPng(size));
}

console.log("Synced Blot Chrome Extension bundle -> chrome-extension/");
