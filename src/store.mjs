/**
 * Sidecar storage & LLM-ready Markdown formatter for Blot.
 * Shared by serve.mjs, reply.mjs, and future MCP server.
 */

import fs from "node:fs";
import path from "node:path";

export function resolveSafePath(inputPath, rootDir = process.cwd()) {
  if (!inputPath) return null;
  const root = path.resolve(rootDir);
  const raw = String(inputPath);
  const isInsideRootAbs =
    path.isAbsolute(raw) &&
    (path.resolve(raw) === root || path.resolve(raw).startsWith(root + path.sep));
  const abs = isInsideRootAbs
    ? path.resolve(raw)
    : path.resolve(root, raw.replace(/^\/+/, ""));
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    return null;
  }
  return abs;
}

/**
 * Accepts an HTML artifact path OR either sidecar path (.notes.json / .notes.md)
 * and resolves the canonical HTML file + both sidecar paths.
 */
export function resolveArtifactPaths(inputPath, rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  const abs = resolveSafePath(inputPath, root);
  if (!abs) return null;

  let htmlAbs = abs;
  if (abs.endsWith(".notes.json")) {
    htmlAbs = abs.slice(0, -".notes.json".length) + ".html";
  } else if (abs.endsWith(".notes.md")) {
    htmlAbs = abs.slice(0, -".notes.md".length) + ".html";
  }

  const dir = path.dirname(htmlAbs);
  const ext = path.extname(htmlAbs);
  const base = ext ? path.basename(htmlAbs, ext) : path.basename(htmlAbs);

  return {
    root,
    htmlAbs,
    relFile: path.relative(root, htmlAbs).split(path.sep).join("/"),
    jsonPath: path.join(dir, `${base}.notes.json`),
    mdPath: path.join(dir, `${base}.notes.md`)
  };
}

const DISCOVERY_SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".cache",
  "coverage"
]);

export function findNote(notes, ref) {
  const cleaned = String(ref ?? "").trim();
  if (!cleaned) return null;
  const numMatch = /^[ca]?(\d+)$/i.exec(cleaned);
  if (numMatch) {
    const targetNum = Number(numMatch[1]);
    return notes.find((n) => Number(n.num) === targetNum) || null;
  }
  return notes.find((n) => n.id === cleaned) || null;
}

export function resolveArtifactPathsInRoots(inputPath, rootDirs = [process.cwd()]) {
  const roots = [...new Set(rootDirs.map((r) => path.resolve(r)))];
  let fallback = null;
  for (const root of roots) {
    const paths = resolveArtifactPaths(inputPath, root);
    if (!paths) continue;
    if (fs.existsSync(paths.jsonPath) || fs.existsSync(paths.htmlAbs)) {
      return paths;
    }
    if (!fallback) fallback = paths;
  }
  return fallback;
}

export function discoverSidecars(rootDirs = [process.cwd()]) {
  const roots = [...new Set(rootDirs.map((r) => path.resolve(r)))];
  const seen = new Set();
  const found = [];

  function walk(root, curDir) {
    let entries;
    try {
      entries = fs.readdirSync(curDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || DISCOVERY_SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(curDir, entry.name);
      if (entry.isDirectory()) {
        walk(root, full);
      } else if (entry.isFile() && entry.name.endsWith(".notes.json")) {
        const real = path.resolve(full);
        if (seen.has(real)) continue;
        seen.add(real);
        try {
          const loaded = readSidecar(real, root);
          if (!loaded) continue;
          const { paths, record } = loaded;
          const open = record.notes.filter((n) => n.status === "open").length;
          const addressed = record.notes.filter((n) => n.status === "addressed").length;
          const resolved = record.notes.filter((n) => n.status === "resolved").length;
          found.push({
            root,
            jsonPath: paths.jsonPath,
            mdPath: paths.mdPath,
            relJsonPath: path.relative(root, paths.jsonPath).split(path.sep).join("/"),
            relMdPath: path.relative(root, paths.mdPath).split(path.sep).join("/"),
            relFile: paths.relFile,
            file: record.file,
            round: record.round,
            open,
            addressed,
            resolved,
            archivedRounds: record.archive.length,
            updatedAt: record.updatedAt
          });
        } catch {
          // Skip malformed sidecars
        }
      }
    }
  }

  for (const root of roots) {
    if (fs.existsSync(root)) walk(root, root);
  }

  return found.sort((a, b) => a.relJsonPath.localeCompare(b.relJsonPath));
}

export function normalizeNote(n) {
  const status = ["open", "addressed", "resolved"].includes(n?.status)
    ? n.status
    : "open";
  const author = n?.author === "agent" ? "agent" : "human";
  let messages = [];
  if (Array.isArray(n?.messages) && n.messages.length > 0) {
    messages = n.messages
      .filter((m) => m && typeof m.text === "string" && m.text.trim())
      .map((m) => ({
        author: m.author === "agent" ? "agent" : "human",
        text: m.text.trim(),
        at: m.at || n?.updatedAt || n?.createdAt || null
      }));
  } else {
    if (typeof n?.text === "string" && n.text.trim()) {
      messages.push({
        author,
        text: n.text.trim(),
        at: n?.createdAt || n?.updatedAt || null
      });
    }
    if (typeof n?.reply === "string" && n.reply.trim()) {
      messages.push({
        author: "agent",
        text: n.reply.trim(),
        at: n?.repliedAt || n?.updatedAt || null
      });
    }
  }
  const latestAgentMsg = [...messages].reverse().find((m) => m.author === "agent");
  const text =
    typeof n?.text === "string" && n.text.trim()
      ? n.text
      : messages[0]?.text || "";
  const reply = latestAgentMsg
    ? latestAgentMsg.text
    : typeof n?.reply === "string"
      ? n.reply
      : "";

  return {
    ...n,
    author,
    status,
    text,
    reply,
    messages,
    repliedAt: n?.repliedAt || latestAgentMsg?.at || null,
    resolvedAt: n?.resolvedAt || null
  };
}

export function normalizeRecord(raw, relFile) {
  const notes = Array.isArray(raw?.notes) ? raw.notes.map(normalizeNote) : [];
  const archive = Array.isArray(raw?.archive)
    ? raw.archive.map((entry) => ({
        round: Number(entry?.round) || 1,
        archivedAt: entry?.archivedAt || null,
        notes: Array.isArray(entry?.notes) ? entry.notes.map(normalizeNote) : []
      }))
    : [];
  const round = Number(raw?.round) || archive.length + 1;
  const rawFile = typeof raw?.file === "string" ? raw.file.trim() : "";
  const isUrlFile = /^(https?:|file:)/i.test(rawFile);
  return {
    schemaVersion: "1.1",
    file: isUrlFile ? rawFile : relFile || rawFile || "",
    round,
    updatedAt: raw?.updatedAt || new Date().toISOString(),
    notes,
    archive
  };
}

export function readSidecar(inputPath, rootDir = process.cwd()) {
  const paths = resolveArtifactPaths(inputPath, rootDir);
  if (!paths) return null;

  if (!fs.existsSync(paths.jsonPath)) {
    return {
      paths,
      record: normalizeRecord({ round: 1, notes: [], archive: [] }, paths.relFile)
    };
  }

  const parsed = JSON.parse(fs.readFileSync(paths.jsonPath, "utf8"));
  return {
    paths,
    record: normalizeRecord(parsed, paths.relFile)
  };
}

function formatNoteBlock(n, lines) {
  const tabPart = n.tab?.label ? ` · View/Tab: ${n.tab.label}` : "";
  const prefix = n.author === "agent" ? "A" : "C";
  const authorTag = n.author === "agent" ? " [agent]" : "";
  const statusTag = n.status === "addressed" ? " [addressed]" : "";
  lines.push(`### ${prefix}${n.num}${authorTag}${statusTag}${tabPart}`);
  lines.push("");
  for (const bl of String(n.text || "").trim().split(/\r?\n/)) {
    lines.push(`> ${bl}`);
  }
  lines.push("");
  if (Array.isArray(n.messages) && n.messages.length > 2) {
    for (let i = 1; i < n.messages.length; i += 1) {
      const m = n.messages[i];
      const who = m.author === "agent" ? "Agent" : "User";
      lines.push(`- **${who}**: ${String(m.text || "").replace(/\s+/g, " ").trim()}`);
    }
  } else if (n.reply && n.reply.trim()) {
    lines.push(`- **Agent reply**: ${n.reply.replace(/\s+/g, " ").trim()}`);
  }
  if (n.ephemeral) {
    lines.push(`- **Context**: ephemeral popover / overlay`);
  }
  if (n.anchor?.heading) {
    lines.push(`- **Section**: ${n.anchor.heading}`);
  }
  if (n.anchor?.selector) {
    const rx = typeof n.relPos?.rx === "number" ? `${Math.round(n.relPos.rx * 100)}%` : "50%";
    const ry = typeof n.relPos?.ry === "number" ? `${Math.round(n.relPos.ry * 100)}%` : "50%";
    lines.push(`- **Element**: \`${n.anchor.selector}\` (offset ${rx}, ${ry})`);
  }
  if (n.anchor?.text) {
    lines.push(`- **Element text**: "${n.anchor.text.replace(/\s+/g, " ").trim()}"`);
  }
  if (n.anchor?.html) {
    lines.push(`- **HTML snippet**: \`${n.anchor.html.replace(/\s+/g, " ").replace(/`/g, "'").trim()}\``);
  }
  if (Array.isArray(n.region?.elements) && n.region.elements.length > 0) {
    const summary = n.region.elements
      .map((e) => {
        const txt = e.text ? String(e.text).replace(/\s+/g, " ").trim().slice(0, 48) : "";
        return txt ? `\`${e.selector}\` ("${txt}")` : `\`${e.selector}\``;
      })
      .join("; ");
    lines.push(`- **Region elements**: ${summary}`);
  }
  if (n.snapshotFile) {
    lines.push(`- **Snapshot**: ![${prefix}${n.num} snapshot](./${n.snapshotFile})`);
  } else if (n.snapshotPath) {
    lines.push(`- **Snapshot**: \`${n.snapshotPath}\``);
  }
  if (n.updatedAt) {
    lines.push(`- **Updated**: ${n.updatedAt}`);
  }
  lines.push("");
}

export function formatNotesMarkdown(record, jsonFileName) {
  const now = new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const open = record.notes.filter((n) => n.status === "open");
  const addressed = record.notes.filter((n) => n.status === "addressed");
  const resolved = record.notes.filter((n) => n.status === "resolved");

  const counts = [
    `${open.length} open`,
    addressed.length > 0 ? `${addressed.length} addressed` : null,
    resolved.length > 0 ? `${resolved.length} resolved` : null
  ]
    .filter(Boolean)
    .join(" · ");

  const lines = [
    `# Page Notes — ${record.file}`,
    "",
    `> Source: \`${record.file}\` · Round ${record.round} · ${counts} · Updated: ${now}`,
    ""
  ];

  if (open.length === 0 && addressed.length === 0) {
    lines.push("_No open or pending-review notes in the current round._", "");
  } else {
    if (open.length > 0) {
      lines.push("## Open Notes", "");
      for (const n of open) formatNoteBlock(n, lines);
    }
    if (addressed.length > 0) {
      lines.push("## Addressed (Awaiting Review)", "");
      for (const n of addressed) formatNoteBlock(n, lines);
    }
  }

  const archivedCount = record.archive.reduce((sum, r) => sum + (r.notes?.length || 0), 0);
  if (resolved.length > 0 || archivedCount > 0) {
    const parts = [];
    if (resolved.length > 0) {
      parts.push(`${resolved.length} resolved in Round ${record.round}`);
    }
    if (archivedCount > 0) {
      parts.push(`${archivedCount} across ${record.archive.length} archived round${record.archive.length === 1 ? "" : "s"}`);
    }
    const sidecarLabel =
      jsonFileName ||
      `${path.basename(record.file, path.extname(record.file))}.notes.json`;
    lines.push(
      `_${parts.join(" · ")} (stored in \`${sidecarLabel}\`)._`,
      ""
    );
  }

  lines.push(
    `<!-- Reply via CLI: blot reply ${record.file} C1 "What you changed" -->`,
    `<!-- Or reply in chat with JSON to paste back into Blot: [{"num":1,"status":"addressed","reply":"What you changed"}] -->`,
    ""
  );

  return lines.join("\n");
}

const SNAPSHOT_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/i;

function extractSnapshotsToDisk(notes, paths) {
  const dir = path.dirname(paths.jsonPath);
  const base = path.basename(paths.jsonPath, ".notes.json");
  for (const n of notes || []) {
    if (!n || typeof n.snapshot !== "string") continue;
    const match = SNAPSHOT_DATA_URL_RE.exec(n.snapshot.trim());
    if (match) {
      const ext = match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
      const prefix = n.author === "agent" ? "a" : "c";
      const filename = `${base}-${prefix}${n.num}.${ext}`;
      const absImg = path.join(dir, filename);
      fs.writeFileSync(absImg, Buffer.from(match[2], "base64"));
      n.snapshotFile = filename;
    }
    delete n.snapshot;
  }
}

export function writeSidecar(inputPath, payload, rootDir = process.cwd()) {
  const paths = resolveArtifactPaths(inputPath, rootDir);
  if (!paths) throw new Error("Invalid file path outside served directory.");

  const record = normalizeRecord(
    {
      ...payload,
      updatedAt: new Date().toISOString()
    },
    paths.relFile
  );

  if (record.notes.length === 0 && record.archive.length === 0) {
    if (fs.existsSync(paths.jsonPath)) fs.unlinkSync(paths.jsonPath);
    if (fs.existsSync(paths.mdPath)) fs.unlinkSync(paths.mdPath);
    return { paths, record, removed: true };
  }

  extractSnapshotsToDisk(record.notes, paths);
  for (const entry of record.archive) {
    extractSnapshotsToDisk(entry.notes, paths);
  }

  fs.writeFileSync(paths.jsonPath, JSON.stringify(record, null, 2) + "\n", "utf8");
  fs.writeFileSync(
    paths.mdPath,
    formatNotesMarkdown(record, path.basename(paths.jsonPath)),
    "utf8"
  );
  return { paths, record, removed: false };
}
