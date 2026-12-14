/**
 * MV3 Service Worker for Blot Chrome Extension.
 * Clicking the toolbar icon injects overlay.js on first use and toggles it ON/OFF thereafter.
 */

async function setTabBadge(tabId, enabled) {
  await chrome.action.setBadgeText({ tabId, text: enabled ? "ON" : "" });
  if (enabled) {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: "#0ea5e9" });
    if (chrome.action.setBadgeTextColor) {
      await chrome.action.setBadgeTextColor({ tabId, color: "#ffffff" });
    }
  }
}

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id) return;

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

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading") {
    chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
  }
});
