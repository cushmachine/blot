/**
 * Blot MCP Server (zero-dependency Node 22+ stdio JSON-RPC 2.0)
 *
 * Bridges both live Chrome tabs (via the built-in localhost HTTP+SSE Hub on
 * 127.0.0.1:4319) AND workspace sidecar files (*.notes.json / *.notes.md):
 *   - blot_list_notes        List live Chrome pages (with #tags) & workspace sidecars
 *   - blot_read_notes        Read notes & multi-turn threads (auto-scoped per session/workspace)
 *   - blot_reply             Reply to a chip live in Chrome (flips Acid Lime -> Sky Blue) & sync disk
 *   - blot_add_note          Drop Electric Violet A1 critique pins live onto Chrome or sidecar
 *   - blot_resolve           Resolve/reopen notes, resolve addressed, or archive rounds
 *   - blot_watch_notes       Live-wait for the next human pin or thread reply from Chrome
 *   - blot_create_share_link Generate a zero-backend 1-link share URL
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
  normalizeNote,
  readSidecar,
  resolveArtifactPathsInRoots,
  writeSidecar
} from "./store.mjs";
import { buildShareUrl, isPubliclyReachableUrl } from "./share.mjs";
import { createHubClient, DEFAULT_HUB_PORT } from "./hub.mjs";

const SUPPORTED_VERSIONS = new Set(["2025-03-26", "2024-11-05"]);
const DEFAULT_PROTOCOL_VERSION = "2024-11-05";
const SERVER_INFO = { name: "blot", version: "0.2.0" };

const TOOLS = [
  {
    name: "blot_list_notes",
    description:
      "List live Blot Chrome tabs (with short #tag session identifiers) AND workspace *.notes.json sidecar files with current round and open/addressed/resolved counts.",
    inputSchema: {
      type: "object",
      properties: {
        dir: {
          type: "string",
          description: "Optional subdirectory (within allowed roots) to narrow sidecar discovery."
        },
        includeEmpty: {
          type: "boolean",
          description: "Include pages/sidecars with zero open or addressed notes (default true)."
        }
      },
      additionalProperties: false
    }
  },
  {
    name: "blot_read_notes",
    description:
      "Read Blot page notes and multi-turn threads from a live Chrome tab (by #tag, URL, or session auto-scope) or a workspace file (.html, .notes.json, .notes.md). Omit page/file to auto-read this session's bound/matching live page or workspace notes.",
    inputSchema: {
      type: "object",
      properties: {
        page: {
          type: "string",
          description:
            "Live page selector: short #tag (e.g. '#cm-tool-v3'), URL substring, or pageKey. Locks this MCP session to that page."
        },
        file: {
          type: "string",
          description:
            "Optional path to an HTML artifact or .notes.json/.notes.md sidecar (also accepts a live #tag)."
        },
        format: {
          type: "string",
          enum: ["markdown", "json"],
          description: "Output format: 'markdown' (default, LLM-ready) or 'json' (full structured anchors & threads)."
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
      "Reply to one or more Blot chips in real time. Pushes immediately to Chrome over SSE (flipping the chip from Acid Lime to Sky Blue C1✓ and appending to its conversation thread) and/or syncs disk sidecars.",
    inputSchema: {
      type: "object",
      properties: {
        page: {
          type: "string",
          description: "Optional live page #tag or URL (defaults to this session's bound page)."
        },
        file: {
          type: "string",
          description: "Optional path to the HTML artifact or .notes.json/.notes.md sidecar."
        },
        note: {
          oneOf: [{ type: "string" }, { type: "number" }],
          description: "Note reference such as 'C1', 'A1', '1', or note id (for single reply)."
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
          description: "Optional batch of replies to apply in a single update.",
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
      additionalProperties: false
    }
  },
  {
    name: "blot_add_note",
    description:
      "Drop one or more Electric Violet A1 critique pins directly onto a live Chrome tab (real-time over SSE) or onto a workspace sidecar (.notes.json & .notes.md).",
    inputSchema: {
      type: "object",
      properties: {
        page: {
          type: "string",
          description: "Live page #tag or URL to drop pins onto immediately in Chrome (defaults to bound page)."
        },
        file: {
          type: "string",
          description: "Path to the HTML artifact or .notes.json/.notes.md sidecar within the workspace."
        },
        sourceUrl: {
          type: "string",
          description: "Optional page URL to record as the sidecar source."
        },
        text: {
          type: "string",
          description: "Note text (for adding a single note)."
        },
        selector: {
          type: "string",
          description: "CSS selector of the target DOM element (e.g. '#pro-cta' or 'h1.hero')."
        },
        tag: {
          type: "string",
          description: "HTML tag name (e.g. 'button', 'h1') used with elementText as a resilient fallback anchor."
        },
        elementText: {
          type: "string",
          description: "Visible text of the target DOM element (used for resilient anchoring if selector changes or is omitted)."
        },
        heading: {
          type: "string",
          description: "Nearest section heading for context."
        },
        tabLabel: {
          type: "string",
          description: "Optional active tab label if the target lives inside a specific tab."
        },
        relPos: {
          type: "object",
          properties: {
            rx: { type: "number" },
            ry: { type: "number" }
          },
          additionalProperties: false
        },
        author: {
          type: "string",
          enum: ["agent", "human"],
          description: "Note author (default 'agent' for AI-initiated notes, rendered as A1)."
        },
        notes: {
          type: "array",
          description: "Optional batch of notes to add in one update.",
          items: {
            type: "object",
            properties: {
              text: { type: "string" },
              selector: { type: "string" },
              tag: { type: "string" },
              elementText: { type: "string" },
              heading: { type: "string" },
              tabLabel: { type: "string" },
              relPos: {
                type: "object",
                properties: {
                  rx: { type: "number" },
                  ry: { type: "number" }
                },
                additionalProperties: false
              },
              author: { type: "string", enum: ["agent", "human"] }
            },
            required: ["text"],
            additionalProperties: false
          }
        }
      },
      additionalProperties: false
    }
  },
  {
    name: "blot_watch_notes",
    description:
      "Wait in real time for the user to add or reply to a Blot note in Chrome, then return the updated page notes immediately. Great for live co-browsing sessions.",
    inputSchema: {
      type: "object",
      properties: {
        page: {
          type: "string",
          description: "Optional live page #tag or URL to watch (defaults to bound page, or any page if unbound)."
        },
        timeoutSeconds: {
          type: "number",
          description: "Maximum seconds to wait before returning (default 60, max 300)."
        }
      },
      additionalProperties: false
    }
  },
  {
    name: "blot_create_share_link",
    description:
      "Create a zero-backend 1-link Blot share URL (https://cushmachine.github.io/blot/s#...) carrying AI-authored or human notes for any webpage URL. Clicking the link drops all pins directly onto the live elements in Chrome when Blot is installed.",
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "Target webpage URL (http:// or https://, including localhost dev servers)."
        },
        round: {
          type: "number",
          description: "Optional review round number (default 1)."
        },
        notes: {
          type: "array",
          description: "One or more notes to pin onto the target page.",
          minItems: 1,
          items: {
            type: "object",
            properties: {
              text: { type: "string", description: "Critique, suggestion, or question to show in the pin." },
              selector: { type: "string", description: "CSS selector of the target element (optional if tag + elementText provided)." },
              tag: { type: "string", description: "HTML tag name (e.g. 'button', 'h1') for resilient fallback anchoring." },
              elementText: { type: "string", description: "Visible text of the target element for resilient fallback anchoring." },
              heading: { type: "string", description: "Nearest section heading." },
              tabLabel: { type: "string", description: "Optional tab label." },
              relPos: {
                type: "object",
                properties: {
                  rx: { type: "number" },
                  ry: { type: "number" }
                },
                additionalProperties: false
              },
              author: { type: "string", enum: ["agent", "human"], description: "Default 'agent' (renders as A1)." },
              status: { type: "string", enum: ["open", "addressed"] },
              reply: { type: "string" }
            },
            required: ["text"],
            additionalProperties: false
          }
        }
      },
      required: ["url", "notes"],
      additionalProperties: false
    }
  },
  {
    name: "blot_resolve",
    description:
      "Resolve or reopen a Blot note, resolve all addressed notes, archive the current round, or list archived rounds — on a live Chrome page or workspace sidecar.",
    inputSchema: {
      type: "object",
      properties: {
        page: {
          type: "string",
          description: "Optional live page #tag or URL (defaults to this session's bound page)."
        },
        file: {
          type: "string",
          description: "Optional path to the HTML artifact or .notes.json/.notes.md sidecar."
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

function isFilePageInsideRoots(page, roots) {
  const urlStr = String(page?.url || page?.pageKey || "");
  let absPath = null;
  if (urlStr.startsWith("file://")) {
    try {
      absPath = path.resolve(fileURLToPath(urlStr));
    } catch {
      absPath = null;
    }
  } else if (path.isAbsolute(urlStr)) {
    absPath = path.resolve(urlStr);
  }
  if (!absPath) return false;
  return roots.some((r) => absPath === r || absPath.startsWith(r + path.sep));
}

function formatLivePageMarkdown(page, status = "active") {
  const filtered = filterNotes(page.notes || [], status);
  const record = {
    schemaVersion: "1.1",
    file: `${page.url || page.pageKey} (Live #${page.tag})`,
    round: Number(page.round) || 1,
    updatedAt: page.updatedAt || new Date().toISOString(),
    notes: filtered,
    archive: Array.isArray(page.archive) ? page.archive : []
  };
  return formatNotesMarkdown(record, `#${page.tag}`);
}

export function createMcpHandler({
  defaultDirs = [],
  cwd = process.cwd(),
  enableHub = process.env.BLOT_NO_HUB !== "1",
  hubPort = DEFAULT_HUB_PORT,
  hubDataDir = null,
  hubClient = null
} = {}) {
  const cliRoots = defaultDirs.map((d) => path.resolve(cwd, d));
  let mcpRoots = [];
  let boundPageKey = null;

  const hub =
    hubClient ||
    (enableHub ? createHubClient({ port: hubPort, dataDir: hubDataDir, hostIfFree: true }) : null);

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

  function tryResolveDiskSidecar(fileArg) {
    if (!fileArg || typeof fileArg !== "string") return null;
    try {
      const paths = resolveArtifactPathsInRoots(fileArg, getRoots());
      if (paths && (fs.existsSync(paths.jsonPath) || fs.existsSync(paths.htmlAbs))) {
        return paths;
      }
    } catch {
      // ignore
    }
    return null;
  }

  async function resolveLivePage(explicitQuery = null) {
    if (!hub) return { page: null, ambiguous: null };
    if (explicitQuery) {
      const res = await hub.getPage(explicitQuery);
      if (res?.ok && res.page) {
        boundPageKey = res.page.pageKey;
        return { page: res.page, ambiguous: null };
      }
      return { page: null, ambiguous: null };
    }

    const listRes = await hub.listPages();
    const livePages = Array.isArray(listRes?.pages) ? listRes.pages : [];
    if (livePages.length === 0) return { page: null, ambiguous: null };

    // 1. Stay locked onto this MCP session's previously bound page
    if (boundPageKey) {
      const stillThere = livePages.find((p) => p.pageKey === boundPageKey);
      if (stillThere) {
        const res = await hub.getPage(boundPageKey);
        if (res?.ok && res.page) return { page: res.page, ambiguous: null };
      }
    }

    // 2. Prefer live file:// pages located inside this session's workspace roots
    const roots = getRoots();
    const inWorkspace = livePages.filter((p) => isFilePageInsideRoots(p, roots));
    const inWorkspaceActive = inWorkspace.filter((p) => p.open > 0 || p.addressed > 0);
    if (inWorkspaceActive.length === 1) {
      const res = await hub.getPage(inWorkspaceActive[0].pageKey);
      if (res?.ok && res.page) {
        boundPageKey = res.page.pageKey;
        return { page: res.page, ambiguous: null };
      }
    }
    if (inWorkspace.length === 1 && inWorkspaceActive.length === 0) {
      const res = await hub.getPage(inWorkspace[0].pageKey);
      if (res?.ok && res.page) {
        boundPageKey = res.page.pageKey;
        return { page: res.page, ambiguous: null };
      }
    }

    // 3. If exactly one live page has active notes (or only 1 live page exists), bind to it
    const activePages = livePages.filter((p) => p.open > 0 || p.addressed > 0);
    if (activePages.length === 1) {
      const res = await hub.getPage(activePages[0].pageKey);
      if (res?.ok && res.page) {
        boundPageKey = res.page.pageKey;
        return { page: res.page, ambiguous: null };
      }
    }
    if (livePages.length === 1) {
      const res = await hub.getPage(livePages[0].pageKey);
      if (res?.ok && res.page) {
        boundPageKey = res.page.pageKey;
        return { page: res.page, ambiguous: null };
      }
    }

    // 4. Multiple live pages have active notes — surface clean #tag disambiguation
    return {
      page: null,
      ambiguous: activePages.length > 0 ? activePages : livePages
    };
  }

  async function handleListNotes(args = {}) {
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

    let livePages = [];
    if (hub) {
      const res = await hub.listPages();
      if (res?.ok && Array.isArray(res.pages)) {
        livePages = res.pages
          .filter((p) => includeEmpty || p.open > 0 || p.addressed > 0)
          .map((p) => ({
            tag: `#${p.tag}`,
            title: p.title,
            url: p.url,
            pageKey: p.pageKey,
            inWorkspace: isFilePageInsideRoots(p, searchRoots),
            boundToSession: boundPageKey === p.pageKey,
            round: p.round,
            open: p.open,
            addressed: p.addressed,
            resolved: p.resolved,
            updatedAt: p.updatedAt
          }));
      }
    }

    return okText(
      JSON.stringify(
        {
          roots: searchRoots,
          boundPage: boundPageKey,
          livePages,
          count: summary.length,
          files: summary
        },
        null,
        2
      )
    );
  }

  async function handleReadNotes(args = {}) {
    const format = args.format === "json" ? "json" : "markdown";
    const status = args.status || "active";
    const includeArchive = Boolean(args.includeArchive);

    // Explicit live page selector (`page` or `#tag` passed in `file`)
    const explicitLiveQuery =
      args.page ||
      (typeof args.file === "string" && args.file.trim().startsWith("#") ? args.file.trim() : null);

    if (explicitLiveQuery) {
      const { page } = await resolveLivePage(explicitLiveQuery);
      if (!page) {
        throw new Error(`No live Chrome page matched "${explicitLiveQuery}". Call blot_list_notes to see active #tags.`);
      }
      const filtered = filterNotes(page.notes || [], status);
      if (format === "json") {
        const out = {
          source: "live",
          tag: `#${page.tag}`,
          pageKey: page.pageKey,
          url: page.url,
          title: page.title,
          round: page.round,
          updatedAt: page.updatedAt,
          notes: filtered,
          archivedRounds: (page.archive || []).length
        };
        if (includeArchive) out.archive = page.archive;
        return okText(JSON.stringify(out, null, 2));
      }
      return okText(formatLivePageMarkdown(page, status));
    }

    if (args.file) {
      // Check disk sidecar first; fall back to matching a live hub page by path/URL
      const diskMatch = tryResolveDiskSidecar(args.file);
      if (diskMatch) {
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

      const { page } = await resolveLivePage(args.file);
      if (page) {
        const filtered = filterNotes(page.notes || [], status);
        if (format === "json") {
          return okText(JSON.stringify({ source: "live", tag: `#${page.tag}`, ...page, notes: filtered }, null, 2));
        }
        return okText(formatLivePageMarkdown(page, status));
      }

      // Throw the standard workspace error
      loadTargetSidecar(args.file);
    }

    // No explicit `page` or `file`: prefer live Chrome session page if active/bound, else workspace sidecars
    if (hub) {
      const { page, ambiguous } = await resolveLivePage(null);
      if (page) {
        const filtered = filterNotes(page.notes || [], status);
        if (filtered.length > 0 || discoverSidecars(getRoots()).length === 0) {
          if (format === "json") {
            const out = {
              source: "live",
              tag: `#${page.tag}`,
              pageKey: page.pageKey,
              url: page.url,
              title: page.title,
              round: page.round,
              updatedAt: page.updatedAt,
              notes: filtered,
              archivedRounds: (page.archive || []).length
            };
            if (includeArchive) out.archive = page.archive;
            return okText(JSON.stringify(out, null, 2));
          }
          return okText(formatLivePageMarkdown(page, status));
        }
      } else if (ambiguous && ambiguous.length > 1) {
        const lines = [
          "Multiple live Chrome pages have Blot notes. Pass `page` with one of these `#tag` values to lock this thread to that page:",
          ""
        ];
        for (const p of ambiguous) {
          lines.push(`- \`#${p.tag}\` — ${p.title || p.url} (${p.open} open, ${p.addressed} addressed) — ${p.url}`);
        }
        return okText(
          format === "json"
            ? JSON.stringify({ disambiguationRequired: true, livePages: ambiguous }, null, 2)
            : lines.join("\n")
        );
      }
    }

    // Workspace-wide read across all discovered sidecars
    const discovered = discoverSidecars(getRoots());
    if (discovered.length === 0) {
      return okText(
        format === "json"
          ? JSON.stringify({ files: [], livePages: [] }, null, 2)
          : "No active Blot live tabs or *.notes.json files found."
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

  async function handleReply(args = {}) {
    const items = Array.isArray(args.replies) && args.replies.length > 0
      ? args.replies
      : args.note !== undefined && args.note !== null
        ? [{ note: args.note, reply: args.reply, status: args.status }]
        : [];
    if (items.length === 0) {
      throw new Error("Provide 'note' and 'reply', or a non-empty 'replies' array.");
    }

    // Route to live hub when `page` is given, or `file` is omitted, or `file` starts with `#`
    const preferLive =
      Boolean(args.page) ||
      !args.file ||
      (typeof args.file === "string" && args.file.trim().startsWith("#")) ||
      !tryResolveDiskSidecar(args.file);

    if (hub && preferLive) {
      const { page, ambiguous } = await resolveLivePage(args.page || args.file || null);
      if (ambiguous && ambiguous.length > 1) {
        throw new Error(
          `Multiple live pages are active (${ambiguous.map((p) => `#${p.tag}`).join(", ")}). Pass 'page' with a #tag.`
        );
      }
      if (page) {
        const res = await hub.reply({
          pageKey: page.pageKey,
          replies: items
        });
        if (!res?.ok) throw new Error(res?.error || "Failed to send live reply.");
        return okText(
          JSON.stringify(
            {
              ok: true,
              live: true,
              tag: `#${res.tag}`,
              pageKey: res.pageKey,
              round: res.round,
              updated: res.updated,
              ...(res.missing?.length > 0 ? { missing: res.missing } : {})
            },
            null,
            2
          )
        );
      }
      if (!args.file) {
        throw new Error("No active live Chrome page found. Open Blot on a tab or pass 'file'.");
      }
    }

    const { paths, record } = loadTargetSidecar(args.file);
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
        const cleanReply = item.reply.trim();
        if (!Array.isArray(target.messages)) target.messages = [];
        if (target.messages.length === 0 && target.text) {
          target.messages.push({
            author: target.author || "human",
            text: target.text,
            at: target.createdAt || now
          });
        }
        target.messages.push({ author: "agent", text: cleanReply, at: now });
        target.reply = cleanReply;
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

  function buildNoteFromInput(item, num, now) {
    const text = String(item?.text || "").trim();
    if (!text) throw new Error("Each note must have non-empty 'text'.");
    const author = item?.author === "human" ? "human" : "agent";
    const status = item?.status === "addressed" ? "addressed" : "open";
    const rx = typeof item?.relPos?.rx === "number" ? Math.min(1, Math.max(0, item.relPos.rx)) : 0.88;
    const ry = typeof item?.relPos?.ry === "number" ? Math.min(1, Math.max(0, item.relPos.ry)) : 0.5;
    const reply = typeof item?.reply === "string" ? item.reply.trim() : "";
    const messages = [{ author, text, at: now }];
    if (reply) messages.push({ author: "agent", text: reply, at: now });
    return normalizeNote({
      id: `n-ai-${Date.now().toString(36)}-${num}-${Math.random().toString(36).slice(2, 5)}`,
      num,
      author,
      status,
      text,
      reply,
      messages,
      repliedAt: reply ? now : null,
      resolvedAt: null,
      createdAt: now,
      updatedAt: now,
      anchor: {
        selector: String(item?.selector || "").trim(),
        tag: String(item?.tag || "").trim().toLowerCase(),
        heading: String(item?.heading || "").trim(),
        text: String(item?.elementText || "").trim().slice(0, 160),
        html: ""
      },
      tab: item?.tabLabel ? { label: String(item.tabLabel).trim(), selector: "" } : null,
      relPos: { rx: Number(rx.toFixed(4)), ry: Number(ry.toFixed(4)) },
      pagePos: { x: 80, y: 80 + num * 40 }
    });
  }

  async function handleAddNote(args = {}) {
    const items = Array.isArray(args.notes) && args.notes.length > 0
      ? args.notes
      : typeof args.text === "string" && args.text.trim()
        ? [args]
        : [];
    if (items.length === 0) {
      throw new Error("Provide 'text' (single note) or a non-empty 'notes' array.");
    }

    const preferLive =
      Boolean(args.page) ||
      !args.file ||
      (typeof args.file === "string" && args.file.trim().startsWith("#"));

    if (hub && preferLive) {
      const { page, ambiguous } = await resolveLivePage(args.page || args.file || null);
      if (ambiguous && ambiguous.length > 1) {
        throw new Error(
          `Multiple live pages are active (${ambiguous.map((p) => `#${p.tag}`).join(", ")}). Pass 'page' with a #tag.`
        );
      }
      if (page) {
        const res = await hub.addNotes({ pageKey: page.pageKey, notes: items });
        if (!res?.ok) throw new Error(res?.error || "Failed to add live note.");
        return okText(
          JSON.stringify(
            {
              ok: true,
              live: true,
              tag: `#${res.tag}`,
              pageKey: res.pageKey,
              round: res.round,
              added: res.added
            },
            null,
            2
          )
        );
      }
      if (!args.file) {
        throw new Error("No active live Chrome page found. Open Blot on a tab or pass 'file'.");
      }
    }

    if (!args.file || typeof args.file !== "string") {
      throw new Error("Missing required 'file' or 'page' argument.");
    }
    const roots = getRoots();
    const paths = resolveArtifactPathsInRoots(args.file, roots);
    if (!paths) {
      throw new Error(`Path "${args.file}" is outside allowed workspace roots.`);
    }

    fs.mkdirSync(path.dirname(paths.jsonPath), { recursive: true });
    const loaded = readSidecar(paths.jsonPath, paths.root);
    const record = loaded.record;
    if (typeof args.sourceUrl === "string" && /^(https?:|file:)/i.test(args.sourceUrl.trim())) {
      record.file = args.sourceUrl.trim();
    }

    let nextNum = 0;
    for (const n of record.notes) nextNum = Math.max(nextNum, Number(n.num) || 0);
    const now = new Date().toISOString();
    const added = [];
    for (const item of items) {
      nextNum += 1;
      const created = buildNoteFromInput(item, nextNum, now);
      record.notes.push(created);
      added.push({
        label: `${created.author === "agent" ? "A" : "C"}${created.num}`,
        num: created.num,
        author: created.author,
        selector: created.anchor.selector,
        elementText: created.anchor.text,
        text: created.text
      });
    }

    writeSidecar(paths.jsonPath, record, paths.root);

    return okText(
      JSON.stringify(
        {
          ok: true,
          file: path.relative(paths.root, paths.jsonPath).split(path.sep).join("/"),
          mdFile: path.relative(paths.root, paths.mdPath).split(path.sep).join("/"),
          round: record.round,
          added
        },
        null,
        2
      )
    );
  }

  async function handleWatchNotes(args = {}) {
    if (!hub) {
      throw new Error("Live hub is disabled in this MCP session.");
    }
    const timeoutSec = Math.min(300, Math.max(1, Number(args.timeoutSeconds) || 60));
    let targetPageKey = null;
    if (args.page) {
      const { page } = await resolveLivePage(args.page);
      if (page) targetPageKey = page.pageKey;
    } else if (boundPageKey) {
      targetPageKey = boundPageKey;
    }

    const res = await hub.waitForBrowserUpdate({
      pageKey: targetPageKey,
      timeoutMs: timeoutSec * 1000
    });
    if (res.timedOut || !res.event?.page) {
      return okText(`No new Blot notes arrived within ${timeoutSec}s.`);
    }
    boundPageKey = res.event.page.pageKey;
    return okText(formatLivePageMarkdown(res.event.page, "active"));
  }

  function handleCreateShareLink(args = {}) {
    const url = String(args.url || "").trim();
    if (!url) throw new Error("Missing required 'url' argument.");
    if (!Array.isArray(args.notes) || args.notes.length === 0) {
      throw new Error("Provide a non-empty 'notes' array.");
    }
    const now = new Date().toISOString();
    const builtNotes = args.notes.map((item, idx) => buildNoteFromInput(item, idx + 1, now));
    const shareUrl = buildShareUrl({
      url,
      round: Number(args.round) || 1,
      notes: builtNotes
    });
    const isPublic = isPubliclyReachableUrl(url);
    return okText(
      JSON.stringify(
        {
          ok: true,
          url,
          shareUrl,
          count: builtNotes.length,
          isPublicUrl: isPublic,
          hint: isPublic
            ? "Open shareUrl in Chrome with Blot installed to drop all pins directly onto the live page."
            : "Open shareUrl in Chrome with Blot installed and click 'Open on page' (with your local server running) to drop all pins onto the live page."
        },
        null,
        2
      )
    );
  }

  async function handleResolve(args = {}) {
    const preferLive =
      Boolean(args.page) ||
      !args.file ||
      (typeof args.file === "string" && args.file.trim().startsWith("#")) ||
      !tryResolveDiskSidecar(args.file);

    if (hub && preferLive) {
      const { page, ambiguous } = await resolveLivePage(args.page || args.file || null);
      if (ambiguous && ambiguous.length > 1) {
        throw new Error(
          `Multiple live pages are active (${ambiguous.map((p) => `#${p.tag}`).join(", ")}). Pass 'page' with a #tag.`
        );
      }
      if (page) {
        const res = await hub.resolve({
          pageKey: page.pageKey,
          note: args.note,
          action: args.action
        });
        if (!res?.ok) throw new Error(res?.error || "Failed to update live page.");
        return okText(JSON.stringify({ live: true, ...res, tag: `#${res.tag}` }, null, 2));
      }
      if (!args.file) {
        throw new Error("No active live Chrome page found. Open Blot on a tab or pass 'file'.");
      }
    }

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
          note: `${target.author === "agent" ? "A" : "C"}${target.num}`,
          status: target.status
        },
        null,
        2
      )
    );
  }

  async function callTool(name, args) {
    try {
      switch (name) {
        case "blot_list_notes":
          return await handleListNotes(args);
        case "blot_read_notes":
          return await handleReadNotes(args);
        case "blot_reply":
          return await handleReply(args);
        case "blot_add_note":
          return await handleAddNote(args);
        case "blot_watch_notes":
          return await handleWatchNotes(args);
        case "blot_create_share_link":
          return handleCreateShareLink(args);
        case "blot_resolve":
          return await handleResolve(args);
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
    callTool,
    ensureHub: () => (hub ? hub.ensureRunning() : Promise.resolve(false)),
    close: () => hub?.close()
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
          "Runs a zero-dependency stdio MCP server with a built-in localhost live Chrome bridge (127.0.0.1:4319):",
          "  blot_list_notes, blot_read_notes, blot_reply, blot_add_note, blot_watch_notes, blot_resolve, blot_create_share_link"
        ].join("\n") + "\n"
      );
      process.exit(0);
    } else if (!args[i].startsWith("-")) {
      dirs.push(args[i]);
    }
  }

  const handler = createMcpHandler({ defaultDirs: dirs });
  // Start or attach to the local live bridge immediately so Chrome shows "● Live" right away
  handler.ensureHub().catch(() => {});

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
          "Blot live Chrome page annotations (real-time over localhost MCP hub) and *.notes.json sidecars. Use blot_list_notes & blot_read_notes (optionally passing a page #tag to lock this thread to a specific Chrome tab), blot_reply to reply live and flip chips Acid Lime -> Sky Blue, blot_add_note to drop Electric Violet A1 critique pins live in Chrome, blot_watch_notes to wait for live browser feedback, and blot_resolve to resolve/archive."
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
      const result = await handler.callTool(toolName, toolArgs);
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

  let buf = Buffer.alloc(0);

  function drainBuffer() {
    while (buf.length > 0) {
      let start = 0;
      while (start < buf.length && (buf[start] === 0x0a || buf[start] === 0x0d)) {
        start += 1;
      }
      if (start > 0) buf = buf.subarray(start);
      if (buf.length === 0) break;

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
          // ignore
        }
      }
    }
    handler.close();
  });
}
