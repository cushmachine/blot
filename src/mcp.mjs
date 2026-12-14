/**
 * Blot MCP Server (zero-dependency Node 22+ stdio JSON-RPC 2.0)
 *
 * Exposes 4 focused tools backed directly by src/store.mjs:
 *   - blot_list_notes  Discover *.notes.json sidecars across workspace roots
 *   - blot_read_notes  Read open/addressed notes (Markdown or structured JSON)
 *   - blot_reply       Attach agent reply & update status, syncing .notes.json & .notes.md
 *   - blot_resolve     Resolve/reopen notes, archive rounds, or list archived rounds
 *
 * Usage:
 *   blot mcp [--dir <path>]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  discoverSidecars,
  findNote,
  formatNotesMarkdown,
  readSidecar,
  resolveArtifactPathsInRoots,
  writeSidecar
} from "./store.mjs";

const SUPPORTED_VERSIONS = new Set(["2025-03-26", "2024-11-05"]);
const DEFAULT_PROTOCOL_VERSION = "2024-11-05";
const SERVER_INFO = { name: "blot", version: "0.1.0" };

const TOOLS = [
  {
    name: "blot_list_notes",
    description:
      "List all Blot sidecar note files (*.notes.json) discovered in the workspace with current round and open/addressed/resolved counts.",
    inputSchema: {
      type: "object",
      properties: {
        dir: {
          type: "string",
          description: "Optional subdirectory (within allowed roots) to narrow discovery."
        },
        includeEmpty: {
          type: "boolean",
          description: "Include sidecars with zero open or addressed notes (default true)."
        }
      },
      additionalProperties: false
    }
  },
  {
    name: "blot_read_notes",
    description:
      "Read Blot page notes for a specific file (.html, .notes.json, or .notes.md) or all active notes across the workspace.",
    inputSchema: {
      type: "object",
      properties: {
        file: {
          type: "string",
          description:
            "Optional path to an HTML artifact or .notes.json/.notes.md sidecar. Omit to read active notes across all discovered sidecars."
        },
        format: {
          type: "string",
          enum: ["markdown", "json"],
          description: "Output format: 'markdown' (default, LLM-ready) or 'json' (full structured anchors)."
        },
        status: {
          type: "string",
          enum: ["active", "open", "addressed", "resolved", "all"],
          description: "Filter notes by status. 'active' (default) returns open + addressed notes."
        },
        includeArchive: {
          type: "boolean",
          description: "Include archived rounds when format is 'json' (default false)."
        }
      },
      additionalProperties: false
    }
  },
  {
    name: "blot_reply",
    description:
      "Attach an agent reply to one or more Blot notes and update status ('addressed' by default, or 'open' for clarifying questions). Syncs both .notes.json and .notes.md.",
    inputSchema: {
      type: "object",
      properties: {
        file: {
          type: "string",
          description: "Path to the HTML artifact or .notes.json/.notes.md sidecar."
        },
        note: {
          oneOf: [{ type: "string" }, { type: "number" }],
          description: "Note reference such as 'C1', '1', or note id (for single reply)."
        },
        reply: {
          type: "string",
          description: "Concise agent reply explaining what changed or asking a clarifying question."
        },
        status: {
          type: "string",
          enum: ["addressed", "open", "resolved"],
          description: "Target status (default 'addressed'; use 'open' for clarifying questions)."
        },
        replies: {
          type: "array",
          description: "Optional batch of replies to apply in a single write.",
          items: {
            type: "object",
            properties: {
              note: { oneOf: [{ type: "string" }, { type: "number" }] },
              reply: { type: "string" },
              status: { type: "string", enum: ["addressed", "open", "resolved"] }
            },
            required: ["note", "reply"],
            additionalProperties: false
          }
        }
      },
      required: ["file"],
      additionalProperties: false
    }
  },
  {
    name: "blot_resolve",
    description:
      "Resolve or reopen a Blot note, resolve all addressed notes, archive the current round, or list archived rounds for a file.",
    inputSchema: {
      type: "object",
      properties: {
        file: {
          type: "string",
          description: "Path to the HTML artifact or .notes.json/.notes.md sidecar."
        },
        note: {
          oneOf: [{ type: "string" }, { type: "number" }],
          description: "Note reference such as 'C1', '1', or note id (required for resolve/reopen)."
        },
        action: {
          type: "string",
          enum: ["resolve", "reopen", "resolve_addressed", "archive", "list_archive"],
          description: "Action to perform (default 'resolve', or 'list_archive' if note is omitted)."
        }
      },
      required: ["file"],
      additionalProperties: false
    }
  }
];

function okText(text) {
  return { content: [{ type: "text", text }] };
}

function errText(message) {
  return { isError: true, content: [{ type: "text", text: `Error: ${message}` }] };
}

function filterNotes(notes, status = "active") {
  if (status === "all") return notes;
  if (status === "active") {
    return notes.filter((n) => n.status === "open" || n.status === "addressed");
  }
  return notes.filter((n) => n.status === status);
}

function parseRootUri(uri) {
  if (typeof uri !== "string" || !uri) return null;
  if (uri.startsWith("file://")) {
    try {
      return path.resolve(fileURLToPath(uri));
    } catch {
      return null;
    }
  }
  return path.resolve(uri);
}

export function createMcpHandler({ defaultDirs = [], cwd = process.cwd() } = {}) {
  const cliRoots = defaultDirs.map((d) => path.resolve(cwd, d));
  let mcpRoots = [];

  function getRoots() {
    const combined = [...cliRoots, ...mcpRoots];
    if (combined.length > 0) return [...new Set(combined)];
    return [path.resolve(cwd)];
  }

  function setMcpRoots(rootsList) {
    const parsed = [];
    for (const r of rootsList || []) {
      const p = parseRootUri(r?.uri);
      if (p && fs.existsSync(p)) parsed.push(p);
    }
    mcpRoots = [...new Set(parsed)];
  }

  function resolveScopedSearchRoots(subDir) {
    const roots = getRoots();
    if (!subDir) return roots;
    const resolved = [];
    for (const root of roots) {
      const candidate = path.isAbsolute(subDir)
        ? path.resolve(subDir)
        : path.resolve(root, subDir);
      if (candidate === root || candidate.startsWith(root + path.sep)) {
        if (fs.existsSync(candidate)) resolved.push(candidate);
      }
    }
    if (resolved.length === 0) {
      throw new Error(`Directory "${subDir}" is outside allowed workspace roots or does not exist.`);
    }
    return [...new Set(resolved)];
  }

  function loadTargetSidecar(fileArg) {
    if (!fileArg || typeof fileArg !== "string") {
      throw new Error("Missing required 'file' argument.");
    }
    const roots = getRoots();
    const paths = resolveArtifactPathsInRoots(fileArg, roots);
    if (!paths) {
      throw new Error(`Path "${fileArg}" is outside allowed workspace roots.`);
    }
    if (!fs.existsSync(paths.jsonPath) && !fs.existsSync(paths.htmlAbs)) {
      throw new Error(`Sidecar or HTML file not found: ${fileArg}`);
    }
    const loaded = readSidecar(paths.jsonPath, paths.root);
    if (!loaded) {
      throw new Error(`Failed to read sidecar for: ${fileArg}`);
    }
    return loaded;
  }

  function handleListNotes(args = {}) {
    const includeEmpty = args.includeEmpty !== false;
    const searchRoots = resolveScopedSearchRoots(args.dir);
    let items = discoverSidecars(searchRoots);
    if (!includeEmpty) {
      items = items.filter((it) => it.open > 0 || it.addressed > 0);
    }

    const summary = items.map((it) => ({
      file: it.relJsonPath,
      source: it.file,
      mdFile: it.relMdPath,
      round: it.round,
      open: it.open,
      addressed: it.addressed,
      resolved: it.resolved,
      archivedRounds: it.archivedRounds,
      updatedAt: it.updatedAt
    }));

    return okText(
      JSON.stringify(
        {
          roots: searchRoots,
          count: summary.length,
          files: summary
        },
        null,
        2
      )
    );
  }

  function handleReadNotes(args = {}) {
    const format = args.format === "json" ? "json" : "markdown";
    const status = args.status || "active";
    const includeArchive = Boolean(args.includeArchive);

    if (args.file) {
      const { paths, record } = loadTargetSidecar(args.file);
      const filtered = filterNotes(record.notes, status);

      if (format === "json") {
        const out = {
          file: path.relative(paths.root, paths.jsonPath).split(path.sep).join("/"),
          source: record.file,
          round: record.round,
          updatedAt: record.updatedAt,
          notes: filtered,
          archivedRounds: record.archive.length
        };
        if (includeArchive) out.archive = record.archive;
        return okText(JSON.stringify(out, null, 2));
      }

      const viewRecord = { ...record, notes: filtered };
      return okText(formatNotesMarkdown(viewRecord, path.basename(paths.jsonPath)));
    }

    // Workspace-wide read across all discovered sidecars
    const discovered = discoverSidecars(getRoots());
    if (discovered.length === 0) {
      return okText(
        format === "json"
          ? JSON.stringify({ files: [] }, null, 2)
          : "No Blot *.notes.json files found in workspace."
      );
    }

    if (format === "json") {
      const files = [];
      for (const item of discovered) {
        const loaded = readSidecar(item.jsonPath, item.root);
        if (!loaded) continue;
        const filtered = filterNotes(loaded.record.notes, status);
        if (filtered.length === 0 && !includeArchive) continue;
        const entry = {
          file: item.relJsonPath,
          source: loaded.record.file,
          round: loaded.record.round,
          updatedAt: loaded.record.updatedAt,
          notes: filtered,
          archivedRounds: loaded.record.archive.length
        };
        if (includeArchive) entry.archive = loaded.record.archive;
        files.push(entry);
      }
      return okText(JSON.stringify({ files }, null, 2));
    }

    const sections = [];
    for (const item of discovered) {
      const loaded = readSidecar(item.jsonPath, item.root);
      if (!loaded) continue;
      const filtered = filterNotes(loaded.record.notes, status);
      if (filtered.length === 0) continue;
      sections.push(
        formatNotesMarkdown(
          { ...loaded.record, notes: filtered },
          path.basename(loaded.paths.jsonPath)
        ).trim()
      );
    }

    if (sections.length === 0) {
      return okText(`No ${status} Blot notes across ${discovered.length} sidecar file(s).`);
    }
    return okText(sections.join("\n\n---\n\n"));
  }

  function handleReply(args = {}) {
    const { paths, record } = loadTargetSidecar(args.file);
    const items = Array.isArray(args.replies) && args.replies.length > 0
      ? args.replies
      : args.note !== undefined && args.note !== null
        ? [{ note: args.note, reply: args.reply, status: args.status }]
        : [];

    if (items.length === 0) {
      throw new Error("Provide 'note' and 'reply', or a non-empty 'replies' array.");
    }

    const now = new Date().toISOString();
    const updated = [];
    const missing = [];

    for (const item of items) {
      const target = findNote(record.notes, item.note);
      if (!target) {
        missing.push(String(item.note));
        continue;
      }
      const nextStatus = item.status || "addressed";
      if (!["open", "addressed", "resolved"].includes(nextStatus)) {
        throw new Error(`Invalid status "${nextStatus}". Expected open, addressed, or resolved.`);
      }
      if (typeof item.reply === "string" && item.reply.trim()) {
        target.reply = item.reply.trim();
        target.repliedAt = now;
      }
      target.status = nextStatus;
      target.resolvedAt = nextStatus === "resolved" ? now : null;
      target.updatedAt = now;
      updated.push({ num: target.num, id: target.id, status: target.status, reply: target.reply });
    }

    if (updated.length === 0) {
      throw new Error(
        `No matching notes found in Round ${record.round} of ${record.file} (missing: ${missing.join(", ")}).`
      );
    }

    writeSidecar(paths.jsonPath, record, paths.root);

    return okText(
      JSON.stringify(
        {
          ok: true,
          file: path.relative(paths.root, paths.jsonPath).split(path.sep).join("/"),
          mdFile: path.relative(paths.root, paths.mdPath).split(path.sep).join("/"),
          round: record.round,
          updated,
          ...(missing.length > 0 ? { missing } : {})
        },
        null,
        2
      )
    );
  }

  function handleResolve(args = {}) {
    const { paths, record } = loadTargetSidecar(args.file);
    const action = args.action || (args.note !== undefined ? "resolve" : "list_archive");
    const relJson = path.relative(paths.root, paths.jsonPath).split(path.sep).join("/");

    if (action === "list_archive") {
      return okText(
        JSON.stringify(
          {
            file: relJson,
            source: record.file,
            currentRound: record.round,
            archivedRounds: record.archive.length,
            archive: record.archive
          },
          null,
          2
        )
      );
    }

    const now = new Date().toISOString();

    if (action === "resolve_addressed") {
      let count = 0;
      for (const n of record.notes) {
        if (n.status === "addressed") {
          n.status = "resolved";
          n.resolvedAt = now;
          n.updatedAt = now;
          count += 1;
        }
      }
      if (count > 0) writeSidecar(paths.jsonPath, record, paths.root);
      return okText(JSON.stringify({ ok: true, file: relJson, resolvedCount: count }, null, 2));
    }

    if (action === "archive") {
      if (record.notes.length === 0) {
        return okText(
          JSON.stringify(
            { ok: true, file: relJson, message: "Current round has no notes to archive.", round: record.round },
            null,
            2
          )
        );
      }
      const archivedRound = record.round;
      const archivedCount = record.notes.length;
      record.archive.unshift({
        round: archivedRound,
        archivedAt: now,
        notes: record.notes
      });
      record.round += 1;
      record.notes = [];
      writeSidecar(paths.jsonPath, record, paths.root);
      return okText(
        JSON.stringify(
          {
            ok: true,
            file: relJson,
            archivedRound,
            archivedCount,
            nextRound: record.round
          },
          null,
          2
        )
      );
    }

    if (args.note === undefined || args.note === null || String(args.note).trim() === "") {
      throw new Error(`Action "${action}" requires 'note' (e.g. 'C1').`);
    }

    const target = findNote(record.notes, args.note);
    if (!target) {
      throw new Error(`Note "${args.note}" not found in Round ${record.round} of ${record.file}.`);
    }

    if (action === "resolve") {
      target.status = "resolved";
      target.resolvedAt = now;
      target.updatedAt = now;
    } else if (action === "reopen") {
      target.status = "open";
      target.resolvedAt = null;
      target.updatedAt = now;
    } else {
      throw new Error(`Unsupported action "${action}".`);
    }

    writeSidecar(paths.jsonPath, record, paths.root);
    return okText(
      JSON.stringify(
        {
          ok: true,
          file: relJson,
          mdFile: path.relative(paths.root, paths.mdPath).split(path.sep).join("/"),
          note: `C${target.num}`,
          status: target.status
        },
        null,
        2
      )
    );
  }

  function callTool(name, args) {
    try {
      switch (name) {
        case "blot_list_notes":
          return handleListNotes(args);
        case "blot_read_notes":
          return handleReadNotes(args);
        case "blot_reply":
          return handleReply(args);
        case "blot_resolve":
          return handleResolve(args);
        default:
          return null;
      }
    } catch (err) {
      return errText(err?.message || String(err));
    }
  }

  return {
    getRoots,
    setMcpRoots,
    callTool
  };
}

export function runMcpServer(args = []) {
  const dirs = [];
  for (let i = 0; i < args.length; i += 1) {
    if ((args[i] === "--dir" || args[i] === "-d") && args[i + 1]) {
      dirs.push(args[i + 1]);
      i += 1;
    } else if (args[i] === "--help" || args[i] === "-h") {
      process.stderr.write(
        [
          "Usage: blot mcp [--dir <path>]",
          "",
          "Runs a zero-dependency stdio MCP server exposing:",
          "  blot_list_notes, blot_read_notes, blot_reply, blot_resolve"
        ].join("\n") + "\n"
      );
      process.exit(0);
    } else if (!args[i].startsWith("-")) {
      dirs.push(args[i]);
    }
  }

  const handler = createMcpHandler({ defaultDirs: dirs });
  let framing = "ndjson";
  let clientSupportsRoots = false;
  let nextOutgoingId = 1;
  const pendingOutgoing = new Map();
  let rootsSyncPromise = null;

  function sendRaw(obj) {
    const json = JSON.stringify(obj);
    if (framing === "lsp") {
      const len = Buffer.byteLength(json, "utf8");
      process.stdout.write(`Content-Length: ${len}\r\n\r\n${json}`);
    } else {
      process.stdout.write(json + "\n");
    }
  }

  function sendResult(id, result) {
    sendRaw({ jsonrpc: "2.0", id, result });
  }

  function sendError(id, code, message) {
    sendRaw({ jsonrpc: "2.0", id, error: { code, message } });
  }

  function requestClientRoots() {
    if (!clientSupportsRoots) return Promise.resolve();
    const id = `blot-roots-${nextOutgoingId++}`;
    const p = new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingOutgoing.delete(id);
        resolve();
      }, 1500);
      pendingOutgoing.set(id, (msg) => {
        clearTimeout(timer);
        if (Array.isArray(msg?.result?.roots)) {
          handler.setMcpRoots(msg.result.roots);
        }
        resolve();
      });
    });
    rootsSyncPromise = p;
    sendRaw({ jsonrpc: "2.0", id, method: "roots/list", params: {} });
    return p;
  }

  async function handleMessage(msg) {
    if (!msg || typeof msg !== "object") return;

    // Response to an outgoing server->client request (e.g. roots/list)
    if (msg.id !== undefined && !msg.method) {
      const cb = pendingOutgoing.get(msg.id);
      if (cb) {
        pendingOutgoing.delete(msg.id);
        cb(msg);
      }
      return;
    }

    const { id, method, params } = msg;

    if (method === "initialize") {
      const reqVer = params?.protocolVersion;
      const protocolVersion = SUPPORTED_VERSIONS.has(reqVer)
        ? reqVer
        : DEFAULT_PROTOCOL_VERSION;
      clientSupportsRoots = Boolean(params?.capabilities?.roots);
      sendResult(id, {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false }
        },
        serverInfo: SERVER_INFO,
        instructions:
          "Blot page-annotation sidecars (*.notes.json / *.notes.md). Use blot_list_notes to discover annotated pages, blot_read_notes to read open/addressed pins with DOM anchors, blot_reply to reply and update note status, and blot_resolve to resolve notes or inspect archived rounds."
      });
      return;
    }

    if (method === "notifications/initialized") {
      if (clientSupportsRoots) requestClientRoots();
      return;
    }

    if (method === "notifications/roots/list_changed") {
      if (clientSupportsRoots) requestClientRoots();
      return;
    }

    if (method === "notifications/cancelled") {
      return;
    }

    if (method === "ping") {
      if (id !== undefined) sendResult(id, {});
      return;
    }

    if (method === "tools/list") {
      sendResult(id, { tools: TOOLS });
      return;
    }

    if (method === "tools/call") {
      if (rootsSyncPromise) await rootsSyncPromise;
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      const result = handler.callTool(toolName, toolArgs);
      if (!result) {
        sendError(id, -32602, `Unknown tool: ${toolName}`);
        return;
      }
      sendResult(id, result);
      return;
    }

    if (method === "resources/list") {
      sendResult(id, { resources: [] });
      return;
    }

    if (method === "prompts/list") {
      sendResult(id, { prompts: [] });
      return;
    }

    if (id !== undefined) {
      sendError(id, -32601, `Method not found: ${method}`);
    }
  }

  // Stream parser supporting both newline-delimited JSON and Content-Length framing
  let buf = Buffer.alloc(0);

  function drainBuffer() {
    while (buf.length > 0) {
      // Skip leading CR/LF whitespace
      let start = 0;
      while (start < buf.length && (buf[start] === 0x0a || buf[start] === 0x0d)) {
        start += 1;
      }
      if (start > 0) buf = buf.subarray(start);
      if (buf.length === 0) break;

      // Detect Content-Length header framing
      const headPreview = buf.subarray(0, Math.min(buf.length, 32)).toString("ascii");
      if (/^Content-Length:/i.test(headPreview)) {
        framing = "lsp";
        const sepIdx = buf.indexOf("\r\n\r\n");
        if (sepIdx === -1) break;
        const headerStr = buf.subarray(0, sepIdx).toString("ascii");
        const m = /Content-Length:\s*(\d+)/i.exec(headerStr);
        if (!m) {
          buf = buf.subarray(sepIdx + 4);
          continue;
        }
        const len = Number(m[1]);
        const total = sepIdx + 4 + len;
        if (buf.length < total) break;
        const body = buf.subarray(sepIdx + 4, total).toString("utf8");
        buf = buf.subarray(total);
        try {
          handleMessage(JSON.parse(body));
        } catch {
          sendError(null, -32700, "Parse error");
        }
        continue;
      }

      // Standard MCP stdio newline-delimited JSON
      const nlIdx = buf.indexOf(0x0a);
      if (nlIdx === -1) break;
      const line = buf.subarray(0, nlIdx).toString("utf8").trim();
      buf = buf.subarray(nlIdx + 1);
      if (!line) continue;
      try {
        handleMessage(JSON.parse(line));
      } catch {
        sendError(null, -32700, "Parse error");
      }
    }
  }

  process.stdin.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    drainBuffer();
  });

  process.stdin.on("end", () => {
    if (buf.length > 0) {
      const leftover = buf.toString("utf8").trim();
      if (leftover) {
        try {
          handleMessage(JSON.parse(leftover));
        } catch {
          // ignore trailing partial bytes
        }
      }
    }
  });
}
