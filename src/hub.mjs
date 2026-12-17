/**
 * Blot Local Live Hub (zero-dependency Node 22+ HTTP + SSE bridge on 127.0.0.1)
 *
 * Bridges Blot's Chrome extension and any number of parallel `blot mcp` agent
 * sessions in real time with per-page `#tag` session scoping:
 *   - First `blot mcp` instance hosts the hub on `127.0.0.1:<port>` (default 4319).
 *   - Subsequent `blot mcp` instances automatically connect to the existing hub as
 *     HTTP/SSE clients so multiple parallel agent threads share one Chrome connection.
 *   - Persists lightweight page state + cropped JPEG snapshots under `~/.blot/hub/`.
 *   - Broadcasts `page_updated` events over SSE (`GET /api/events`) so agent replies
 *     flip Chrome chips live (Acid Lime <-> Sky Blue / Electric Violet) with <50ms latency.
 */

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { findNote, normalizeNote } from "./store.mjs";

export const DEFAULT_HUB_PORT = Number(process.env.BLOT_HUB_PORT) || 4319;
const SNAPSHOT_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/i;

export function getHubDataDir(overrideDir = null) {
  return path.resolve(overrideDir || process.env.BLOT_HUB_DIR || path.join(os.homedir(), ".blot", "hub"));
}

export function makeBasePageTag(pageKey, urlStr = "") {
  const raw = String(urlStr || pageKey || "").trim();
  let candidate = "";
  try {
    const u = new URL(raw);
    if (u.protocol === "file:") {
      const segs = decodeURIComponent(u.pathname).split("/").filter(Boolean);
      const file = (segs.pop() || "page").replace(/\.html?$/i, "");
      candidate = file || "page";
    } else {
      const segs = u.pathname.split("/").filter(Boolean);
      const tail = segs.slice(-2).join("-");
      const host = u.hostname.replace(/^www\./i, "").split(".")[0] || "page";
      candidate = tail || (u.port ? `${host}-${u.port}` : host);
    }
  } catch {
    const segs = raw.split("/").filter(Boolean);
    candidate = (segs.pop() || "page").replace(/\.html?$/i, "");
  }
  const slug = candidate
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 28);
  return slug || "page";
}

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (origin.startsWith("chrome-extension://")) return true;
  try {
    const u = new URL(origin);
    return u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "::1";
  } catch {
    return false;
  }
}

function summarizePage(p) {
  const notes = Array.isArray(p.notes) ? p.notes : [];
  return {
    pageKey: p.pageKey,
    tag: p.tag,
    url: p.url || p.pageKey,
    title: p.title || "",
    round: Number(p.round) || 1,
    open: notes.filter((n) => n.status === "open").length,
    addressed: notes.filter((n) => n.status === "addressed").length,
    resolved: notes.filter((n) => n.status === "resolved").length,
    archivedRounds: Array.isArray(p.archive) ? p.archive.length : 0,
    updatedAt: p.updatedAt || null,
    lastSeenAt: p.lastSeenAt || p.updatedAt || null,
    revision: Number(p.revision) || 0
  };
}

function readJsonBody(req, maxBytes = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      if (total > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8").trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function buildAgentNote(item, num, now) {
  const text = String(item?.text || "").trim();
  if (!text) throw new Error("Each note must have non-empty 'text'.");
  const author = item?.author === "human" ? "human" : "agent";
  const status = item?.status === "addressed" ? "addressed" : "open";
  const rx = typeof item?.relPos?.rx === "number" ? Math.min(1, Math.max(0, item.relPos.rx)) : 0.88;
  const ry = typeof item?.relPos?.ry === "number" ? Math.min(1, Math.max(0, item.relPos.ry)) : 0.5;
  const messages = [{ author, text, at: now }];
  const reply = typeof item?.reply === "string" ? item.reply.trim() : "";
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

/**
 * Create an in-process Hub server bound strictly to 127.0.0.1.
 */
export function createHubServer({ dataDir = null } = {}) {
  const rootDir = getHubDataDir(dataDir);
  const snapshotsDir = path.join(rootDir, "snapshots");
  const statePath = path.join(rootDir, "pages.json");
  fs.mkdirSync(snapshotsDir, { recursive: true });

  /** @type {Map<string, any>} */
  const pages = new Map();
  /** @type {Set<{ res: http.ServerResponse, pageKey: string | null }>} */
  const sseClients = new Set();

  function loadPersistedState() {
    try {
      if (!fs.existsSync(statePath)) return;
      const parsed = JSON.parse(fs.readFileSync(statePath, "utf8"));
      if (parsed && typeof parsed === "object" && Array.isArray(parsed.pages)) {
        for (const p of parsed.pages) {
          if (!p?.pageKey) continue;
          pages.set(p.pageKey, {
            ...p,
            notes: Array.isArray(p.notes) ? p.notes.map(normalizeNote) : [],
            archive: Array.isArray(p.archive) ? p.archive : [],
            revision: Number(p.revision) || 1
          });
        }
      }
    } catch {
      // start fresh on corrupt cache
    }
  }

  let persistTimer = null;
  function schedulePersist() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(persistNow, 120);
    if (persistTimer.unref) persistTimer.unref();
  }

  function persistNow() {
    try {
      fs.mkdirSync(rootDir, { recursive: true });
      const serializable = [...pages.values()].map((p) => ({
        ...p,
        notes: (p.notes || []).map((n) => {
          if (!n?.snapshot) return n;
          const copy = { ...n };
          delete copy.snapshot;
          return copy;
        })
      }));
      fs.writeFileSync(statePath, JSON.stringify({ version: 1, pages: serializable }, null, 2) + "\n", "utf8");
    } catch {
      // ignore disk write issues
    }
  }

  function allocateTag(pageKey, urlStr) {
    const existing = pages.get(pageKey);
    if (existing?.tag) return existing.tag;
    const base = makeBasePageTag(pageKey, urlStr);
    const used = new Set([...pages.values()].map((p) => p.tag));
    if (!used.has(base)) return base;
    let i = 2;
    while (used.has(`${base}-${i}`)) i += 1;
    return `${base}-${i}`;
  }

  function saveNoteSnapshots(tag, notes) {
    for (const n of notes || []) {
      if (!n || typeof n.snapshot !== "string") continue;
      const m = SNAPSHOT_DATA_URL_RE.exec(n.snapshot.trim());
      if (!m) continue;
      const ext = m[1].toLowerCase() === "jpeg" ? "jpg" : m[1].toLowerCase();
      const prefix = n.author === "agent" ? "a" : "c";
      const fileName = `${tag}-${prefix}${n.num}.${ext}`;
      const absPath = path.join(snapshotsDir, fileName);
      try {
        fs.writeFileSync(absPath, Buffer.from(m[2], "base64"));
        n.snapshotPath = absPath;
      } catch {
        // ignore snapshot write failure
      }
    }
  }

  function resolvePage(query) {
    if (!query || typeof query !== "string") return null;
    const cleaned = query.trim();
    if (!cleaned) return null;
    if (pages.has(cleaned)) return pages.get(cleaned);
    const noHash = cleaned.replace(/^#/, "").toLowerCase();
    for (const p of pages.values()) {
      if ((p.tag || "").toLowerCase() === noHash) return p;
    }
    for (const p of pages.values()) {
      if ((p.url || "") === cleaned) return p;
    }
    const lower = cleaned.toLowerCase();
    const matches = [...pages.values()].filter(
      (p) =>
        (p.pageKey || "").toLowerCase().includes(lower) ||
        (p.url || "").toLowerCase().includes(lower) ||
        (p.title || "").toLowerCase().includes(lower)
    );
    if (matches.length === 1) return matches[0];
    return null;
  }

  function broadcast(eventName, payload) {
    const dataStr = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of sseClients) {
      if (client.pageKey && payload.pageKey && client.pageKey !== payload.pageKey) {
        continue;
      }
      try {
        client.res.write(dataStr);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  function stripBase64ForAgent(page) {
    return {
      ...page,
      notes: (page.notes || []).map((n) => {
        if (!n?.snapshot) return n;
        const copy = { ...n };
        delete copy.snapshot;
        return copy;
      })
    };
  }

  function upsertPage(body) {
    const pageKey = String(body?.pageKey || "").trim();
    if (!pageKey) throw new Error("Missing pageKey.");
    const now = new Date().toISOString();
    const prev = pages.get(pageKey);
    const tag = allocateTag(pageKey, body.url || prev?.url || pageKey);
    const incomingNotes = Array.isArray(body.notes) ? body.notes.map(normalizeNote) : prev?.notes || [];

    // Preserve previously extracted snapshotPath if browser didn't resend base64
    if (prev?.notes) {
      const prevById = new Map(prev.notes.map((n) => [n.id, n]));
      for (const n of incomingNotes) {
        const old = prevById.get(n.id);
        if (old?.snapshotPath && !n.snapshotPath) n.snapshotPath = old.snapshotPath;
      }
    }
    saveNoteSnapshots(tag, incomingNotes);

    const next = {
      pageKey,
      tag,
      url: String(body.url || prev?.url || pageKey),
      title: String(body.title ?? prev?.title ?? ""),
      round: Number(body.round) || prev?.round || 1,
      notes: incomingNotes,
      archive: Array.isArray(body.archive) ? body.archive : prev?.archive || [],
      updatedAt: now,
      lastSeenAt: now,
      revision: (prev?.revision || 0) + 1
    };
    pages.set(pageKey, next);
    schedulePersist();

    broadcast("page_updated", {
      source: body.source || "browser",
      pageKey: next.pageKey,
      tag: next.tag,
      revision: next.revision,
      page: stripBase64ForAgent(next)
    });
    return next;
  }

  function applyReply(body) {
    const page = resolvePage(body.page || body.pageKey || body.tag);
    if (!page) throw new Error(`Live page not found: ${body.page || body.pageKey || body.tag}`);

    const items = Array.isArray(body.replies) && body.replies.length > 0
      ? body.replies
      : body.note !== undefined && body.note !== null
        ? [{ note: body.note, reply: body.reply, status: body.status }]
        : [];
    if (items.length === 0) throw new Error("Provide 'note' and 'reply', or 'replies'.");

    const now = new Date().toISOString();
    const updated = [];
    const missing = [];

    for (const item of items) {
      const target = findNote(page.notes, item.note);
      if (!target) {
        missing.push(String(item.note));
        continue;
      }
      const nextStatus = item.status || "addressed";
      if (!["open", "addressed", "resolved"].includes(nextStatus)) {
        throw new Error(`Invalid status "${nextStatus}".`);
      }
      const cleanReply = typeof item.reply === "string" ? item.reply.trim() : "";
      if (cleanReply) {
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
      updated.push({
        num: target.num,
        id: target.id,
        label: `${target.author === "agent" ? "A" : "C"}${target.num}`,
        status: target.status,
        reply: target.reply
      });
    }

    if (updated.length === 0) {
      throw new Error(`No matching notes found on #${page.tag} (missing: ${missing.join(", ")}).`);
    }

    page.updatedAt = now;
    page.revision = (page.revision || 0) + 1;
    schedulePersist();

    broadcast("page_updated", {
      source: "agent",
      kind: "reply",
      pageKey: page.pageKey,
      tag: page.tag,
      revision: page.revision,
      updatedIds: updated.map((u) => u.id),
      page: stripBase64ForAgent(page)
    });

    return { ok: true, pageKey: page.pageKey, tag: page.tag, round: page.round, updated, missing };
  }

  function applyAddNotes(body) {
    const page = resolvePage(body.page || body.pageKey || body.tag);
    if (!page) throw new Error(`Live page not found: ${body.page || body.pageKey || body.tag}`);

    const items = Array.isArray(body.notes) && body.notes.length > 0
      ? body.notes
      : typeof body.text === "string" && body.text.trim()
        ? [body]
        : [];
    if (items.length === 0) throw new Error("Provide 'text' or 'notes'.");

    let nextNum = 0;
    for (const n of page.notes) nextNum = Math.max(nextNum, Number(n.num) || 0);
    const now = new Date().toISOString();
    const added = [];
    for (const item of items) {
      nextNum += 1;
      const created = buildAgentNote(item, nextNum, now);
      page.notes.push(created);
      added.push({
        id: created.id,
        label: `${created.author === "agent" ? "A" : "C"}${created.num}`,
        num: created.num,
        author: created.author,
        selector: created.anchor.selector,
        elementText: created.anchor.text,
        text: created.text
      });
    }

    page.updatedAt = now;
    page.revision = (page.revision || 0) + 1;
    schedulePersist();

    broadcast("page_updated", {
      source: "agent",
      kind: "add",
      pageKey: page.pageKey,
      tag: page.tag,
      revision: page.revision,
      updatedIds: added.map((a) => a.id),
      page: stripBase64ForAgent(page)
    });

    return { ok: true, pageKey: page.pageKey, tag: page.tag, round: page.round, added };
  }

  function applyResolve(body) {
    const page = resolvePage(body.page || body.pageKey || body.tag);
    if (!page) throw new Error(`Live page not found: ${body.page || body.pageKey || body.tag}`);

    const action = body.action || (body.note !== undefined ? "resolve" : "list_archive");
    if (action === "list_archive") {
      return {
        ok: true,
        pageKey: page.pageKey,
        tag: page.tag,
        currentRound: page.round,
        archivedRounds: page.archive.length,
        archive: page.archive
      };
    }

    const now = new Date().toISOString();
    let changedIds = [];
    let extra = {};

    if (action === "resolve_addressed") {
      let count = 0;
      for (const n of page.notes) {
        if (n.status === "addressed") {
          n.status = "resolved";
          n.resolvedAt = now;
          n.updatedAt = now;
          changedIds.push(n.id);
          count += 1;
        }
      }
      extra = { resolvedCount: count };
    } else if (action === "archive") {
      if (page.notes.length === 0) {
        return { ok: true, pageKey: page.pageKey, tag: page.tag, message: "No notes to archive.", round: page.round };
      }
      const archivedRound = page.round;
      const archivedCount = page.notes.length;
      page.archive.unshift({ round: archivedRound, archivedAt: now, notes: page.notes });
      page.round += 1;
      page.notes = [];
      extra = { archivedRound, archivedCount, nextRound: page.round };
    } else {
      const target = findNote(page.notes, body.note);
      if (!target) throw new Error(`Note "${body.note}" not found on #${page.tag}.`);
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
      changedIds = [target.id];
      extra = { note: `${target.author === "agent" ? "A" : "C"}${target.num}`, status: target.status };
    }

    page.updatedAt = now;
    page.revision = (page.revision || 0) + 1;
    schedulePersist();

    broadcast("page_updated", {
      source: "agent",
      kind: "resolve",
      pageKey: page.pageKey,
      tag: page.tag,
      revision: page.revision,
      updatedIds: changedIds,
      page: stripBase64ForAgent(page)
    });

    return { ok: true, pageKey: page.pageKey, tag: page.tag, ...extra };
  }

  loadPersistedState();

  const heartbeat = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.res.write(": ping\n\n");
      } catch {
        sseClients.delete(client);
      }
    }
  }, 20000);
  if (heartbeat.unref) heartbeat.unref();

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin || "";
    if (!isAllowedOrigin(origin)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "Forbidden origin" }));
      return;
    }

    const corsHeaders = {
      ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
      "Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    };

    if (req.method === "OPTIONS") {
      res.writeHead(204, corsHeaders);
      res.end();
      return;
    }

    const parsed = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = parsed.pathname;

    const sendJson = (status, obj) => {
      res.writeHead(status, { ...corsHeaders, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(obj));
    };

    try {
      if (req.method === "GET" && pathname === "/health") {
        sendJson(200, { ok: true, service: "blot-hub", version: "0.2.0", pages: pages.size });
        return;
      }

      if (req.method === "GET" && pathname === "/api/pages") {
        const list = [...pages.values()]
          .map(summarizePage)
          .sort((a, b) => String(b.lastSeenAt || "").localeCompare(String(a.lastSeenAt || "")));
        sendJson(200, { ok: true, pages: list });
        return;
      }

      if (req.method === "GET" && pathname === "/api/page") {
        const key = parsed.searchParams.get("key") || parsed.searchParams.get("page") || parsed.searchParams.get("tag") || "";
        const page = resolvePage(key);
        if (!page) {
          sendJson(404, { ok: false, error: "Page not found" });
          return;
        }
        sendJson(200, { ok: true, page: stripBase64ForAgent(page) });
        return;
      }

      if (req.method === "PUT" && pathname === "/api/page") {
        const body = await readJsonBody(req);
        const saved = upsertPage(body);
        sendJson(200, { ok: true, tag: saved.tag, pageKey: saved.pageKey, revision: saved.revision });
        return;
      }

      if (req.method === "POST" && pathname === "/api/reply") {
        const body = await readJsonBody(req);
        sendJson(200, applyReply(body));
        return;
      }

      if (req.method === "POST" && pathname === "/api/add-note") {
        const body = await readJsonBody(req);
        sendJson(200, applyAddNotes(body));
        return;
      }

      if (req.method === "POST" && pathname === "/api/resolve") {
        const body = await readJsonBody(req);
        sendJson(200, applyResolve(body));
        return;
      }

      if (req.method === "GET" && pathname === "/api/events") {
        const filterKey = parsed.searchParams.get("pageKey") || null;
        res.writeHead(200, {
          ...corsHeaders,
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          Connection: "keep-alive"
        });
        res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, service: "blot-hub" })}\n\n`);
        const client = { res, pageKey: filterKey };
        sseClients.add(client);
        req.on("close", () => sseClients.delete(client));
        return;
      }

      sendJson(404, { ok: false, error: "Not found" });
    } catch (err) {
      sendJson(400, { ok: false, error: err?.message || String(err) });
    }
  });

  server.on("close", () => {
    clearInterval(heartbeat);
    clearTimeout(persistTimer);
    persistNow();
    for (const c of sseClients) {
      try {
        c.res.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
  });

  return server;
}

/**
 * Ensures the localhost Hub is running (hosts it in-process if port is free,
 * or connects as a client to an already-running hub hosted by another MCP session).
 */
export function createHubClient({ port = DEFAULT_HUB_PORT, dataDir = null, hostIfFree = true } = {}) {
  const baseUrl = `http://127.0.0.1:${port}`;
  let ownedServer = null;

  async function checkHealth() {
    try {
      const res = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(800) });
      if (!res.ok) return false;
      const data = await res.json();
      return data?.ok === true && data?.service === "blot-hub";
    } catch {
      return false;
    }
  }

  async function ensureRunning() {
    if (ownedServer && ownedServer.listening) return true;
    if (await checkHealth()) return true;
    if (!hostIfFree) return false;

    const srv = createHubServer({ dataDir });
    const started = await new Promise((resolve) => {
      srv.once("error", () => resolve(false));
      srv.listen(port, "127.0.0.1", () => resolve(true));
    });
    if (started) {
      ownedServer = srv;
      if (srv.unref) srv.unref();
      return true;
    }
    return checkHealth();
  }

  async function requestJson(method, urlPath, body = null) {
    const up = await ensureRunning();
    if (!up) return null;
    try {
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(5000)
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return { ok: false, status: res.status, error: data?.error || `HTTP ${res.status}` };
      }
      return data;
    } catch {
      // Self-heal once if hub owner exited
      if (!ownedServer && hostIfFree) {
        const recovered = await ensureRunning();
        if (recovered) {
          try {
            const res = await fetch(`${baseUrl}${urlPath}`, {
              method,
              headers: body ? { "Content-Type": "application/json" } : undefined,
              body: body ? JSON.stringify(body) : undefined,
              signal: AbortSignal.timeout(5000)
            });
            return await res.json().catch(() => null);
          } catch {
            return null;
          }
        }
      }
      return null;
    }
  }

  async function waitForBrowserUpdate({ pageKey = null, timeoutMs = 60000 } = {}) {
    const up = await ensureRunning();
    if (!up) throw new Error("Blot live hub is not reachable.");
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    const qs = pageKey ? `?pageKey=${encodeURIComponent(pageKey)}` : "";
    try {
      const res = await fetch(`${baseUrl}/api/events${qs}`, { signal: ac.signal });
      if (!res.ok || !res.body) throw new Error("Failed to connect to hub event stream.");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let currentEvent = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) !== -1) {
          const line = buf.slice(0, nl).replace(/\r$/, "");
          buf = buf.slice(nl + 1);
          if (line.startsWith("event:")) {
            currentEvent = line.slice(6).trim();
          } else if (line.startsWith("data:")) {
            const raw = line.slice(5).trim();
            if (currentEvent === "page_updated" && raw) {
              const parsed = JSON.parse(raw);
              if (parsed.source === "browser") {
                return { timedOut: false, event: parsed };
              }
            }
          } else if (line === "") {
            currentEvent = "";
          }
        }
      }
      return { timedOut: true, event: null };
    } catch (err) {
      if (err?.name === "AbortError") return { timedOut: true, event: null };
      throw err;
    } finally {
      clearTimeout(timer);
      ac.abort();
    }
  }

  function close() {
    if (ownedServer) {
      ownedServer.closeAllConnections?.();
      ownedServer.close();
      ownedServer = null;
    }
  }

  return {
    port,
    baseUrl,
    ensureRunning,
    listPages: () => requestJson("GET", "/api/pages"),
    getPage: (key) => requestJson("GET", `/api/page?key=${encodeURIComponent(key)}`),
    upsertPage: (payload) => requestJson("PUT", "/api/page", payload),
    reply: (payload) => requestJson("POST", "/api/reply", payload),
    addNotes: (payload) => requestJson("POST", "/api/add-note", payload),
    resolve: (payload) => requestJson("POST", "/api/resolve", payload),
    waitForBrowserUpdate,
    close
  };
}
