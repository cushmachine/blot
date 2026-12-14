/**
 * Tiny bridge injected ONLY on Blot's static share landing page
 * (https://cushmachine.github.io/blot/s*).
 *
 * Announces that Blot is installed and relays "Open on page" requests
 * to the MV3 service worker so shared pins hydrate seamlessly on the target URL.
 */
(function () {
  if (window.__blotShareBridgeLoaded) return;
  window.__blotShareBridgeLoaded = true;

  document.documentElement.dataset.blotInstalled = "true";
  window.dispatchEvent(new CustomEvent("blot:extension-ready"));

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || msg.type !== "BLOT_OPEN_SHARED" || !msg.payload) return;

    const { url, pageKey, round, notes } = msg.payload;
    if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return;
    if (!Array.isArray(notes)) return;

    chrome.runtime.sendMessage(
      {
        type: "BLOT_OPEN_SHARED",
        payload: { url, pageKey, round, notes }
      },
      (resp) => {
        window.postMessage(
          { type: "BLOT_OPEN_SHARED_ACK", ok: Boolean(resp?.ok) },
          window.location.origin
        );
      }
    );
  });
})();
