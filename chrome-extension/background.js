/**
 * MV3 Service Worker for Blot Chrome Extension.
 *
 * - Clicking the toolbar icon injects overlay.js on first use and toggles it ON/OFF thereafter.
 * - Handles stateless 1-link share handoff from https://cushmachine.github.io/blot/s*
 *   by staging notes in chrome.storage.local, navigating to the target URL, and pulsing
 *   an Acid Lime "+N" badge so one click (or Option+Shift+C) drops all pins live.
 */

const SHARE_PAGE_PATTERN = "https://cushmachine.github.io/blot/s*";
const PENDING_TABS_KEY = "blot:pending-share-tabs";
const pendingShareTabs = new Map();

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
  if (msg?.type === "BLOT_CAPTURE_TAB") {
    const winId = sender.tab?.windowId;
    chrome.tabs
      .captureVisibleTab(winId, { format: "png" })
      .then((dataUrl) => sendResponse({ ok: true, dataUrl }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || "Capture failed" }));
    return true;
  }

  if (msg?.type !== "BLOT_OPEN_SHARED") return;

  (async () => {
    const payload = msg.payload || {};
    const tabId = sender.tab?.id;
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

    const pageKey = `${parsed.origin}${parsed.pathname}`;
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
    chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  clearPendingTab(tabId).catch(() => {});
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
