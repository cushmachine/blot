/**
 * MV3 Service Worker for Blot Chrome Extension.
 *
 * - Clicking the toolbar icon injects overlay.js on first use and toggles it ON/OFF thereafter.
 * - Connects to the local Blot MCP Hub (http://127.0.0.1:4319) over HTTP + SSE so
 *   notes, multi-turn threads, and Electric Violet A1 pins sync in real time with AI agents.
 * - Handles cropped visible-tab captures (BLOT_CAPTURE_TAB) for ephemeral popovers & regions.
 * - Handles stateless 1-link share handoff from https://cushmachine.github.io/blot/s*.
 */

const SHARE_PAGE_PATTERN = "https://cushmachine.github.io/blot/s*";
const PENDING_TABS_KEY = "blot:pending-share-tabs";
const HUB_BASE = "http://127.0.0.1:4319";

const pendingShareTabs = new Map();
/** @type {Map<number, string>} tabId -> pageKey */
const activeBlotTabs = new Map();

let sseRunning = false;
let sseAbort = null;
let hubConnected = false;
let reconnectTimer = null;
let reconnectDelayMs = 2000;

function notifyTabsHubStatus(connected) {
  if (hubConnected === connected) return;
  hubConnected = connected;
  for (const tabId of activeBlotTabs.keys()) {
    chrome.tabs.sendMessage(tabId, { type: "BLOT_HUB_STATUS", connected }).catch(() => {
      activeBlotTabs.delete(tabId);
    });
  }
}

function forwardHubEvent(payload) {
  if (!payload || !payload.pageKey) return;
  for (const [tabId, trackedKey] of activeBlotTabs.entries()) {
    if (trackedKey && trackedKey !== payload.pageKey) continue;
    chrome.tabs.sendMessage(tabId, { type: "BLOT_HUB_EVENT", event: payload }).catch(() => {
      activeBlotTabs.delete(tabId);
    });
  }
}

function scheduleReconnect() {
  if (reconnectTimer || activeBlotTabs.size === 0) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (activeBlotTabs.size > 0) startHubStream();
  }, reconnectDelayMs);
  reconnectDelayMs = Math.min(10000, Math.round(reconnectDelayMs * 1.5));
}

async function startHubStream() {
  if (sseRunning || activeBlotTabs.size === 0) return;
  sseRunning = true;
  sseAbort = new AbortController();

  try {
    const res = await fetch(`${HUB_BASE}/api/events`, {
      signal: sseAbort.signal,
      cache: "no-store"
    });
    if (!res.ok || !res.body) {
      throw new Error(`Hub SSE status ${res.status}`);
    }

    reconnectDelayMs = 2000;
    notifyTabsHubStatus(true);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let eventName = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) !== -1) {
        const line = buf.slice(0, nl).replace(/\r$/, "");
        buf = buf.slice(nl + 1);
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          const raw = line.slice(5).trim();
          if (eventName === "page_updated" && raw) {
            try {
              const parsed = JSON.parse(raw);
              if (parsed.source === "agent") {
                forwardHubEvent(parsed);
              }
            } catch {
              // ignore malformed event
            }
          }
        } else if (line === "") {
          eventName = "";
        }
      }
    }
  } catch {
    // Hub not running or disconnected
  } finally {
    sseRunning = false;
    sseAbort = null;
    notifyTabsHubStatus(false);
    if (activeBlotTabs.size > 0) scheduleReconnect();
  }
}

function stopHubStreamIfIdle() {
  if (activeBlotTabs.size > 0) return;
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  if (sseAbort) {
    sseAbort.abort();
    sseAbort = null;
  }
}

async function hubFetchJson(method, path, body = null) {
  try {
    const res = await fetch(`${HUB_BASE}${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store"
    });
    const data = await res.json().catch(() => null);
    return { reachable: true, ok: res.ok, status: res.status, data };
  } catch {
    return { reachable: false, ok: false, status: 0, data: null };
  }
}

async function savePendingTab(tabId, info) {
  pendingShareTabs.set(tabId, info);
  if (chrome.storage?.session) {
    try {
      const res = await chrome.storage.session.get(PENDING_TABS_KEY);
      const map = res?.[PENDING_TABS_KEY] || {};
      map[String(tabId)] = info;
      await chrome.storage.session.set({ [PENDING_TABS_KEY]: map });
    } catch {
      // ignore
    }
  }
}

async function getPendingTab(tabId) {
  if (pendingShareTabs.has(tabId)) return pendingShareTabs.get(tabId);
  if (chrome.storage?.session) {
    try {
      const res = await chrome.storage.session.get(PENDING_TABS_KEY);
      const info = res?.[PENDING_TABS_KEY]?.[String(tabId)] || null;
      if (info) pendingShareTabs.set(tabId, info);
      return info;
    } catch {
      return null;
    }
  }
  return null;
}

async function clearPendingTab(tabId) {
  pendingShareTabs.delete(tabId);
  if (chrome.storage?.session) {
    try {
      const res = await chrome.storage.session.get(PENDING_TABS_KEY);
      const map = res?.[PENDING_TABS_KEY] || {};
      delete map[String(tabId)];
      await chrome.storage.session.set({ [PENDING_TABS_KEY]: map });
    } catch {
      // ignore
    }
  }
}

async function setTabBadge(tabId, enabled) {
  await chrome.action.setBadgeText({ tabId, text: enabled ? "ON" : "" });
  if (enabled) {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: "#0ea5e9" });
    if (chrome.action.setBadgeTextColor) {
      await chrome.action.setBadgeTextColor({ tabId, color: "#ffffff" });
    }
  }
}

async function setPendingShareBadge(tabId, count) {
  const label = count > 0 ? `+${Math.min(count, 99)}` : "NEW";
  await chrome.action.setBadgeText({ tabId, text: label });
  await chrome.action.setBadgeBackgroundColor({ tabId, color: "#a3e635" });
  if (chrome.action.setBadgeTextColor) {
    await chrome.action.setBadgeTextColor({ tabId, color: "#0f172a" });
  }
  await chrome.action.setTitle({
    tabId,
    title: `Blot — Click to drop ${count} shared ${count === 1 ? "pin" : "pins"} on this page (Option+Shift+C)`
  });
}

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id) return;
  await clearPendingTab(tab.id);
  await chrome.action
    .setTitle({ tabId: tab.id, title: "Toggle Blot (Option+Shift+C / Alt+Shift+C)" })
    .catch(() => {});

  try {
    const res = await chrome.tabs.sendMessage(tab.id, { type: "BLOT_TOGGLE" });
    if (typeof res?.enabled === "boolean") {
      await setTabBadge(tab.id, res.enabled);
      if (!res.enabled) {
        activeBlotTabs.delete(tab.id);
        stopHubStreamIfIdle();
      }
      return;
    }
  } catch {
    // Not injected yet — fall through to executeScript
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["overlay.js"]
    });
    await setTabBadge(tab.id, true);
  } catch (err) {
    console.warn("Blot cannot run on this page:", err?.message || err);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tabId = sender.tab?.id;

  if (msg?.type === "BLOT_CAPTURE_TAB") {
    const winId = sender.tab?.windowId;
    chrome.tabs
      .captureVisibleTab(winId, { format: "png" })
      .then((dataUrl) => sendResponse({ ok: true, dataUrl }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || "Capture failed" }));
    return true;
  }

  if (msg?.type === "BLOT_HUB_SYNC") {
    (async () => {
      const payload = msg.payload || {};
      if (tabId && payload.pageKey) {
        activeBlotTabs.set(tabId, payload.pageKey);
      }
      const res = await hubFetchJson("PUT", "/api/page", { ...payload, source: "browser" });
      if (res.reachable && res.ok) {
        notifyTabsHubStatus(true);
        startHubStream();
        sendResponse({
          connected: true,
          tag: res.data?.tag || "",
          revision: res.data?.revision || 0
        });
      } else {
        notifyTabsHubStatus(false);
        startHubStream();
        sendResponse({ connected: false });
      }
    })();
    return true;
  }

  if (msg?.type === "BLOT_HUB_PULL") {
    (async () => {
      const pageKey = String(msg.pageKey || "");
      if (tabId && pageKey) {
        activeBlotTabs.set(tabId, pageKey);
      }
      const health = await hubFetchJson("GET", "/health");
      if (!health.reachable || !health.ok || health.data?.service !== "blot-hub") {
        notifyTabsHubStatus(false);
        startHubStream();
        sendResponse({ connected: false, page: null });
        return;
      }
      notifyTabsHubStatus(true);
      startHubStream();
      const pageRes = pageKey
        ? await hubFetchJson("GET", `/api/page?key=${encodeURIComponent(pageKey)}`)
        : { ok: false, data: null };
      sendResponse({
        connected: true,
        page: pageRes.ok ? pageRes.data?.page || null : null
      });
    })();
    return true;
  }

  if (msg?.type === "BLOT_HUB_UNREGISTER") {
    if (tabId) {
      activeBlotTabs.delete(tabId);
      stopHubStreamIfIdle();
    }
    sendResponse({ ok: true });
    return;
  }

  if (msg?.type !== "BLOT_OPEN_SHARED") return;

  (async () => {
    const payload = msg.payload || {};
    let parsed;
    try {
      parsed = new URL(payload.url);
    } catch {
      sendResponse({ ok: false });
      return;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      sendResponse({ ok: false });
      return;
    }

    const hashRoute = /^#!?\/.*/.test(parsed.hash || "") ? parsed.hash : "";
    const pageKey = `${parsed.origin}${parsed.pathname}${hashRoute}`;
    const notes = Array.isArray(payload.notes) ? payload.notes : [];
    const shareRecord = {
      url: parsed.href,
      pageKey,
      round: Number(payload.round) || 1,
      notes,
      sharedAt: new Date().toISOString()
    };

    await chrome.storage.local.set({ [`blot:share:${pageKey}`]: shareRecord });

    if (tabId) {
      await savePendingTab(tabId, { pageKey, count: notes.length });
      await chrome.tabs.update(tabId, { url: parsed.href });
    } else {
      const created = await chrome.tabs.create({ url: parsed.href });
      if (created?.id) {
        await savePendingTab(created.id, { pageKey, count: notes.length });
      }
    }
    sendResponse({ ok: true });
  })().catch(() => sendResponse({ ok: false }));

  return true;
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  const pending = await getPendingTab(tabId);
  if (pending) {
    if (changeInfo.status === "complete") {
      await setPendingShareBadge(tabId, pending.count).catch(() => {});
    }
    return;
  }
  if (changeInfo.status === "loading") {
    activeBlotTabs.delete(tabId);
    stopHubStreamIfIdle();
    chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  clearPendingTab(tabId).catch(() => {});
  activeBlotTabs.delete(tabId);
  stopHubStreamIfIdle();
});

// Immediately activate share-bridge on any already-open Blot share tabs right after install
chrome.runtime.onInstalled.addListener(async () => {
  try {
    const tabs = await chrome.tabs.query({ url: SHARE_PAGE_PATTERN });
    for (const tab of tabs) {
      if (!tab.id) continue;
      await chrome.scripting
        .executeScript({ target: { tabId: tab.id }, files: ["share-bridge.js"] })
        .catch(() => {});
    }
  } catch {
    // ignore
  }
});
