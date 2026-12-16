/**
 * Stateless 1-Link Share codec for Blot (zero backend, zero dependencies).
 *
 * Encodes `{ url, round, notes }` into a gzip-compressed base64url `#hash` fragment
 * compatible with browser `CompressionStream("gzip")` / `DecompressionStream("gzip")`.
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { readSidecar } from "./store.mjs";

export const SHARE_BASE_URL = "https://cushmachine.github.io/blot/s";
export const MAX_FRAGMENT_CHARS = 65536;
export const MAX_DECOMPRESSED_BYTES = 262144;

export function toBase64Url(bytes) {
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function fromBase64Url(str) {
  const cleaned = String(str || "").trim();
  if (!cleaned || !/^[A-Za-z0-9_-]+$/.test(cleaned)) {
    throw new Error("Invalid base64url share payload.");
  }
  const padded = cleaned.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (cleaned.length % 4)) % 4);
  return Buffer.from(padded, "base64");
}

export function isAllowedShareUrl(urlStr) {
  if (typeof urlStr !== "string" || !urlStr.trim()) return false;
  try {
    const u = new URL(urlStr.trim());
    return u.protocol === "https:" || u.protocol === "http:" || u.protocol === "file:";
  } catch {
    return false;
  }
}

export function isPubliclyReachableUrl(urlStr) {
  if (!isAllowedShareUrl(urlStr)) return false;
  try {
    const u = new URL(urlStr.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    const host = u.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host === "[::1]" ||
      host.endsWith(".local") ||
      host.endsWith(".localhost") ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      !host.includes(".")
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function getPageKeyFromUrl(urlStr) {
  const u = new URL(urlStr);
  const hashRoute = /^#!?\/.*/.test(u.hash || "") ? u.hash : "";
  if (u.protocol === "file:") return u.pathname + hashRoute;
  return `${u.origin}${u.pathname}${hashRoute}`;
}

export function compactSharePayload({ url, round = 1, notes = [] }) {
  if (!isAllowedShareUrl(url)) {
    throw new Error("Share URL must be http://, https://, or file://.");
  }
  const active = (Array.isArray(notes) ? notes : [])
    .filter((n) => n && n.status !== "resolved")
    .map((n, idx) => {
      const item = {
        num: Number(n.num) || idx + 1,
        s: n.status === "addressed" ? "a" : "o",
        t: String(n.text || "").slice(0, 2000)
      };
      if (n.author === "agent") item.au = "a";
      if (n.reply && String(n.reply).trim()) {
        item.re = String(n.reply).trim().slice(0, 2000);
      }
      if (n.anchor && typeof n.anchor === "object") {
        const a = {};
        if (n.anchor.selector) a.sel = String(n.anchor.selector).slice(0, 300);
        if (n.anchor.tag) a.tag = String(n.anchor.tag).slice(0, 40);
        if (n.anchor.heading) a.h = String(n.anchor.heading).slice(0, 100);
        if (n.anchor.text) a.txt = String(n.anchor.text).slice(0, 160);
        if (n.anchor.html) a.html = String(n.anchor.html).slice(0, 160);
        if (Object.keys(a).length > 0) item.a = a;
      }
      if (n.tab?.label) {
        item.tab = { l: String(n.tab.label).slice(0, 120) };
        if (n.tab.selector) item.tab.s = String(n.tab.selector).slice(0, 200);
        if (Array.isArray(n.tab.selectors) && n.tab.selectors.length > 1) {
          item.tab.ss = n.tab.selectors.slice(0, 3).map((s) => String(s).slice(0, 200));
        }
      }
      if (n.ephemeral) item.ep = 1;
      if (n.region && typeof n.region === "object") {
        const rg = {};
        if (
          typeof n.region.x === "number" &&
          typeof n.region.y === "number" &&
          typeof n.region.w === "number" &&
          typeof n.region.h === "number"
        ) {
          rg.b = [
            Math.round(n.region.x),
            Math.round(n.region.y),
            Math.round(n.region.w),
            Math.round(n.region.h)
          ];
        }
        if (Array.isArray(n.region.elements) && n.region.elements.length > 0) {
          rg.el = n.region.elements.slice(0, 6).map((el) => [
            String(el.selector || "").slice(0, 200),
            String(el.tag || "").slice(0, 32),
            String(el.text || "").slice(0, 80)
          ]);
        }
        if (Object.keys(rg).length > 0) item.rg = rg;
      }
      if (typeof n.relPos?.rx === "number" && typeof n.relPos?.ry === "number") {
        item.rp = [Number(n.relPos.rx.toFixed(4)), Number(n.relPos.ry.toFixed(4))];
      }
      if (typeof n.pagePos?.x === "number" && typeof n.pagePos?.y === "number") {
        item.pp = [Math.round(n.pagePos.x), Math.round(n.pagePos.y)];
      }
      return item;
    });

  return {
    v: 1,
    u: String(url).trim(),
    r: Number(round) || 1,
    n: active
  };
}

export function expandSharePayload(raw) {
  if (!raw || typeof raw !== "object" || raw.v !== 1) {
    throw new Error("Unsupported Blot share payload version.");
  }
  const url = String(raw.u || "").trim();
  if (!isAllowedShareUrl(url)) {
    throw new Error("Invalid or unsafe target URL in share link.");
  }
  const now = new Date().toISOString();
  const rawNotes = Array.isArray(raw.n) ? raw.n : [];
  const notes = rawNotes.map((item, idx) => {
    const status = item.s === "a" || item.s === "addressed" ? "addressed" : "open";
    const author = item.au === "a" || item.au === "agent" ? "agent" : "human";
    const num = Number(item.num) || idx + 1;
    const anchor = {
      selector: String(item.a?.sel || ""),
      tag: String(item.a?.tag || ""),
      heading: String(item.a?.h || ""),
      text: String(item.a?.txt || ""),
      html: String(item.a?.html || "")
    };
    const relPos = Array.isArray(item.rp)
      ? { rx: Number(item.rp[0]) || 0.5, ry: Number(item.rp[1]) || 0.5 }
      : { rx: 0.5, ry: 0.5 };
    const pagePos = Array.isArray(item.pp)
      ? { x: Number(item.pp[0]) || 60, y: Number(item.pp[1]) || 60 }
      : { x: 60, y: 60 };
    const tab = item.tab?.l
      ? {
          label: String(item.tab.l),
          selector: String(item.tab.s || ""),
          ...(Array.isArray(item.tab.ss) && item.tab.ss.length > 1
            ? { selectors: item.tab.ss.map((s) => String(s)) }
            : {})
        }
      : null;
    const expanded = {
      id: `shared-${num}-${idx}`,
      num,
      author,
      status,
      text: String(item.t || ""),
      reply: typeof item.re === "string" ? item.re : "",
      repliedAt: item.re ? now : null,
      resolvedAt: null,
      createdAt: now,
      updatedAt: now,
      anchor,
      tab,
      relPos,
      pagePos
    };
    if (item.ep) expanded.ephemeral = true;
    if (item.rg && typeof item.rg === "object") {
      const region = {};
      if (Array.isArray(item.rg.b) && item.rg.b.length === 4) {
        region.x = Number(item.rg.b[0]) || 0;
        region.y = Number(item.rg.b[1]) || 0;
        region.w = Number(item.rg.b[2]) || 0;
        region.h = Number(item.rg.b[3]) || 0;
      }
      if (Array.isArray(item.rg.el)) {
        region.elements = item.rg.el
          .filter((e) => Array.isArray(e))
          .map((e) => ({
            selector: String(e[0] || ""),
            tag: String(e[1] || ""),
            text: String(e[2] || "")
          }));
      }
      if (Object.keys(region).length > 0) expanded.region = region;
    }
    return expanded;
  });

  const parsedUrl = new URL(url);
  return {
    version: 1,
    url,
    pageKey: getPageKeyFromUrl(url),
    hostLabel: parsedUrl.protocol === "file:" ? "Local file" : parsedUrl.host,
    isPublicUrl: isPubliclyReachableUrl(url),
    round: Number(raw.r) || 1,
    notes
  };
}

export function encodeShareFragment(payload) {
  const compact = compactSharePayload(payload);
  const jsonBytes = Buffer.from(JSON.stringify(compact), "utf8");
  const gz = zlib.gzipSync(jsonBytes, { level: 9 });
  const fragment = toBase64Url(gz);
  if (fragment.length > MAX_FRAGMENT_CHARS) {
    throw new Error("Share payload exceeds maximum URL fragment size.");
  }
  return fragment;
}

export function decodeShareFragment(fragment) {
  const cleaned = String(fragment || "").replace(/^#/, "").trim();
  if (!cleaned) throw new Error("Empty share payload.");
  if (cleaned.length > MAX_FRAGMENT_CHARS) {
    throw new Error("Share payload is too large.");
  }
  const gz = fromBase64Url(cleaned);
  const raw = zlib.gunzipSync(gz, { maxOutputLength: MAX_DECOMPRESSED_BYTES });
  const parsed = JSON.parse(raw.toString("utf8"));
  return expandSharePayload(parsed);
}

export function buildShareUrl(payload, baseUrl = SHARE_BASE_URL) {
  const fragment = encodeShareFragment(payload);
  return `${baseUrl.replace(/#.*$/, "")}#${fragment}`;
}

export function runShareCli(args = [], rootDir = process.cwd()) {
  if (args.length === 0 || args.includes("-h") || args.includes("--help")) {
    console.log(
      [
        "Usage:",
        "  blot share <file.html|file.notes.json> [--url https://example.com]",
        '  blot share --url <url> --json \'[{"selector":"#cta","text":"Bump contrast"}]\''
      ].join("\n")
    );
    process.exit(args.length === 0 ? 1 : 0);
  }

  let urlArg = "";
  let jsonArg = null;
  let baseUrl = SHARE_BASE_URL;
  let fileArg = null;

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--url" && args[i + 1]) {
      urlArg = args[++i];
    } else if (args[i] === "--json" && args[i + 1]) {
      jsonArg = args[++i];
    } else if (args[i] === "--base" && args[i + 1]) {
      baseUrl = args[++i];
    } else if (!args[i].startsWith("-") && !fileArg) {
      fileArg = args[i];
    }
  }

  if (jsonArg !== null) {
    if (!urlArg) {
      console.error("Error: --url is required when using --json.");
      process.exit(1);
    }
    const raw = jsonArg === "-" ? fs.readFileSync(0, "utf8") : jsonArg;
    const parsed = JSON.parse(raw);
    const items = Array.isArray(parsed) ? parsed : parsed?.notes || [];
    const notes = items.map((it, idx) => ({
      num: Number(it.num) || idx + 1,
      author: it.author === "human" ? "human" : "agent",
      status: it.status === "addressed" ? "addressed" : "open",
      text: String(it.text || ""),
      reply: typeof it.reply === "string" ? it.reply : "",
      anchor: it.anchor || {
        selector: String(it.selector || ""),
        tag: String(it.tag || ""),
        heading: String(it.heading || ""),
        text: String(it.elementText || "")
      },
      tab: it.tab || (it.tabLabel ? { label: String(it.tabLabel), selector: "" } : null),
      relPos: it.relPos || { rx: 0.88, ry: 0.5 },
      pagePos: it.pagePos || { x: 80, y: 80 + (idx + 1) * 40 }
    }));
    console.log(buildShareUrl({ url: urlArg, round: Number(parsed?.round) || 1, notes }, baseUrl));
    return;
  }

  if (!fileArg) {
    console.error("Error: Provide a sidecar/HTML file or --url + --json.");
    process.exit(1);
  }
  const abs = path.resolve(rootDir, fileArg);
  const baseRoot = abs.startsWith(path.resolve(rootDir) + path.sep)
    ? path.resolve(rootDir)
    : path.dirname(abs);
  const loaded = readSidecar(abs, baseRoot);
  if (!loaded || !fs.existsSync(loaded.paths.jsonPath)) {
    console.error(`Error: Sidecar not found for ${fileArg}`);
    process.exit(1);
  }
  const targetUrl = urlArg || loaded.record.file;
  console.log(
    buildShareUrl(
      { url: targetUrl, round: loaded.record.round, notes: loaded.record.notes },
      baseUrl
    )
  );
}
