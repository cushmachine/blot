/**
 * Blot Local Artifacts Server (zero-dependency Node 22+)
 *
 * Serves local HTML files from any directory and injects the floating
 * C-bubble overlay on the fly (never modifying the HTML files).
 * Notes auto-save live into sidecar `<name>.notes.json` and LLM-ready
 * `<name>.notes.md` files right next to each HTML artifact.
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  resolveSafePath,
  readSidecar,
  writeSidecar,
  formatNotesMarkdown
} from "./store.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".ico": "image/x-icon"
};

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  ".git",
  ".next",
  ".nuxt",
  "chrome-extension"
]);

function findHtmlArtifacts(rootDir, curDir = rootDir, out = []) {
  if (!fs.existsSync(curDir)) return out;
  const entries = fs.readdirSync(curDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(curDir, entry.name);
    if (entry.isDirectory()) {
      findHtmlArtifacts(rootDir, full, out);
    } else if (entry.isFile() && entry.name.endsWith(".html")) {
      const rel = path.relative(rootDir, full).split(path.sep).join("/");
      const loaded = readSidecar(full, rootDir);
      const notes = loaded?.record?.notes || [];
      const openCount = notes.filter((n) => n.status === "open").length;
      const addressedCount = notes.filter((n) => n.status === "addressed").length;
      const resolvedCount = notes.filter((n) => n.status === "resolved").length;
      const round = loaded?.record?.round || 1;
      const stat = fs.statSync(full);
      const topFolder = rel.includes("/") ? rel.split("/")[0] : ".";
      out.push({
        rel,
        name: entry.name,
        group: topFolder,
        round,
        openCount,
        addressedCount,
        resolvedCount,
        mtime: stat.mtime.toISOString().slice(0, 10)
      });
    }
  }
  return out;
}

function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderShelfPage(rootDir) {
  const artifacts = findHtmlArtifacts(rootDir).sort((a, b) =>
    a.rel.localeCompare(b.rel)
  );

  const grouped = new Map();
  for (const item of artifacts) {
    if (!grouped.has(item.group)) grouped.set(item.group, []);
    grouped.get(item.group).push(item);
  }

  const sections = [...grouped.entries()]
    .map(([group, items]) => {
      const rows = items
        .map((it) => {
          const pills = [];
          if (it.openCount > 0) {
            pills.push(`<span class="pill open">${it.openCount} open</span>`);
          }
          if (it.addressedCount > 0) {
            pills.push(`<span class="pill addressed">${it.addressedCount} addressed</span>`);
          }
          if (pills.length === 0) {
            pills.push(
              it.resolvedCount > 0 || it.round > 1
                ? `<span class="pill">Round ${it.round} · clean</span>`
                : `<span class="pill">0 notes</span>`
            );
          }

          return `
            <a class="artifact-row" href="/${encodeURI(it.rel)}">
              <div>
                <div class="artifact-path">${escHtml(it.rel)}</div>
              </div>
              <div class="artifact-meta">
                ${pills.join("")}
                <span class="date">${escHtml(it.mtime)}</span>
              </div>
            </a>`;
        })
        .join("");

      return `
        <section class="group">
          <h2>${escHtml(group === "." ? "Root" : group)}</h2>
          <div class="list">${rows}</div>
        </section>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Blot — Local HTML Shelf</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: #f6f7f9;
      color: #181e29;
      font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif;
    }
    main { max-width: 820px; margin: 0 auto; padding: 36px 24px 64px; }
    header { margin-bottom: 24px; }
    .brand { display: inline-flex; align-items: center; gap: 8px; margin-bottom: 6px; }
    .dot {
      display: inline-flex; align-items: center; justify-content: center;
      width: 24px; height: 24px; border-radius: 999px;
      background: #a3e635; color: #0f172a;
      font: 700 12px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    h1 { margin: 0; font-size: 1.3rem; font-weight: 660; letter-spacing: -0.02em; }
    .lead { margin: 4px 0 0; color: #5b667a; font-size: 0.9rem; }
    .keys {
      margin-top: 12px;
      display: flex;
      gap: 14px;
      flex-wrap: wrap;
      font-size: 0.8rem;
      color: #5b667a;
    }
    kbd {
      font: 600 0.74rem ui-monospace, SFMono-Regular, Menlo, monospace;
      padding: 2px 6px;
      border-radius: 4px;
      background: #fff;
      border: 1px solid #cfd5e0;
      color: #181e29;
    }
    .group { margin-bottom: 20px; }
    h2 {
      margin: 0 0 8px;
      font-size: 0.76rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #647084;
    }
    .list {
      background: #fff;
      border: 1px solid #dfe3ea;
      border-radius: 10px;
      overflow: hidden;
    }
    .artifact-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 12px 15px;
      text-decoration: none;
      color: inherit;
      border-bottom: 1px solid #e7eaf0;
    }
    .artifact-row:last-child { border-bottom: none; }
    .artifact-row:hover { background: #f8fafd; }
    .artifact-path { font: 500 0.88rem ui-monospace, SFMono-Regular, Menlo, monospace; }
    .artifact-meta { display: flex; align-items: center; gap: 8px; white-space: nowrap; }
    .pill {
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 0.74rem;
      font-weight: 600;
      background: #eef0f4;
      color: #586375;
    }
    .pill.open { background: #a3e635; color: #0f172a; }
    .pill.addressed { background: #e0f2fe; color: #0c4a6e; }
    .date { font: 0.75rem ui-monospace, SFMono-Regular, Menlo, monospace; color: #677285; }
  </style>
</head>
<body>
  <main>
    <header>
      <div class="brand"><span class="dot">C</span><h1>Blot</h1></div>
      <p class="lead">Serving <code>${escHtml(rootDir)}</code>. Open any HTML file below to drop notes that auto-save to sidecar <code>.notes.json</code> &amp; <code>.notes.md</code>.</p>
      <div class="keys">
        <span><kbd>C</kbd> Pin mode</span>
        <span><kbd>H</kbd> Hide / show bubbles</span>
        <span><kbd>Enter</kbd> Save note</span>
        <span>Drag any bubble to re-anchor</span>
      </div>
    </header>
    ${sections || "<p>No HTML files found in this directory.</p>"}
  </main>
</body>
</html>`;
}

function injectOverlay(html, relFile) {
  const tag = `\n<script src="/__blot/overlay.js" data-blot-file="${escHtml(relFile)}"></script>\n`;
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `${tag}</body>`);
  }
  return html + tag;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 5 * 1024 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export function createServer(rootDir = process.cwd()) {
  const root = path.resolve(rootDir);

  return http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url, "http://localhost");
      const pathname = decodeURIComponent(urlObj.pathname);

      // 1. Serve overlay script
      if (pathname === "/__blot/overlay.js") {
        const js = fs.readFileSync(path.join(__dirname, "overlay.js"), "utf8");
        res.writeHead(200, {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-store"
        });
        res.end(js);
        return;
      }

      // 2. Read / write sidecar notes
      if (pathname === "/__blot/notes") {
        const relFile = urlObj.searchParams.get("file");
        const absFile = resolveSafePath(relFile, root);
        if (!absFile || !fs.existsSync(absFile)) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Target file not found" }));
          return;
        }

        if (req.method === "GET") {
          const loaded = readSidecar(absFile, root);
          res.writeHead(200, {
            "Content-Type": "application/json",
            "Cache-Control": "no-store"
          });
          res.end(JSON.stringify(loaded.record));
          return;
        }

        if (req.method === "PUT") {
          const raw = await readBody(req);
          const payload = JSON.parse(raw);
          const saved = writeSidecar(absFile, payload, root);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              ok: true,
              round: saved.record.round,
              count: saved.record.notes.length,
              archivedRounds: saved.record.archive.length,
              jsonFile: path.relative(root, saved.paths.jsonPath).split(path.sep).join("/"),
              mdFile: path.relative(root, saved.paths.mdPath).split(path.sep).join("/")
            })
          );
          return;
        }

        res.writeHead(405);
        res.end();
        return;
      }

      // 3. Shelf index page
      if (pathname === "/" || pathname === "/index.html") {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store"
        });
        res.end(renderShelfPage(root));
        return;
      }

      // 4. Static files from rootDir (with live overlay injection on .html)
      const absTarget = resolveSafePath(pathname, root);
      if (!absTarget || !fs.existsSync(absTarget) || fs.statSync(absTarget).isDirectory()) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(`Not found: ${pathname}`);
        return;
      }

      const ext = path.extname(absTarget).toLowerCase();
      if (ext === ".html") {
        const html = fs.readFileSync(absTarget, "utf8");
        const relFile = path.relative(root, absTarget).split(path.sep).join("/");
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store"
        });
        res.end(injectOverlay(html, relFile));
        return;
      }

      const mime = MIME_TYPES[ext] || "application/octet-stream";
      res.writeHead(200, { "Content-Type": mime });
      fs.createReadStream(absTarget).pipe(res);
    } catch (err) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: err.message }));
    }
  });
}

export function runServeCli(args) {
  let port = 4310;
  let targetArg = null;

  for (let i = 0; i < args.length; i += 1) {
    if ((args[i] === "--port" || args[i] === "-p") && args[i + 1]) {
      port = Number(args[i + 1]) || 4310;
      i += 1;
    } else if (args[i] === "--help" || args[i] === "-h") {
      console.log(
        [
          "Usage:",
          "  blot [dir|file.html] [--port 4310]",
          '  blot reply <file.html> <C1|1> "<reply>" [--status addressed|open|resolved]',
          "  blot list <file.html>",
          "  blot mcp [--dir <path>]"
        ].join("\n")
      );
      process.exit(0);
    } else if (!targetArg) {
      targetArg = args[i];
    }
  }

  let rootDir = process.cwd();
  let focusRel = null;

  if (targetArg) {
    const abs = path.resolve(process.cwd(), targetArg);
    if (fs.existsSync(abs)) {
      if (fs.statSync(abs).isDirectory()) {
        rootDir = abs;
      } else {
        focusRel = path.relative(rootDir, abs).split(path.sep).join("/");
        if (focusRel.startsWith("..")) {
          rootDir = path.dirname(abs);
          focusRel = path.basename(abs);
        }
      }
    }
  }

  const server = createServer(rootDir);
  server.listen(port, "127.0.0.1", () => {
    console.log(`Blot running at http://localhost:${port}/ (root: ${rootDir})`);
    if (focusRel) {
      console.log(`Direct link: http://localhost:${port}/${encodeURI(focusRel)}`);
    }
    console.log("Shortcuts: C = Pin mode · H = Hide/show · Enter = Save note");
  });
}

export { formatNotesMarkdown };
