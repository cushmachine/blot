/**
 * Blot — Floating C-Bubble Page & AI-Review Annotator Overlay
 *
 * Self-contained Shadow-DOM overlay (zero dependencies, zero CSS leakage).
 * Works seamlessly across 3 persistence modes:
 *   1. Local Server (serve.mjs)          -> auto-saves sidecar .notes.json & .notes.md
 *   2. Linked Folder (File System API)   -> zero-terminal folder sync in Chrome Extension
 *   3. Browser Storage (chrome.storage / localStorage) -> instant zero-setup + Copy / Paste replies
 *
 * Shortcuts:
 *   C          Toggle pin mode
 *   H          Hide / show all bubbles
 *   Enter      Save & collapse active note (Shift+Enter for newline)
 *   Esc        Save & collapse active note (or exit pin mode / close drawer)
 */
(function () {
  if (window.__blotLoaded) {
    window.__blotToggle?.();
    return;
  }
  window.__blotLoaded = true;

  const currentScript =
    document.currentScript ||
    document.querySelector("script[data-blot-file]");
  const targetFile = currentScript?.getAttribute("data-blot-file") || "";
  const isServerBacked = Boolean(targetFile);
  const hasChromeStorage =
    typeof chrome !== "undefined" && Boolean(chrome.storage?.local);
  const supportsFolderPicker =
    !isServerBacked && typeof window.showDirectoryPicker === "function";

  function getHashRoute() {
    const h = String(location.hash || "");
    return /^#!?\/.*/.test(h) ? h : "";
  }

  function getPageKey() {
    if (targetFile) return targetFile;
    if (location.protocol === "file:") return location.pathname + getHashRoute();
    return `${location.origin}${location.pathname}${getHashRoute()}`;
  }

  function getSidecarBaseName() {
    const hashRoute = getHashRoute();
    if (targetFile) {
      const name = targetFile.split("/").pop() || "page";
      return name.replace(/\.html?$/i, "");
    }
    if (location.protocol === "file:") {
      const parts = decodeURIComponent(location.pathname).split("/").filter(Boolean);
      const file = (parts.pop() || "page").replace(/\.html?$/i, "") || "page";
      const parent = parts.pop() || "";
      const combined = `${parent ? `${parent}-${file}` : file}${hashRoute}`;
      return combined.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "page";
    }
    const raw = `${location.host}${location.pathname}${hashRoute}`
      .replace(/^\/+|\/+$/g, "")
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");
    return raw || "page";
  }

  let pageKey = "";
  let storageKey = "";
  let shareStorageKey = "";
  let sidecarBase = "";
  const presetStorageKey = "blot:preset";
  const SHARE_BASE_URL = "https://cushmachine.github.io/blot/s";

  function refreshPageIdentity() {
    pageKey = getPageKey();
    storageKey = `blot:${pageKey}`;
    shareStorageKey = `blot:share:${pageKey}`;
    sidecarBase = getSidecarBaseName();
  }
  refreshPageIdentity();

  const COLOR_PRESETS = {
    lime: {
      label: "Acid Lime",
      bg: "#a3e635",
      hover: "#84cc16",
      ink: "#0f172a",
      ring: "#84cc16",
      tint: "rgba(163, 230, 53, 0.16)"
    },
    amber: {
      label: "Amber",
      bg: "#fbbf24",
      hover: "#f59e0b",
      ink: "#0f172a",
      ring: "#f59e0b",
      tint: "rgba(251, 191, 36, 0.16)"
    },
    vermilion: {
      label: "Vermilion",
      bg: "#fb7185",
      hover: "#f43f5e",
      ink: "#ffffff",
      ring: "#f43f5e",
      tint: "rgba(244, 63, 94, 0.15)"
    },
    cobalt: {
      label: "Cobalt",
      bg: "#6366f1",
      hover: "#4f46e5",
      ink: "#ffffff",
      ring: "#6366f1",
      tint: "rgba(99, 102, 241, 0.15)"
    }
  };
  const PRESET_ORDER = ["lime", "amber", "vermilion", "cobalt"];

  // Crisp 14x14 inline SVG icons
  const ICONS = {
    check: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5L6.5 11.5L12.8 4.8"/></svg>`,
    trash: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.8 4.2h10.4M6.2 4.2V2.9c0-.4.3-.7.7-.7h2.2c.4 0 .7.3.7.7v1.3M4.4 4.2l.6 8.5c0 .5.4.9.9.9h4.2c.5 0 .9-.4.9-.9l.6-8.5"/></svg>`,
    close: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6"/></svg>`,
    copy: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><rect x="5.4" y="5.4" width="7.8" height="7.8" rx="1.5"/><path d="M3.8 10.6h-.6c-.8 0-1.4-.6-1.4-1.4V3.4C1.8 2.6 2.4 2 3.2 2h5.8c.8 0 1.4.6 1.4 1.4v.6"/></svg>`,
    share: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="M6.6 9.4l2.8-2.8"/><path d="M8.9 10.8l-1.5 1.5a2.4 2.4 0 0 1-3.4-3.4l1.5-1.5"/><path d="M7.1 5.2l1.5-1.5a2.4 2.4 0 0 1 3.4 3.4l-1.5 1.5"/></svg>`,
    paste: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="M8 9.8V2.6M5.2 5.4L8 2.6l2.8 2.8"/><path d="M3 11.4v1.2c0 .6.5 1 1 1h8c.5 0 1-.4 1-1v-1.2"/></svg>`,
    download: `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.6v7.2M5.2 7L8 9.8 10.8 7"/><path d="M3 11.4v1.2c0 .6.5 1 1 1h8c.5 0 1-.4 1-1v-1.2"/></svg>`,
    archive: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2.6" width="12" height="3" rx="1"/><path d="M3.2 5.6v6.8c0 .6.4 1 1 1h7.6c.6 0 1-.4 1-1V5.6M6.5 8.8h3"/></svg>`,
    reopen: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 7.8a4.8 4.8 0 1 1 1.4 3.4"/><path d="M3.2 4.6v3.2h3.2"/></svg>`,
    folder: `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4.4c0-.7.5-1.2 1.2-1.2h3.2l1.4 1.5h5c.7 0 1.2.5 1.2 1.2v5.7c0 .7-.5 1.2-1.2 1.2H3.2c-.7 0-1.2-.5-1.2-1.2V4.4z"/></svg>`,
    more: `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><circle cx="3.5" cy="8" r="1.25"/><circle cx="8" cy="8" r="1.25"/><circle cx="12.5" cy="8" r="1.25"/></svg>`
  };

  const state = {
    enabled: true,
    round: 1,
    notes: [],
    archive: [],
    pinMode: false,
    hidden: false,
    drawerOpen: false,
    menuOpen: false,
    showResolved: false,
    showArchive: false,
    showPasteBox: false,
    showMcpSetup: false,
    mcpTab: "agent",
    activeNoteId: null,
    hoveredNoteId: null,
    dirHandle: null,
    pendingDirHandle: null,
    dirName: "",
    pendingShare: null,
    preset: "lime",
    hubConnected: false,
    hubTag: "",
    pulsingIds: new Set()
  };

  // --- Shadow DOM Host ---
  const host = document.createElement("div");
  host.id = "blot-host";
  host.style.cssText =
    "position:fixed;inset:0;pointer-events:none;z-index:2147483640;";
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: "open" });

  const style = document.createElement("style");
  style.textContent = `
    *, *::before, *::after { box-sizing: border-box; }

    /* Disciplined 2-font / 3-size typographic system — Acid Lime + Sky Blue */
    :host {
      --font-ui: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif;
      --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, monospace;
      --ink: #181e29;
      --ink-muted: #647084;
      --surface: #ffffff;
      --subtle: #f5f6f8;
      --border: #dfe3ea;
      --pin-bg: #a3e635;
      --pin-hover: #84cc16;
      --pin-ink: #0f172a;
      --pin-ring: #84cc16;
      --pin-tint: rgba(163, 230, 53, 0.16);
      --done-bg: #0ea5e9;
      --done-hover: #0284c7;
      --done-soft: #f0f9ff;
      --done-border: #bae6fd;
      --done-ink: #0c4a6e;
      --danger: #a32a32;
      --danger-bg: #fdf2f3;

      font-family: var(--font-ui);
      font-size: 13px;
      line-height: 1.45;
      color: var(--ink);
      -webkit-font-smoothing: antialiased;
    }

    /* Element highlight boxes (hover in pin mode + persistent selected element highlight) */
    .hover-box, .selected-box {
      position: fixed;
      pointer-events: none;
      border-radius: 5px;
      display: none;
      z-index: 1;
    }

    .hover-box {
      border: 1.5px dashed var(--pin-ring);
      background: var(--pin-tint);
      transition: all 35ms ease-out;
    }

    .hover-tag {
      position: absolute;
      left: -1px;
      top: -22px;
      max-width: 280px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      padding: 2px 7px;
      border-radius: 4px;
      background: #0f172a;
      color: var(--pin-bg);
      font: 500 11px/1.35 var(--font-mono);
      box-shadow: 0 2px 6px rgba(15, 23, 42, 0.25);
    }

    .selected-box {
      border: 2px solid var(--pin-ring);
      background: var(--pin-tint);
      box-shadow: 0 0 0 2px rgba(132, 204, 22, 0.22);
    }

    .drag-box {
      position: fixed;
      pointer-events: none;
      border-radius: 6px;
      border: 2px dashed var(--pin-ring);
      background: var(--pin-tint);
      box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.14);
      display: none;
      z-index: 25;
    }

    .drag-tag {
      position: absolute;
      left: -1px;
      top: -22px;
      white-space: nowrap;
      padding: 2px 7px;
      border-radius: 4px;
      background: #0f172a;
      color: var(--pin-bg);
      font: 500 11px/1.35 var(--font-mono);
      box-shadow: 0 2px 6px rgba(15, 23, 42, 0.25);
    }

    .pins-layer {
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: 2;
    }

    /* C-Bubble */
    .bubble {
      position: fixed;
      pointer-events: auto;
      transform: translate(-50%, -50%);
      min-width: 27px;
      height: 27px;
      padding: 0 7px;
      border-radius: 999px;
      border: 2px solid #ffffff;
      background: var(--pin-bg);
      color: var(--pin-ink);
      font: 700 11px/1 var(--font-mono);
      font-variant-numeric: tabular-nums;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: grab;
      user-select: none;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3), 0 0 0 1px rgba(15, 23, 42, 0.16);
      transition: transform 110ms ease, background 110ms ease, box-shadow 110ms ease;
    }

    .bubble.agent { background: #7c3aed; color: #ffffff; }
    .bubble.addressed { background: var(--done-bg); color: #ffffff; }
    .bubble.resolved { background: #8a94a6; color: #ffffff; opacity: 0.7; }
    .bubble:hover { background: var(--pin-hover); transform: translate(-50%, -50%) scale(1.1); z-index: 10; }
    .bubble.agent:hover { background: #6d28d9; }
    .bubble.addressed:hover { background: var(--done-hover); }
    .bubble.active {
      box-shadow: 0 0 0 3px rgba(132, 204, 22, 0.45), 0 3px 10px rgba(0, 0, 0, 0.3);
      z-index: 20;
    }
    .bubble.agent.active {
      box-shadow: 0 0 0 3px rgba(124, 58, 237, 0.42), 0 3px 10px rgba(0, 0, 0, 0.3);
    }
    .bubble.addressed.active {
      box-shadow: 0 0 0 3px rgba(14, 165, 233, 0.42), 0 3px 10px rgba(0, 0, 0, 0.3);
    }
    .bubble.dragging { cursor: grabbing; transform: translate(-50%, -50%) scale(1.12); z-index: 30; }

    @keyframes blot-pulse {
      0% { transform: translate(-50%, -50%) scale(1); box-shadow: 0 0 0 0 rgba(14, 165, 233, 0.7); }
      45% { transform: translate(-50%, -50%) scale(1.18); box-shadow: 0 0 0 10px rgba(14, 165, 233, 0); }
      100% { transform: translate(-50%, -50%) scale(1); box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3); }
    }
    .bubble.pulse { animation: blot-pulse 0.85s ease-out 2; z-index: 25; }

    /* Hover preview tooltip */
    .tooltip {
      position: fixed;
      pointer-events: none;
      max-width: 268px;
      padding: 7px 10px;
      border-radius: 7px;
      background: #181e29;
      color: #ffffff;
      font: 400 12px/1.4 var(--font-ui);
      box-shadow: 0 8px 20px rgba(15, 23, 42, 0.26);
      z-index: 25;
      white-space: pre-wrap;
      word-break: break-word;
      display: none;
    }

    .tooltip-reply {
      margin-top: 6px;
      padding-top: 6px;
      border-top: 1px solid rgba(255, 255, 255, 0.14);
      color: #7dd3fc;
      font-size: 12px;
    }

    /* Icon buttons */
    .icon-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 26px;
      height: 26px;
      padding: 0;
      border: 1px solid transparent;
      border-radius: 6px;
      background: transparent;
      color: var(--ink-muted);
      cursor: pointer;
      transition: background 100ms ease, color 100ms ease, border-color 100ms ease;
    }

    .icon-btn:hover { background: var(--subtle); color: var(--ink); }
    .icon-btn.resolve:hover { background: var(--done-soft); color: var(--done-hover); }
    .icon-btn.danger:hover { background: var(--danger-bg); color: var(--danger); }
    .icon-btn:disabled { opacity: 0.35; cursor: default; pointer-events: none; }

    .text-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 26px;
      padding: 0 8px;
      border: 1px solid var(--border);
      border-radius: 6px;
      background: var(--surface);
      color: var(--ink);
      font: 500 12px/1 var(--font-ui);
      cursor: pointer;
      transition: background 100ms ease, border-color 100ms ease;
    }
    .text-btn:hover { background: var(--subtle); border-color: #c5ccd8; }
    .text-btn.primary { background: #181e29; border-color: #181e29; color: #ffffff; }
    .text-btn.primary:hover { background: #2b3446; border-color: #2b3446; }
    .text-btn.resolve { background: var(--done-soft); border-color: var(--done-border); color: var(--done-ink); }
    .text-btn.resolve:hover { background: #e0f2fe; }
    .text-btn:disabled { opacity: 0.4; cursor: default; pointer-events: none; }

    /* Inline note editor popover */
    .popover {
      position: fixed;
      pointer-events: auto;
      width: 300px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      box-shadow: 0 12px 30px rgba(15, 23, 42, 0.16);
      padding: 8px 10px 9px;
      z-index: 35;
      display: none;
    }

    .popover-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 6px;
    }

    .popover-head-left {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }

    .note-pill {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 20px;
      padding: 0 7px;
      border-radius: 999px;
      background: var(--pin-bg);
      color: var(--pin-ink);
      font: 700 11px/1 var(--font-mono);
    }
    .note-pill.agent { background: #7c3aed; color: #ffffff; }
    .note-pill.addressed { background: var(--done-bg); color: #ffffff; }
    .note-pill.resolved { background: #8a94a6; color: #ffffff; }

    .drift-tag {
      font: 500 11px/1 var(--font-ui);
      color: #8a5608;
      background: #fff3dc;
      padding: 2px 6px;
      border-radius: 4px;
    }

    .ctx-tag {
      font: 500 10px/1 var(--font-mono);
      color: var(--ink-muted);
      background: var(--subtle);
      border: 1px solid var(--border);
      padding: 2px 5px;
      border-radius: 4px;
      flex-shrink: 0;
    }

    .pop-thumb-wrap {
      margin-bottom: 6px;
      border: 1px solid var(--border);
      border-radius: 6px;
      overflow: hidden;
      background: var(--subtle);
      display: none;
    }

    .pop-thumb {
      display: block;
      width: 100%;
      max-height: 136px;
      object-fit: cover;
    }

    .note-row-thumb {
      display: block;
      width: 100%;
      max-height: 92px;
      object-fit: cover;
      border-radius: 5px;
      border: 1px solid var(--border);
      margin-top: 6px;
      background: var(--subtle);
    }

    .popover ::slotted(textarea) {
      box-sizing: border-box !important;
      display: block !important;
      width: 100% !important;
      min-height: 70px !important;
      margin: 0 !important;
      padding: 7px 9px !important;
      border: 1px solid #dfe3ea !important;
      border-radius: 6px !important;
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif !important;
      font-size: 13px !important;
      line-height: 1.45 !important;
      font-weight: 400 !important;
      color: #181e29 !important;
      background: #fafbfd !important;
      resize: vertical !important;
      outline: none !important;
      box-shadow: none !important;
      letter-spacing: normal !important;
      text-transform: none !important;
    }

    .popover ::slotted(textarea:focus) {
      background: #ffffff !important;
      border-color: var(--pin-ring, #84cc16) !important;
      box-shadow: 0 0 0 2px var(--pin-tint, rgba(132, 204, 22, 0.22)) !important;
    }

    .pop-thread {
      display: none;
      flex-direction: column;
      gap: 6px;
      max-height: 180px;
      overflow-y: auto;
      margin-bottom: 6px;
      padding-right: 2px;
    }

    .thread-msg {
      padding: 6px 8px;
      border-radius: 6px;
      font: 400 12.5px/1.42 var(--font-ui);
      white-space: pre-wrap;
      word-break: break-word;
    }

    .thread-msg.human {
      background: var(--subtle);
      border: 1px solid var(--border);
      color: var(--ink);
    }

    .thread-msg.agent {
      background: var(--done-soft);
      border: 1px solid var(--done-border);
      color: var(--done-ink);
    }

    .thread-who {
      font: 600 10.5px/1.2 var(--font-ui);
      color: var(--ink-muted);
      margin-bottom: 2px;
    }

    .thread-msg.agent .thread-who {
      color: var(--done-hover);
    }

    .popover-foot {
      margin-top: 7px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .popover-anchor {
      font: 400 11px/1.3 var(--font-ui);
      color: var(--ink-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 132px;
    }

    .popover-actions {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }

    /* Compact Floating Dock (bottom-right) */
    .dock {
      position: fixed;
      right: 16px;
      bottom: 16px;
      pointer-events: auto;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 4px 5px;
      border-radius: 999px;
      background: #181e29;
      color: #eef1f6;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.24);
      z-index: 40;
    }

    .dock-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 28px;
      border: none;
      background: transparent;
      color: #dce2ec;
      font: 500 12px/1 var(--font-ui);
      padding: 0 10px;
      border-radius: 999px;
      cursor: pointer;
      white-space: nowrap;
      transition: background 100ms ease, color 100ms ease;
    }

    .dock-btn:hover { background: rgba(255, 255, 255, 0.11); color: #ffffff; }
    .dock-btn.active { background: var(--pin-bg); color: var(--pin-ink); }
    .dock-btn.active .kbd { background: rgba(15, 23, 42, 0.14); color: var(--pin-ink); }

    .dock-sep { width: 1px; height: 14px; background: rgba(255, 255, 255, 0.15); margin: 0 1px; }
    .dock-status { font: 500 11px/1 var(--font-ui); color: #9eb0cb; padding: 0 7px 0 4px; white-space: nowrap; }

    .dot-addressed {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #38bdf8;
      display: inline-block;
    }

    .dot-live {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #22c55e;
      display: inline-block;
    }

    .drawer-menu {
      position: absolute;
      top: 40px;
      right: 10px;
      min-width: 188px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      box-shadow: 0 10px 26px rgba(15, 23, 42, 0.16);
      padding: 4px;
      display: none;
      flex-direction: column;
      gap: 1px;
      z-index: 45;
    }
    .drawer-menu.open { display: flex; }

    .menu-item {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      border: none;
      background: transparent;
      color: var(--ink);
      font: 400 12px/1.2 var(--font-ui);
      padding: 7px 9px;
      border-radius: 6px;
      text-align: left;
      cursor: pointer;
    }
    .menu-item:hover { background: var(--subtle); }
    .menu-item:disabled { opacity: 0.4; pointer-events: none; }
    .menu-sep { height: 1px; background: var(--border); margin: 3px 4px; }

    .live-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font: 500 11px/1 var(--font-ui);
      color: #166534;
      white-space: nowrap;
    }

    .tag-pill {
      display: inline-flex;
      align-items: center;
      height: 22px;
      padding: 0 7px;
      border-radius: 5px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--ink);
      font: 500 11px/1 var(--font-mono);
      cursor: pointer;
      max-width: 165px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tag-pill:hover { background: var(--subtle); border-color: #b8c2d2; }

    .kbd {
      font: 500 10px/1 var(--font-mono);
      padding: 2px 4px;
      border-radius: 3px;
      background: rgba(255, 255, 255, 0.14);
      color: #dce3ef;
    }

    /* Compact Notes Drawer */
    .drawer {
      position: fixed;
      right: 16px;
      bottom: 58px;
      width: 344px;
      max-width: calc(100vw - 32px);
      max-height: 66vh;
      pointer-events: auto;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      box-shadow: 0 14px 36px rgba(15, 23, 42, 0.18);
      display: none;
      flex-direction: column;
      overflow: hidden;
      z-index: 38;
    }

    .drawer.open { display: flex; }

    .drawer-head {
      padding: 9px 10px 9px 12px;
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .drawer-head-left {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
    }

    .preset-dot {
      width: 12px;
      height: 12px;
      padding: 0;
      border-radius: 999px;
      border: 1.5px solid rgba(15, 23, 42, 0.25);
      background: var(--pin-bg);
      cursor: pointer;
      flex-shrink: 0;
      transition: transform 100ms ease;
    }
    .preset-dot:hover { transform: scale(1.18); }

    .share-banner {
      padding: 7px 10px;
      border-bottom: 1px solid var(--border);
      background: #f7fee7;
      display: none;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font: 500 11px/1.3 var(--font-ui);
      color: #1a2e05;
    }

    .drawer-title {
      font: 600 13px/1.2 var(--font-ui);
      color: var(--ink);
      white-space: nowrap;
    }

    .drawer-meta {
      font: 400 12px/1.2 var(--font-ui);
      color: var(--ink-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .drawer-actions {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      flex-shrink: 0;
    }

    .drawer-banner {
      padding: 6px 10px;
      border-bottom: 1px solid var(--border);
      background: #f8fafc;
      display: none;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }

    .paste-box {
      padding: 8px 10px;
      border-bottom: 1px solid var(--border);
      background: #f8fafc;
      display: none;
      flex-direction: column;
      gap: 6px;
    }

    .paste-box textarea {
      width: 100%;
      min-height: 58px;
      padding: 6px 8px;
      border: 1px solid var(--border);
      border-radius: 6px;
      font: 400 11px/1.4 var(--font-mono);
      background: var(--surface);
      resize: vertical;
      outline: none;
    }

    .mcp-setup {
      padding: 10px 11px;
      border-bottom: 1px solid var(--border);
      background: #f8fafc;
      display: none;
      flex-direction: column;
      gap: 7px;
    }

    .mcp-setup-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }

    .mcp-setup-title {
      font: 600 12px/1.2 var(--font-ui);
      color: var(--ink);
    }

    .mcp-setup-desc {
      font: 400 11.5px/1.4 var(--font-ui);
      color: var(--ink-muted);
      margin: 0;
    }

    .mcp-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }

    .mcp-tab {
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--ink-muted);
      font: 500 11px/1 var(--font-ui);
      height: 23px;
      padding: 0 8px;
      border-radius: 999px;
      cursor: pointer;
    }
    .mcp-tab:hover { color: var(--ink); border-color: #b8c2d2; }
    .mcp-tab.active { background: #181e29; border-color: #181e29; color: #ffffff; }

    .mcp-code {
      margin: 0;
      padding: 7px 8px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--ink);
      font: 400 11px/1.42 var(--font-mono);
      white-space: pre-wrap;
      word-break: break-word;
      user-select: all;
      max-height: 112px;
      overflow-y: auto;
    }

    .mcp-setup-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .mcp-wait {
      font: 400 11px/1.2 var(--font-ui);
      color: var(--ink-muted);
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }

    .dot-wait {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #f59e0b;
      display: inline-block;
    }

    .drawer-body {
      overflow-y: auto;
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .note-row {
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 8px 10px;
      background: var(--surface);
      cursor: pointer;
      transition: border-color 100ms ease, background 100ms ease;
    }
    .note-row:hover { border-color: #b8c2d2; background: #fafbfd; }
    .note-row.agent { background: #faf5ff; border-color: #ddd6fe; }
    .note-row.addressed { background: var(--done-soft); border-color: var(--done-border); }
    .note-row.resolved { opacity: 0.62; background: #fafbfd; }

    .note-row-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 4px;
    }

    .note-row-selector {
      font: 400 11px/1.2 var(--font-mono);
      color: var(--ink-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 210px;
    }

    .note-row-text {
      font: 400 13px/1.4 var(--font-ui);
      color: var(--ink);
      white-space: pre-wrap;
      word-break: break-word;
    }

    .note-row-reply {
      margin-top: 6px;
      padding: 5px 8px;
      border-radius: 5px;
      background: #e0f2fe;
      color: var(--done-ink);
      font: 400 12px/1.4 var(--font-ui);
    }

    .archive-toggle {
      margin-top: 2px;
      border: none;
      background: transparent;
      color: var(--ink-muted);
      font: 500 12px/1.2 var(--font-ui);
      padding: 4px 2px;
      text-align: left;
      cursor: pointer;
    }
    .archive-toggle:hover { color: var(--ink); }

    .archive-round {
      border: 1px solid var(--border);
      border-radius: 7px;
      padding: 7px 9px;
      margin-top: 4px;
      background: var(--subtle);
      font: 400 12px/1.4 var(--font-ui);
    }

    .drawer-foot {
      padding: 7px 10px 7px 12px;
      border-top: 1px solid var(--border);
      background: #fafbfd;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font: 400 11px/1.3 var(--font-ui);
      color: var(--ink-muted);
    }

    .empty {
      padding: 14px 8px;
      text-align: center;
      color: var(--ink-muted);
      font: 400 12px/1.45 var(--font-ui);
    }

    @media print {
      .dock, .drawer, .popover, .tooltip, .hover-box, .selected-box, .drag-box { display: none !important; }
    }
  `;
  shadow.appendChild(style);

  const selectedBox = document.createElement("div");
  selectedBox.className = "selected-box";
  shadow.appendChild(selectedBox);

  const hoverBox = document.createElement("div");
  hoverBox.className = "hover-box";
  const hoverTag = document.createElement("div");
  hoverTag.className = "hover-tag";
  hoverBox.appendChild(hoverTag);
  shadow.appendChild(hoverBox);

  const dragBox = document.createElement("div");
  dragBox.className = "drag-box";
  const dragTag = document.createElement("div");
  dragTag.className = "drag-tag";
  dragBox.appendChild(dragTag);
  shadow.appendChild(dragBox);

  const pinsLayer = document.createElement("div");
  pinsLayer.className = "pins-layer";
  shadow.appendChild(pinsLayer);

  const tooltip = document.createElement("div");
  tooltip.className = "tooltip";
  shadow.appendChild(tooltip);

  const popover = document.createElement("div");
  popover.className = "popover";
  popover.innerHTML = `
    <div class="popover-head">
      <span class="popover-head-left">
        <span class="note-pill" id="popId">C1</span>
        <span class="drift-tag" id="popUnanchored" style="display:none;">off-view</span>
        <span class="ctx-tag" id="popCtxTag" style="display:none;"></span>
      </span>
      <button type="button" class="icon-btn" id="popClose" title="Close (Esc)" aria-label="Close">${ICONS.close}</button>
    </div>
    <div class="pop-thumb-wrap" id="popThumbWrap"><img class="pop-thumb" id="popThumb" alt="Captured snapshot" /></div>
    <div class="pop-thread" id="popThread"></div>
    <slot name="note-editor"></slot>
    <div class="popover-foot">
      <span class="popover-anchor" id="popAnchor"></span>
      <div class="popover-actions">
        <button type="button" class="icon-btn danger" id="popDelete" title="Delete note" aria-label="Delete">${ICONS.trash}</button>
        <button type="button" class="text-btn" id="popReopen" style="display:none;">Reopen</button>
        <button type="button" class="text-btn" id="popResolve" style="display:none;">Resolve</button>
        <button type="button" class="text-btn primary" id="popDone">Done</button>
      </div>
    </div>
  `;
  shadow.appendChild(popover);

  // Place the actual <textarea> in Light DOM (projected via <slot>) so macOS Accessibility,
  // Granola speech-to-text, Wispr, and native Dictation see a standard focused text field.
  const popTextEl = document.createElement("textarea");
  popTextEl.slot = "note-editor";
  popTextEl.id = "blot-note-input";
  popTextEl.placeholder = "Add a note... (Enter to save, Shift+Enter for newline)";
  popTextEl.setAttribute("aria-label", "Pin note text");
  popTextEl.setAttribute("spellcheck", "true");
  popTextEl.style.cssText =
    "all:initial;box-sizing:border-box;display:block;width:100%;min-height:66px;margin:0;padding:7px 9px;border:1px solid #dfe3ea;border-radius:6px;font-family:-apple-system,BlinkMacSystemFont,'Inter','Segoe UI',sans-serif;font-size:13px;line-height:1.45;color:#181e29;background:#fafbfd;resize:vertical;outline:none;pointer-events:auto;";
  host.appendChild(popTextEl);

  const drawer = document.createElement("div");
  drawer.className = "drawer";
  drawer.innerHTML = `
    <div class="drawer-head">
      <div class="drawer-head-left">
        <button type="button" class="preset-dot" id="drawerPreset" title="Pin color: Acid Lime (click to switch)" aria-label="Switch pin color"></button>
        <span class="drawer-title" id="drawerTitle">Round 1</span>
        <span class="drawer-meta" id="drawerMeta"></span>
      </div>
      <div class="drawer-actions">
        <button type="button" class="text-btn" id="drawerShare" title="Copy clean 1-link share URL">${ICONS.share}<span>Share</span></button>
        <button type="button" class="icon-btn" id="drawerMore" title="More actions" aria-label="More actions">${ICONS.more}</button>
        <button type="button" class="icon-btn" id="drawerClose" title="Close panel" aria-label="Close panel">${ICONS.close}</button>
      </div>
    </div>
    <div class="drawer-menu" id="drawerMenu"></div>
    <div class="share-banner" id="drawerShareBanner"></div>
    <div class="drawer-banner" id="drawerBanner"></div>
    <div class="paste-box" id="pasteBox">
      <textarea id="pasteInput" placeholder='Paste agent response or JSON: [{"num":1,"reply":"Fixed","status":"addressed"}]'></textarea>
      <div style="display:flex; justify-content:flex-end; gap:5px;">
        <button type="button" class="text-btn" id="pasteCancel">Cancel</button>
        <button type="button" class="text-btn resolve" id="pasteApply">Apply Replies</button>
      </div>
    </div>
    <div class="mcp-setup" id="mcpSetup"></div>
    <div class="drawer-body" id="drawerBody"></div>
    <div class="drawer-foot" id="drawerFoot"></div>
  `;
  shadow.appendChild(drawer);

  const dock = document.createElement("div");
  dock.className = "dock";
  dock.innerHTML = `
    <button type="button" class="dock-btn" id="btnPin" title="Click an element or drag a region (C)">Pin <span class="kbd">C</span></button>
    <span class="dock-sep"></span>
    <button type="button" class="dock-btn" id="btnDrawer"><span class="dot-live" id="dockLiveDot" style="display:none;" title="Live with Blot MCP"></span>Notes <span id="dockCount">0</span><span class="dot-addressed" id="dockAddressedDot" style="display:none;"></span></button>
    <button type="button" class="dock-btn" id="btnHide">Hide <span class="kbd">H</span></button>
    <span class="dock-status" id="dockStatus" style="display:none;"></span>
  `;
  shadow.appendChild(dock);

  const popIdEl = shadow.getElementById("popId");
  const popUnanchoredEl = shadow.getElementById("popUnanchored");
  const popCtxTagEl = shadow.getElementById("popCtxTag");
  const popThumbWrapEl = shadow.getElementById("popThumbWrap");
  const popThumbEl = shadow.getElementById("popThumb");
  const popThreadEl = shadow.getElementById("popThread");
  const popAnchorEl = shadow.getElementById("popAnchor");
  const popDeleteBtn = shadow.getElementById("popDelete");
  const popResolveBtn = shadow.getElementById("popResolve");
  const popReopenBtn = shadow.getElementById("popReopen");
  const popDoneBtn = shadow.getElementById("popDone");
  const popCloseBtn = shadow.getElementById("popClose");

  const btnPin = shadow.getElementById("btnPin");
  const btnDrawer = shadow.getElementById("btnDrawer");
  const btnHide = shadow.getElementById("btnHide");
  const dockCountEl = shadow.getElementById("dockCount");
  const dockLiveDot = shadow.getElementById("dockLiveDot");
  const dockAddressedDot = shadow.getElementById("dockAddressedDot");
  const dockStatusEl = shadow.getElementById("dockStatus");

  const drawerTitleEl = shadow.getElementById("drawerTitle");
  const drawerMetaEl = shadow.getElementById("drawerMeta");
  const drawerPresetBtn = shadow.getElementById("drawerPreset");
  const drawerShareBtn = shadow.getElementById("drawerShare");
  const drawerMoreBtn = shadow.getElementById("drawerMore");
  const drawerMenuEl = shadow.getElementById("drawerMenu");
  const drawerShareBannerEl = shadow.getElementById("drawerShareBanner");
  const drawerBannerEl = shadow.getElementById("drawerBanner");
  const drawerBodyEl = shadow.getElementById("drawerBody");
  const drawerFootEl = shadow.getElementById("drawerFoot");
  const pasteBoxEl = shadow.getElementById("pasteBox");
  const pasteInputEl = shadow.getElementById("pasteInput");
  const mcpSetupEl = shadow.getElementById("mcpSetup");

  // --- Helpers ---
  function normalizeNote(n) {
    const status = ["open", "addressed", "resolved"].includes(n?.status) ? n.status : "open";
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
        messages.push({ author, text: n.text.trim(), at: n?.createdAt || n?.updatedAt || null });
      }
      if (typeof n?.reply === "string" && n.reply.trim()) {
        messages.push({ author: "agent", text: n.reply.trim(), at: n?.repliedAt || n?.updatedAt || null });
      }
    }
    const latestAgent = [...messages].reverse().find((m) => m.author === "agent");
    const text = typeof n?.text === "string" && n.text.trim() ? n.text : messages[0]?.text || "";
    const reply = latestAgent ? latestAgent.text : typeof n?.reply === "string" ? n.reply : "";
    return {
      ...n,
      author,
      status,
      text,
      reply,
      messages,
      repliedAt: n?.repliedAt || latestAgent?.at || null,
      resolvedAt: n?.resolvedAt || null
    };
  }

  function isThreadMode(note) {
    if (!note) return false;
    return (
      note.author === "agent" ||
      Boolean(note.reply && note.reply.trim()) ||
      (Array.isArray(note.messages) && note.messages.length > 1)
    );
  }

  function formatAnchorLabel(note) {
    const tag = note?.anchor?.tag || "";
    const txt = (note?.anchor?.text || "").replace(/\s+/g, " ").trim().slice(0, 22);
    if (tag && txt) return `${tag} · "${txt}"`;
    if (txt) return `"${txt}"`;
    if (note?.anchor?.selector) return note.anchor.selector;
    return tag || "page";
  }

  function noteLabel(n) {
    const prefix = n?.author === "agent" ? "A" : "C";
    return n?.status === "addressed" ? `${prefix}${n.num}✓` : `${prefix}${n.num}`;
  }

  function noteBadgeClass(n) {
    return `${n.status}${n.author === "agent" && n.status === "open" ? " agent" : ""}`;
  }

  function setSvgIcon(el, svgMarkup) {
    const doc = new DOMParser().parseFromString(svgMarkup, "image/svg+xml");
    el.replaceChildren(document.importNode(doc.documentElement, true));
  }

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isOwnElement(el) {
    return !el || el === host || host.contains(el);
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected || isOwnElement(el)) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    try {
      const cs = window.getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) {
        return false;
      }
    } catch {
      // ignore
    }
    return true;
  }

  function findEphemeralContainer(el) {
    const SEMANTIC_OVERLAY_SEL =
      '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="tooltip"], ' +
      "[popover], dialog, [data-radix-popper-content-wrapper], [data-floating-ui-portal], " +
      "[data-headlessui-state], .MuiPopover-root, .MuiModal-root, .tippy-box, [data-sonner-toast]";

    let cur = el;
    let semanticMatch = null;
    let heuristicMatch = null;

    while (cur && cur.nodeType === 1 && cur !== document.body && cur !== document.documentElement) {
      if (isOwnElement(cur)) return null;
      if (cur.matches?.(SEMANTIC_OVERLAY_SEL)) {
        semanticMatch = cur;
      } else if (!heuristicMatch) {
        const tag = cur.tagName;
        if (tag !== "HEADER" && tag !== "NAV" && tag !== "FOOTER" && tag !== "ASIDE") {
          try {
            const cs = window.getComputedStyle(cur);
            if (cs.position === "fixed" || cs.position === "absolute") {
              const z = Number.parseInt(cs.zIndex, 10);
              if (!Number.isNaN(z) && z >= 10) {
                const r = cur.getBoundingClientRect();
                const isTopBar = r.top <= 4 && r.width >= window.innerWidth * 0.85 && r.height < 120;
                const isFullPage = r.height >= window.innerHeight * 0.9 && r.width >= window.innerWidth * 0.9;
                if (!isTopBar && !isFullPage && r.width > 0 && r.height > 0) {
                  heuristicMatch = cur;
                }
              }
            }
          } catch {
            // ignore
          }
        }
      }
      cur = cur.parentElement;
    }

    return semanticMatch || heuristicMatch;
  }

  function isSafeImageDataUrl(url) {
    return typeof url === "string" && /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(url);
  }

  function dataUrlToBytes(dataUrl) {
    const m = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(String(dataUrl || ""));
    if (!m) return null;
    const rawExt = m[1].toLowerCase();
    const ext = rawExt === "jpeg" ? "jpg" : rawExt;
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return { ext, bytes };
  }

  async function captureCroppedSnapshot(rect) {
    if (
      typeof chrome === "undefined" ||
      !chrome.runtime?.sendMessage ||
      !rect ||
      rect.width <= 0 ||
      rect.height <= 0
    ) {
      return "";
    }

    const pad = 24;
    const left = Math.max(0, rect.left - pad);
    const top = Math.max(0, rect.top - pad);
    const right = Math.min(window.innerWidth, rect.left + rect.width + pad);
    const bottom = Math.min(window.innerHeight, rect.top + rect.height + pad);
    const cssW = Math.max(1, right - left);
    const cssH = Math.max(1, bottom - top);

    const prevVis = host.style.visibility;
    host.style.visibility = "hidden";
    try {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const resp = await new Promise((resolve) => {
        try {
          chrome.runtime.sendMessage({ type: "BLOT_CAPTURE_TAB" }, (res) => {
            if (chrome.runtime.lastError) return resolve(null);
            resolve(res || null);
          });
        } catch {
          resolve(null);
        }
      });
      host.style.visibility = prevVis;

      if (!resp?.ok || !isSafeImageDataUrl(resp.dataUrl)) return "";

      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = resp.dataUrl;
      });

      const scaleX = img.naturalWidth / Math.max(1, window.innerWidth);
      const scaleY = img.naturalHeight / Math.max(1, window.innerHeight);
      const sx = Math.max(0, Math.round(left * scaleX));
      const sy = Math.max(0, Math.round(top * scaleY));
      const sw = Math.max(1, Math.min(img.naturalWidth - sx, Math.round(cssW * scaleX)));
      const sh = Math.max(1, Math.min(img.naturalHeight - sy, Math.round(cssH * scaleY)));

      const maxOutW = 480;
      const outW = Math.max(1, Math.min(maxOutW, Math.round(cssW * Math.min(scaleX, 1.5))));
      const outH = Math.max(1, Math.round((sh / sw) * outW));

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return "";
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
      const jpeg = canvas.toDataURL("image/jpeg", 0.78);
      return isSafeImageDataUrl(jpeg) ? jpeg : "";
    } catch {
      host.style.visibility = prevVis;
      return "";
    }
  }

  function collectElementsInRect(boxRect) {
    const MEANINGFUL_SEL =
      "button, a, h1, h2, h3, h4, h5, h6, input, textarea, select, label, li, th, td, p, img, svg, " +
      '[role="button"], [role="tab"], [role="menuitem"], [role="option"], [data-node-id], [data-edge-id]';

    const boxArea = Math.max(1, boxRect.width * boxRect.height);
    const hits = [];
    const seen = new Set();

    const addIfIntersecting = (el) => {
      if (!el || seen.has(el) || el === document.body || el === document.documentElement) return;
      if (!isElementVisible(el)) return;
      if (isMeaninglessEmptyElement(el)) return;
      const r = el.getBoundingClientRect();
      const ix = Math.max(0, Math.min(boxRect.right, r.right) - Math.max(boxRect.left, r.left));
      const iy = Math.max(0, Math.min(boxRect.bottom, r.bottom) - Math.max(boxRect.top, r.top));
      const interArea = ix * iy;
      if (interArea <= 0) return;
      const elArea = Math.max(1, r.width * r.height);
      if (elArea > boxArea * 6 && interArea / elArea < 0.15) return;
      seen.add(el);
      hits.push({ el, interArea, elArea, top: r.top, left: r.left });
    };

    try {
      for (const el of document.querySelectorAll(MEANINGFUL_SEL)) {
        addIfIntersecting(el);
      }
    } catch {
      // ignore
    }

    // Also sample a 3x3 grid inside the box so custom <div> cards/controls are never missed
    for (let gx = 0; gx < 3; gx += 1) {
      for (let gy = 0; gy < 3; gy += 1) {
        const px = boxRect.left + boxRect.width * ((gx + 0.5) / 3);
        const py = boxRect.top + boxRect.height * ((gy + 0.5) / 3);
        const el = findUnderlyingElement(px, py);
        addIfIntersecting(el);
      }
    }

    // Remove ancestors when a tighter descendant is already captured
    const filtered = hits.filter(
      (item) => !hits.some((other) => other.el !== item.el && item.el.contains(other.el))
    );

    filtered.sort((a, b) => b.interArea - a.interArea || a.top - b.top || a.left - b.left);
    const topItems = filtered.slice(0, 6);

    return {
      primaryEl: topItems[0]?.el || findUnderlyingElement(boxRect.left + boxRect.width / 2, boxRect.top + boxRect.height / 2),
      elements: topItems.map(({ el }) => ({
        selector: buildSelector(el),
        tag: el.tagName ? el.tagName.toLowerCase() : "unknown",
        text: (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 100)
      }))
    };
  }

  function isMeaninglessEmptyElement(el) {
    if (!el || el.nodeType !== 1) return true;
    const tag = el.tagName.toLowerCase();
    const MEDIA_OR_CONTROL = new Set(["img", "svg", "canvas", "input", "textarea", "select", "video", "iframe", "hr"]);
    if (MEDIA_OR_CONTROL.has(tag)) return false;
    const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
    if (txt) return false;
    if (el.querySelector?.("img, svg, canvas, input, textarea, select, video, iframe")) return false;
    return true;
  }

  function findUnderlyingElement(clientX, clientY) {
    const stack = document.elementsFromPoint(clientX, clientY);
    let fallback = null;
    for (const raw of stack) {
      if (isOwnElement(raw)) continue;
      if (raw === document.documentElement || raw === document.body) continue;
      const svgSemantic = raw.closest?.("[data-node-id], [data-edge-id]");
      if (svgSemantic) return svgSemantic;
      // Skip empty live-region status bars (e.g. <p role="status"></p>) when real content sits underneath
      if ((raw.getAttribute?.("role") === "status" || raw.hasAttribute?.("aria-live")) && isMeaninglessEmptyElement(raw)) {
        if (!fallback) fallback = raw;
        continue;
      }
      return raw;
    }
    return fallback || document.body;
  }

  function cssEscape(str) {
    if (typeof CSS !== "undefined" && CSS.escape) return CSS.escape(str);
    return String(str).replace(/([^\w-])/g, "\\$1");
  }

  function buildSelector(el) {
    if (!el || el === document.body || el === document.documentElement) return "body";

    for (const attr of ["data-node-id", "data-edge-id", "data-step-card", "data-q-card", "data-tab"]) {
      const val = el.getAttribute?.(attr);
      if (val) {
        const phase = el.getAttribute("data-phase");
        const sel = phase
          ? `[data-phase="${cssEscape(phase)}"][${attr}="${cssEscape(val)}"]`
          : `[${attr}="${cssEscape(val)}"]`;
        if (document.querySelectorAll(sel).length === 1) return sel;
      }
    }

    if (el.id) {
      const idSel = `#${cssEscape(el.id)}`;
      if (document.querySelectorAll(idSel).length === 1) return idSel;
    }

    const parts = [];
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && cur !== document.body && depth < 6) {
      if (cur.id) {
        parts.unshift(`#${cssEscape(cur.id)}`);
        break;
      }
      const tag = cur.tagName.toLowerCase();
      const parent = cur.parentElement;
      if (!parent) {
        parts.unshift(tag);
        break;
      }
      const sameTag = [...parent.children].filter((c) => c.tagName === cur.tagName);
      let seg = tag;
      if (sameTag.length > 1) {
        seg += `:nth-of-type(${sameTag.indexOf(cur) + 1})`;
      }
      parts.unshift(seg);
      const candidate = parts.join(" > ");
      try {
        if (document.querySelectorAll(candidate).length === 1) return candidate;
      } catch {
        // climb
      }
      cur = parent;
      depth += 1;
    }
    return parts.join(" > ") || "body";
  }

  function formatShortTarget(el) {
    if (!el || el === document.body) return "page";
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : "";
    const txt = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 28);
    return txt ? `${tag}${id} · "${txt}"` : `${tag}${id}`;
  }

  function detectActiveTab() {
    const combinedSelector = [
      '[role="tab"][aria-selected="true"]',
      '[role="tab"][data-state="active"]',
      ".tab-btn.active",
      "[data-tab].active",
      '[data-tab][data-state="active"]',
      '[aria-current="page"]',
      '[aria-current="true"]'
    ].join(", ");

    let candidates;
    try {
      candidates = document.querySelectorAll(combinedSelector);
    } catch {
      return null;
    }

    const items = [];
    const seenLabels = new Set();
    for (const el of candidates) {
      if (!isElementVisible(el)) continue;
      const label = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (!label || label.length > 48) continue;
      const key = label.toLowerCase();
      if (seenLabels.has(key)) continue;
      seenLabels.add(key);
      items.push({ label, selector: buildSelector(el) });
      if (items.length >= 3) break;
    }

    if (items.length === 0) return null;
    const out = {
      label: items.map((i) => i.label).join(" / "),
      selector: items[items.length - 1].selector
    };
    if (items.length > 1) {
      out.selectors = items.map((i) => i.selector);
    }
    return out;
  }

  function findNearestHeading(el) {
    if (!el) return "";
    const container = el.closest?.("section, .panel, .flow-stage, .card-panel, article");
    if (container) {
      const h = container.querySelector("h1, h2, h3");
      if (h) return (h.textContent || "").replace(/\s+/g, " ").trim().slice(0, 100);
    }
    let cur = el;
    while (cur && cur !== document.body) {
      let prev = cur.previousElementSibling;
      while (prev) {
        if (/^H[1-4]$/.test(prev.tagName)) {
          return (prev.textContent || "").replace(/\s+/g, " ").trim().slice(0, 100);
        }
        const innerH = prev.querySelector?.("h1, h2, h3");
        if (innerH) return (innerH.textContent || "").replace(/\s+/g, " ").trim().slice(0, 100);
        prev = prev.previousElementSibling;
      }
      cur = cur.parentElement;
    }
    return "";
  }

  function captureAnchor(el, clientX, clientY) {
    const rect = el.getBoundingClientRect();
    const rx = rect.width > 0 ? Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) : 0.5;
    const ry = rect.height > 0 ? Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)) : 0.5;
    const rawText = (el.textContent || "").replace(/\s+/g, " ").trim();
    const rawHtml = (el.outerHTML || "").replace(/\s+/g, " ").trim();
    const ephemeralContainer = findEphemeralContainer(el);

    const result = {
      anchor: {
        selector: buildSelector(el),
        tag: el.tagName ? el.tagName.toLowerCase() : "unknown",
        heading: findNearestHeading(el),
        text: rawText.slice(0, 160),
        html: rawHtml.slice(0, 260)
      },
      tab: detectActiveTab(),
      relPos: { rx: Number(rx.toFixed(4)), ry: Number(ry.toFixed(4)) },
      pagePos: {
        x: Math.round(clientX + window.scrollX),
        y: Math.round(clientY + window.scrollY),
        viewportW: window.innerWidth,
        viewportH: window.innerHeight
      }
    };
    if (ephemeralContainer) result.ephemeral = true;
    return result;
  }

  function findAnchoredElement(note) {
    const anchor = note?.anchor;
    if (!anchor) return null;

    // Never bleed Tab A's pin onto Tab B
    const curTab = detectActiveTab();
    if (note.tab?.label && curTab?.label && note.tab.label !== curTab.label) {
      return null;
    }

    if (anchor.selector) {
      try {
        const direct = document.querySelector(anchor.selector);
        if (direct && !isOwnElement(direct)) {
          // If the exact element is still in the DOM (e.g. a hidden tab panel),
          // return it only when visible — do NOT fall through to text-matching another tab.
          return isElementVisible(direct) ? direct : null;
        }
      } catch {
        // Invalid selector syntax — fall through to tag + text matching
      }
    }

    // Resilient fallback (especially for AI-authored pins & shifted DOM): match visible element by tag + text
    const needle = String(anchor.text || "").replace(/\s+/g, " ").trim().toLowerCase();
    const tag = String(anchor.tag || "").trim().toLowerCase();
    if (!needle && !tag) return null;

    const querySel = tag && /^[a-z][a-z0-9-]*$/i.test(tag)
      ? tag
      : "button, a, h1, h2, h3, h4, h5, h6, p, label, li, th, td, input, textarea, [role='button'], [role='tab'], section, article, div, span";

    let candidates;
    try {
      candidates = document.querySelectorAll(querySel);
    } catch {
      return null;
    }

    const headingNeedle = String(anchor.heading || "").replace(/\s+/g, " ").trim().toLowerCase();
    let bestEl = null;
    let bestScore = -1;

    for (const el of candidates) {
      if (!isElementVisible(el)) continue;
      // An ephemeral popover pin must only re-attach inside an open ephemeral overlay
      if (note.ephemeral && !findEphemeralContainer(el)) continue;

      const elText = (el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
      if (needle) {
        if (!elText) continue;
        let score = 0;
        if (elText === needle) {
          score = 100;
        } else if (elText.includes(needle)) {
          // Prefer tightest leaf element over giant page containers
          score = Math.max(10, 80 - Math.min(70, (elText.length - needle.length) / 3));
        } else if (needle.length >= 8 && needle.includes(elText) && elText.length >= 4) {
          score = 45;
        } else {
          continue;
        }
        if (tag && el.tagName.toLowerCase() === tag) score += 15;
        if (headingNeedle) {
          const h = findNearestHeading(el).toLowerCase();
          if (h && (h === headingNeedle || h.includes(headingNeedle))) score += 12;
        }
        if (score > bestScore) {
          bestScore = score;
          bestEl = el;
        }
      } else if (tag && el.tagName.toLowerCase() === tag) {
        bestEl = el;
        break;
      }
    }

    return bestEl;
  }

  function computeNoteScreenPos(note) {
    // Canvas-only region note (no specific element underneath)
    if (note.region && (!note.anchor?.selector || note.anchor.selector === "body")) {
      const curTab = detectActiveTab();
      if (note.tab?.label && curTab?.label && note.tab.label !== curTab.label) {
        return { visible: false, anchored: false, x: 0, y: 0, el: null };
      }
      if (note.ephemeral) {
        return { visible: false, anchored: false, x: 0, y: 0, el: null };
      }
      return {
        visible: true,
        anchored: true,
        x: (note.pagePos?.x || 60) - window.scrollX,
        y: (note.pagePos?.y || 60) - window.scrollY,
        el: null
      };
    }

    const el = findAnchoredElement(note);
    if (el) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        return { visible: false, anchored: true, x: 0, y: 0, el };
      }
      const rx = typeof note.relPos?.rx === "number" ? note.relPos.rx : 0.5;
      const ry = typeof note.relPos?.ry === "number" ? note.relPos.ry : 0.5;
      return {
        visible: true,
        anchored: true,
        x: rect.left + rect.width * rx,
        y: rect.top + rect.height * ry,
        el
      };
    }

    // Never render ghost pins at stale pixel coordinates when the target is closed or off-view.
    // The note stays safely accessible in the Notes drawer (with its captured snapshot if any).
    return { visible: false, anchored: false, x: 0, y: 0, el: null };
  }

  // --- Highlight Helpers ---
  function showHoverHighlight(el) {
    if (!el || el === document.body || el === document.documentElement) {
      hoverBox.style.display = "none";
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) {
      hoverBox.style.display = "none";
      return;
    }
    hoverBox.style.display = "block";
    hoverBox.style.left = `${r.left}px`;
    hoverBox.style.top = `${r.top}px`;
    hoverBox.style.width = `${r.width}px`;
    hoverBox.style.height = `${r.height}px`;
    hoverTag.textContent = formatShortTarget(el);
    hoverTag.style.top = r.top < 26 ? `${r.height + 4}px` : "-22px";
  }

  function showSelectedHighlightForNote(note) {
    if (!note || !state.enabled || state.hidden) {
      selectedBox.style.display = "none";
      return;
    }
    const el = findAnchoredElement(note);
    if (!el || el === document.body || el === document.documentElement) {
      selectedBox.style.display = "none";
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) {
      selectedBox.style.display = "none";
      return;
    }
    selectedBox.style.display = "block";
    selectedBox.style.left = `${r.left}px`;
    selectedBox.style.top = `${r.top}px`;
    selectedBox.style.width = `${r.width}px`;
    selectedBox.style.height = `${r.height}px`;
  }

  // --- Markdown Export & Agent Reply Import ---
  function buildMarkdown() {
    const fileLabel = pageKey;
    const now = new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC";
    const open = state.notes.filter((n) => n.status === "open");
    const addressed = state.notes.filter((n) => n.status === "addressed");
    const resolved = state.notes.filter((n) => n.status === "resolved");

    const counts = [
      `${open.length} open`,
      addressed.length > 0 ? `${addressed.length} addressed` : null,
      resolved.length > 0 ? `${resolved.length} resolved` : null
    ]
      .filter(Boolean)
      .join(" · ");

    const lines = [
      `# Page Notes — ${fileLabel}`,
      "",
      `> Source: \`${fileLabel}\` · Round ${state.round} · ${counts} · Updated: ${now}`,
      ""
    ];

    const pushNote = (n) => {
      const tabPart = n.tab?.label ? ` · View/Tab: ${n.tab.label}` : "";
      const prefix = n.author === "agent" ? "A" : "C";
      const authorTag = n.author === "agent" ? " [agent]" : "";
      const tag = n.status === "addressed" ? " [addressed]" : "";
      lines.push(`### ${prefix}${n.num}${authorTag}${tag}${tabPart}`, "");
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
      } else if (n.reply) {
        lines.push(`- **Agent reply**: ${n.reply}`);
      }
      if (n.ephemeral) lines.push(`- **Context**: ephemeral popover / overlay`);
      if (n.anchor?.heading) lines.push(`- **Section**: ${n.anchor.heading}`);
      if (n.anchor?.selector) {
        const rx = `${Math.round((n.relPos?.rx ?? 0.5) * 100)}%`;
        const ry = `${Math.round((n.relPos?.ry ?? 0.5) * 100)}%`;
        lines.push(`- **Element**: \`${n.anchor.selector}\` (offset ${rx}, ${ry})`);
      }
      if (n.anchor?.text) lines.push(`- **Element text**: "${n.anchor.text}"`);
      if (n.anchor?.html) lines.push(`- **HTML snippet**: \`${n.anchor.html.replace(/`/g, "'")}\``);
      if (Array.isArray(n.region?.elements) && n.region.elements.length > 0) {
        const summary = n.region.elements
          .map((e) => (e.text ? `\`${e.selector}\` ("${e.text.slice(0, 48)}")` : `\`${e.selector}\``))
          .join("; ");
        lines.push(`- **Region elements**: ${summary}`);
      }
      if (n.snapshotFile) {
        lines.push(`- **Snapshot**: ![${prefix}${n.num} snapshot](./${n.snapshotFile})`);
      }
      lines.push("");
    };

    if (open.length > 0) {
      lines.push("## Open Notes", "");
      open.forEach(pushNote);
    }
    if (addressed.length > 0) {
      lines.push("## Addressed (Awaiting Review)", "");
      addressed.forEach(pushNote);
    }
    if (open.length === 0 && addressed.length === 0) {
      lines.push("_No open notes in the current round._", "");
    }

    lines.push(
      `<!-- To send replies back to Blot, include a JSON block like: [{"num":1,"status":"addressed","reply":"What you changed"}] -->`,
      ""
    );
    return lines.join("\n");
  }

  function applyAgentRepliesText(rawText) {
    const text = String(rawText || "").trim();
    if (!text) return 0;

    // Extract JSON array from a fenced block or raw JSON anywhere in the pasted response
    const candidates = [];
    const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
    let m;
    while ((m = fenceRe.exec(text)) !== null) {
      candidates.push(m[1].trim());
    }
    candidates.push(text);
    const bracketMatch = text.match(/\[[\s\S]*\]/);
    if (bracketMatch) candidates.push(bracketMatch[0]);

    let items = null;
    for (const cand of candidates) {
      try {
        const parsed = JSON.parse(cand);
        if (Array.isArray(parsed)) {
          items = parsed;
          break;
        }
        if (parsed && Array.isArray(parsed.replies)) {
          items = parsed.replies;
          break;
        }
        if (parsed && Array.isArray(parsed.notes)) {
          items = parsed.notes;
          break;
        }
      } catch {
        // try next candidate
      }
    }

    if (!items) return -1;

    const now = new Date().toISOString();
    let updated = 0;
    for (const item of items) {
      const refNum =
        typeof item.num === "number"
          ? item.num
          : Number(String(item.id || item.note || item.num || "").replace(/^[ca]/i, ""));
      const note =
        state.notes.find((n) => Number(n.num) === refNum) ||
        state.notes.find((n) => n.id === item.id);
      if (!note) continue;
      if (typeof item.reply === "string" && item.reply.trim()) {
        const cleanReply = item.reply.trim();
        if (!Array.isArray(note.messages)) note.messages = [];
        if (note.messages.length === 0 && note.text) {
          note.messages.push({ author: note.author || "human", text: note.text, at: note.createdAt || now });
        }
        note.messages.push({ author: "agent", text: cleanReply, at: now });
        note.reply = cleanReply;
        note.repliedAt = now;
      }
      const nextStatus = ["open", "addressed", "resolved"].includes(item.status)
        ? item.status
        : "addressed";
      note.status = nextStatus;
      note.resolvedAt = nextStatus === "resolved" ? now : null;
      note.updatedAt = now;
      updated += 1;
    }

    if (updated > 0) {
      scheduleSave();
      renderAll();
    }
    return updated;
  }

  // --- Per-Origin Persisted Folder Handle (IndexedDB + File System Access API) ---
  const IDB_NAME = "blot-folders";
  const IDB_STORE = "handles";
  const originKey = location.protocol === "file:" ? "file-origin" : location.origin;

  function openHandleDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") return reject(new Error("no idb"));
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function savePersistedHandle(handle) {
    try {
      const db = await openHandleDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(handle, originKey);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // ignore if storage blocked
    }
  }

  async function loadPersistedHandle() {
    try {
      const db = await openHandleDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const req = tx.objectStore(IDB_STORE).get(originKey);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return null;
    }
  }

  async function writeTextToDir(dirHandle, filename, content) {
    const fh = await dirHandle.getFileHandle(filename, { create: true });
    const writable = await fh.createWritable();
    await writable.write(content);
    await writable.close();
  }

  async function writeBytesToDir(dirHandle, filename, bytes) {
    const fh = await dirHandle.getFileHandle(filename, { create: true });
    const writable = await fh.createWritable();
    await writable.write(bytes);
    await writable.close();
  }

  function stripSnapshotsFromNotes(notes) {
    return (notes || []).map((n) => {
      if (!n || !n.snapshot) return n;
      const copy = { ...n };
      delete copy.snapshot;
      return copy;
    });
  }

  async function readFromLinkedFolder(dirHandle) {
    try {
      const fh = await dirHandle.getFileHandle(`${sidecarBase}.notes.json`);
      const file = await fh.getFile();
      const parsed = JSON.parse(await file.text());
      return {
        round: Number(parsed.round) || 1,
        notes: Array.isArray(parsed.notes) ? parsed.notes.map(normalizeNote) : [],
        archive: Array.isArray(parsed.archive) ? parsed.archive : []
      };
    } catch {
      return null;
    }
  }

  async function syncToLinkedFolder(payload, targetIdentity = null) {
    if (!state.dirHandle) return false;
    const base = targetIdentity?.sidecarBase || sidecarBase;
    const fileLabel = targetIdentity?.pageKey || pageKey;
    try {
      for (const n of payload.notes || []) {
        if (!isSafeImageDataUrl(n.snapshot)) continue;
        const decoded = dataUrlToBytes(n.snapshot);
        if (!decoded) continue;
        const prefix = n.author === "agent" ? "a" : "c";
        const filename = `${base}-${prefix}${n.num}.${decoded.ext}`;
        await writeBytesToDir(state.dirHandle, filename, decoded.bytes);
        n.snapshotFile = filename;
      }
      const record = {
        schemaVersion: "1.1",
        file: fileLabel,
        round: payload.round,
        updatedAt: new Date().toISOString(),
        notes: stripSnapshotsFromNotes(payload.notes),
        archive: (payload.archive || []).map((r) => ({
          ...r,
          notes: stripSnapshotsFromNotes(r.notes)
        }))
      };
      await writeTextToDir(
        state.dirHandle,
        `${base}.notes.json`,
        JSON.stringify(record, null, 2) + "\n"
      );
      await writeTextToDir(state.dirHandle, `${base}.notes.md`, buildMarkdown());
      return true;
    } catch {
      return false;
    }
  }

  async function activateDirHandle(handle, fromUserGesture) {
    state.dirHandle = handle;
    state.pendingDirHandle = null;
    state.dirName = handle.name || "Folder";
    await savePersistedHandle(handle);

    const existing = await readFromLinkedFolder(handle);
    if (existing && (existing.notes.length > 0 || existing.archive.length > 0)) {
      state.round = existing.round;
      state.notes = existing.notes;
      state.archive = existing.archive;
      if (fromUserGesture) flashStatus(`Loaded ${state.dirName}`);
    } else if (state.notes.length > 0 || state.archive.length > 0) {
      await syncToLinkedFolder({
        round: state.round,
        notes: state.notes,
        archive: state.archive
      });
      if (fromUserGesture) flashStatus(`Synced ${state.dirName}`);
    } else if (fromUserGesture) {
      flashStatus(`Linked ${state.dirName}`);
    }
    renderAll();
  }

  async function restorePersistedFolder() {
    if (!supportsFolderPicker) return;
    const saved = await loadPersistedHandle();
    if (!saved) return;
    try {
      const perm = await saved.queryPermission({ mode: "readwrite" });
      if (perm === "granted") {
        await activateDirHandle(saved, false);
      } else {
        state.pendingDirHandle = saved;
        state.dirName = saved.name || "Folder";
        renderDrawer();
      }
    } catch {
      // ignore stale handle
    }
  }

  async function reconnectFolder() {
    if (!state.pendingDirHandle) return linkFolder();
    try {
      const perm = await state.pendingDirHandle.requestPermission({ mode: "readwrite" });
      if (perm === "granted") {
        await activateDirHandle(state.pendingDirHandle, true);
      }
    } catch {
      await linkFolder();
    }
  }

  async function linkFolder() {
    if (!supportsFolderPicker) return;
    try {
      const handle = await window.showDirectoryPicker({ mode: "readwrite" });
      await activateDirHandle(handle, true);
    } catch {
      // Cancelled
    }
  }

  async function reloadFromLinkedFolder() {
    if (!state.dirHandle) return;
    const existing = await readFromLinkedFolder(state.dirHandle);
    if (!existing) return;
    state.round = existing.round;
    state.notes = existing.notes;
    state.archive = existing.archive;
    renderAll();
    flashStatus("Synced");
  }

  // --- Persistence ---
  let saveTimer = null;
  function flashStatus(msg) {
    dockStatusEl.textContent = msg;
    dockStatusEl.style.display = msg ? "inline" : "none";
    clearTimeout(flashStatus._t);
    if (msg) {
      flashStatus._t = setTimeout(() => {
        dockStatusEl.style.display = "none";
      }, 2000);
    }
  }

  function applyLoadedPayload(data) {
    if (!data) return;
    if (Array.isArray(data)) {
      state.notes = data.map(normalizeNote);
    } else if (typeof data === "object") {
      state.round = Number(data.round) || 1;
      state.notes = Array.isArray(data.notes) ? data.notes.map(normalizeNote) : [];
      state.archive = Array.isArray(data.archive) ? data.archive : [];
    }
  }

  async function loadNotes() {
    if (isServerBacked) {
      try {
        const res = await fetch(`/__blot/notes?file=${encodeURIComponent(targetFile)}`, {
          cache: "no-store"
        });
        if (res.ok) {
          applyLoadedPayload(await res.json());
          renderAll();
          return;
        }
      } catch {
        // fallback
      }
    }

    if (hasChromeStorage) {
      try {
        const res = await chrome.storage.local.get(storageKey);
        if (res && res[storageKey]) {
          applyLoadedPayload(res[storageKey]);
          renderAll();
          return;
        }
      } catch {
        // fallback
      }
    }

    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) applyLoadedPayload(JSON.parse(raw));
    } catch {
      // ignore
    }
    renderAll();
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persistNow, 150);
  }

  const hasChromeRuntime =
    typeof chrome !== "undefined" && Boolean(chrome.runtime?.sendMessage);

  function sendRuntimeMsg(msg) {
    return new Promise((resolve) => {
      if (!hasChromeRuntime) return resolve(null);
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime?.lastError) return resolve(null);
          resolve(res || null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  function triggerPulse(ids) {
    if (!Array.isArray(ids) || ids.length === 0) return;
    for (const id of ids) state.pulsingIds.add(id);
    setTimeout(() => {
      for (const id of ids) state.pulsingIds.delete(id);
      renderPins();
    }, 1800);
  }

  function applyIncomingHubPage(event) {
    const incoming = event?.page;
    if (!incoming || incoming.pageKey !== pageKey) return;

    state.hubConnected = true;
    if (incoming.tag) state.hubTag = incoming.tag;

    const localById = new Map(state.notes.map((n) => [n.id, n]));
    const activeNoteId = state.activeNoteId;
    const activeDraft = activeNoteId ? popTextEl.value : "";
    const activeWasThread = activeNoteId ? isThreadMode(getNote(activeNoteId)) : false;

    const mergedNotes = (incoming.notes || []).map((raw) => {
      const n = normalizeNote(raw);
      const local = localById.get(n.id);
      if (local?.snapshot && !n.snapshot) n.snapshot = local.snapshot;
      return n;
    });

    state.round = Number(incoming.round) || state.round;
    state.notes = mergedNotes;
    if (Array.isArray(incoming.archive)) state.archive = incoming.archive;

    // Cache locally without echoing back to hub
    const cachePayload = { round: state.round, notes: state.notes, archive: state.archive };
    if (hasChromeStorage) {
      chrome.storage.local.set({ [storageKey]: cachePayload }).catch(() => {});
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify(cachePayload));
    } catch {
      // ignore
    }

    if (event.updatedIds?.length) triggerPulse(event.updatedIds);

    // If user currently has that note open, preserve unsaved text / switch into thread mode seamlessly
    if (activeNoteId) {
      const updatedActive = getNote(activeNoteId);
      if (!updatedActive) {
        state.activeNoteId = null;
        hidePopover();
      } else if (isThreadMode(updatedActive) && !activeWasThread) {
        popTextEl.value = "";
      } else if (activeDraft) {
        popTextEl.value = activeDraft;
      }
    }

    state.hidden = false;
    renderAll();

    if (event.kind === "reply" && event.updatedIds?.length) {
      const first = getNote(event.updatedIds[0]);
      flashStatus(first ? `Agent replied · ${noteLabel(first)}` : "Agent replied");
    } else if (event.kind === "add" && event.updatedIds?.length) {
      const cnt = event.updatedIds.length;
      flashStatus(cnt === 1 ? "Agent added a pin" : `Agent added ${cnt} pins`);
    } else if (event.kind === "resolve") {
      flashStatus("Agent updated status");
    }
  }

  async function syncWithHub(payload, targetIdentity = null) {
    if (!hasChromeRuntime || isServerBacked) return false;
    const res = await sendRuntimeMsg({
      type: "BLOT_HUB_SYNC",
      payload: {
        pageKey: targetIdentity?.pageKey || pageKey,
        url: location.href,
        title: document.title || "",
        round: payload.round,
        notes: payload.notes,
        archive: payload.archive
      }
    });
    const wasConnected = state.hubConnected;
    state.hubConnected = Boolean(res?.connected);
    if (res?.tag) state.hubTag = res.tag;
    if (state.hubConnected && state.showMcpSetup) {
      state.showMcpSetup = false;
      flashStatus("Connected to MCP");
    }
    if (wasConnected !== state.hubConnected || res?.tag) {
      renderDock();
      if (state.drawerOpen) renderDrawer();
    }
    return state.hubConnected;
  }

  async function pullFromHub() {
    if (!hasChromeRuntime || isServerBacked) return;
    const res = await sendRuntimeMsg({ type: "BLOT_HUB_PULL", pageKey });
    state.hubConnected = Boolean(res?.connected);
    if (!state.hubConnected) {
      renderDock();
      if (state.drawerOpen) renderDrawer();
      return;
    }
    if (state.showMcpSetup) {
      state.showMcpSetup = false;
      flashStatus("Connected to MCP");
    }
    const remote = res.page;
    if (remote?.tag) state.hubTag = remote.tag;

    if (remote && (remote.notes?.length > 0 || remote.archive?.length > 0)) {
      const remoteUpdated = Date.parse(remote.updatedAt || "") || 0;
      const localLatest = state.notes.reduce(
        (m, n) => Math.max(m, Date.parse(n.updatedAt || "") || 0),
        0
      );
      if (state.notes.length === 0 || remoteUpdated >= localLatest) {
        const localById = new Map(state.notes.map((n) => [n.id, n]));
        state.round = Number(remote.round) || state.round;
        state.notes = (remote.notes || []).map((raw) => {
          const n = normalizeNote(raw);
          const local = localById.get(n.id);
          if (local?.snapshot && !n.snapshot) n.snapshot = local.snapshot;
          return n;
        });
        if (Array.isArray(remote.archive)) state.archive = remote.archive;
        renderAll();
        return;
      }
    }

    // Register this tab with the hub so it gets its #tag and appears in blot_list_notes
    await syncWithHub({ round: state.round, notes: state.notes, archive: state.archive });
    renderAll();
  }

  async function persistNow(override = null) {
    const targetStorageKey = override?.storageKey || storageKey;
    const targetSidecarBase = override?.sidecarBase || sidecarBase;
    const targetPageKey = override?.pageKey || pageKey;
    const payload = override?.payload || {
      round: state.round,
      notes: state.notes,
      archive: state.archive
    };

    if (hasChromeStorage) {
      try {
        await chrome.storage.local.set({ [targetStorageKey]: payload });
      } catch {
        try {
          await chrome.storage.local.set({
            [targetStorageKey]: {
              ...payload,
              notes: stripSnapshotsFromNotes(payload.notes)
            }
          });
        } catch {
          // ignore
        }
      }
    }
    try {
      localStorage.setItem(targetStorageKey, JSON.stringify(payload));
    } catch {
      try {
        localStorage.setItem(
          targetStorageKey,
          JSON.stringify({
            ...payload,
            notes: stripSnapshotsFromNotes(payload.notes),
            archive: (payload.archive || []).map((r) => ({
              ...r,
              notes: stripSnapshotsFromNotes(r.notes)
            }))
          })
        );
      } catch {
        // ignore
      }
    }

    if (isServerBacked) {
      try {
        const res = await fetch(`/__blot/notes?file=${encodeURIComponent(targetFile)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        if (res.ok) flashStatus("Saved");
      } catch {
        flashStatus("Save failed");
      }
      return;
    }

    let syncedFolder = false;
    if (state.dirHandle) {
      syncedFolder = await syncToLinkedFolder(payload, {
        sidecarBase: targetSidecarBase,
        pageKey: targetPageKey
      });
    }

    const syncedHub = await syncWithHub(payload, { pageKey: targetPageKey });
    if (syncedHub) {
      flashStatus("Synced");
    } else if (state.dirHandle) {
      flashStatus(syncedFolder ? "Synced" : "Sync failed");
    } else {
      flashStatus("Saved");
    }
  }

  window.addEventListener("focus", () => {
    if (state.enabled && state.dirHandle && !state.activeNoteId) {
      reloadFromLinkedFolder();
    }
  });

  // --- Lifecycle Actions ---
  function nextNoteNum() {
    let max = 0;
    for (const n of state.notes) max = Math.max(max, Number(n.num) || 0);
    return max + 1;
  }

  function getNote(id) {
    return state.notes.find((n) => n.id === id) || null;
  }

  function setNoteStatus(noteId, nextStatus) {
    const note = getNote(noteId);
    if (!note) return;
    if (state.activeNoteId === noteId) {
      const trimmed = popTextEl.value.trim();
      if (trimmed) {
        if (isThreadMode(note)) {
          appendHumanThreadReply(note, trimmed);
          popTextEl.value = "";
        } else {
          note.text = trimmed;
          if (!Array.isArray(note.messages) || note.messages.length === 0) {
            note.messages = [{ author: note.author || "human", text: trimmed, at: new Date().toISOString() }];
          } else {
            note.messages[0].text = trimmed;
          }
        }
      }
    }
    const now = new Date().toISOString();
    note.status = nextStatus;
    note.updatedAt = now;
    note.resolvedAt = nextStatus === "resolved" ? now : null;
    if (nextStatus === "resolved" && state.activeNoteId === noteId) {
      state.activeNoteId = null;
      hidePopover();
    }
    scheduleSave();
    renderAll();
  }

  function appendHumanThreadReply(note, text) {
    const clean = String(text || "").trim();
    if (!note || !clean) return false;
    const now = new Date().toISOString();
    if (!Array.isArray(note.messages)) note.messages = [];
    if (note.messages.length === 0 && note.text) {
      note.messages.push({ author: note.author || "human", text: note.text, at: note.createdAt || now });
    }
    note.messages.push({ author: "human", text: clean, at: now });
    note.status = "open";
    note.resolvedAt = null;
    note.updatedAt = now;
    return true;
  }

  function resolveAllAddressed() {
    const now = new Date().toISOString();
    let count = 0;
    for (const n of state.notes) {
      if (n.status === "addressed") {
        n.status = "resolved";
        n.resolvedAt = now;
        n.updatedAt = now;
        count += 1;
      }
    }
    if (count > 0) {
      if (state.activeNoteId && getNote(state.activeNoteId)?.status === "resolved") {
        state.activeNoteId = null;
        hidePopover();
      }
      scheduleSave();
      renderAll();
      flashStatus(`Resolved ${count}`);
    }
  }

  function archiveAndStartNextRound() {
    if (state.notes.length === 0) return;
    const openCount = state.notes.filter((n) => n.status === "open").length;
    if (
      openCount > 0 &&
      !window.confirm(
        `Archive Round ${state.round} (${openCount} still open) and start Round ${state.round + 1}?`
      )
    ) {
      return;
    }

    if (state.activeNoteId) closeNoteEditor();
    state.archive.unshift({
      round: state.round,
      archivedAt: new Date().toISOString(),
      notes: state.notes
    });
    state.round += 1;
    state.notes = [];
    state.activeNoteId = null;
    hidePopover();
    scheduleSave();
    renderAll();
    flashStatus(`Round ${state.round}`);
  }

  let pinDrag = null;
  let suppressNextClick = false;
  let creatingPin = false;

  function setPinMode(on) {
    state.pinMode = Boolean(on);
    btnPin.classList.toggle("active", state.pinMode);
    document.documentElement.style.cursor = state.pinMode ? "crosshair" : "";
    if (!state.pinMode) {
      pinDrag = null;
      hoverBox.style.display = "none";
      dragBox.style.display = "none";
    }
  }

  function setEnabled(nextEnabled) {
    state.enabled = Boolean(nextEnabled);
    host.style.display = state.enabled ? "block" : "none";
    if (!state.enabled) {
      if (state.activeNoteId) closeNoteEditor();
      setPinMode(false);
      selectedBox.style.display = "none";
      sendRuntimeMsg({ type: "BLOT_HUB_UNREGISTER" });
    } else {
      pullFromHub();
      renderAll();
    }
    return state.enabled;
  }

  window.__blotToggle = () => setEnabled(!state.enabled);

  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === "BLOT_TOGGLE") {
        sendResponse({ enabled: setEnabled(!state.enabled) });
      } else if (msg?.type === "BLOT_STATE") {
        sendResponse({ enabled: state.enabled });
      } else if (msg?.type === "BLOT_HUB_STATUS") {
        const nextConnected = Boolean(msg.connected);
        const changed = state.hubConnected !== nextConnected;
        state.hubConnected = nextConnected;
        if (nextConnected && state.enabled) {
          pullFromHub();
        } else if (changed) {
          renderDock();
          if (state.drawerOpen) renderDrawer();
        }
      } else if (msg?.type === "BLOT_HUB_EVENT") {
        if (state.enabled) applyIncomingHubPage(msg.event);
      }
    });
  }

  // --- Rendering ---
  function renderDock() {
    const openCount = state.notes.filter((n) => n.status === "open").length;
    const addressedCount = state.notes.filter((n) => n.status === "addressed").length;
    dockCountEl.textContent = String(openCount + addressedCount);
    dockLiveDot.style.display = state.hubConnected ? "inline-block" : "none";
    dockAddressedDot.style.display = addressedCount > 0 ? "inline-block" : "none";
    btnPin.classList.toggle("active", state.pinMode);
    btnDrawer.classList.toggle("active", state.drawerOpen);
    btnHide.classList.toggle("active", state.hidden);
    btnHide.innerHTML = `${state.hidden ? "Show" : "Hide"} <span class="kbd">H</span>`;
  }

  function renderDrawerMenu() {
    drawerMenuEl.classList.toggle("open", state.menuOpen);
    if (!state.menuOpen) return;
    drawerMenuEl.replaceChildren();

    const addItem = (label, onClick, { disabled = false } = {}) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "menu-item";
      btn.textContent = label;
      btn.disabled = disabled;
      btn.addEventListener("click", () => {
        state.menuOpen = false;
        drawerMenuEl.classList.remove("open");
        onClick();
      });
      drawerMenuEl.appendChild(btn);
    };
    const addSep = () => {
      const sep = document.createElement("div");
      sep.className = "menu-sep";
      drawerMenuEl.appendChild(sep);
    };

    addItem("Copy as Markdown", copyMarkdown, { disabled: state.notes.length === 0 });
    addItem("Paste agent replies…", openPasteRepliesBox);
    addItem(`Download ${sidecarBase}.notes.md`, downloadMarkdown, { disabled: state.notes.length === 0 });

    if (supportsFolderPicker) {
      addSep();
      if (state.dirHandle) {
        addItem(`Sync folder (${state.dirName})`, reloadFromLinkedFolder);
        addItem("Change linked folder…", linkFolder);
      } else if (state.pendingDirHandle) {
        addItem(`Reconnect folder (${state.dirName})`, reconnectFolder);
        addItem("Change linked folder…", linkFolder);
      } else {
        addItem("Link local folder…", linkFolder);
      }
    }

    addSep();
    addItem(`Archive Round ${state.round} & start Round ${state.round + 1}`, archiveAndStartNextRound, {
      disabled: state.notes.length === 0
    });
  }

  const MCP_SETUP_OPTIONS = [
    {
      id: "agent",
      label: "Ask agent",
      hint: "Paste into any AI chat (T3 Code, Cursor, Claude, Antigravity) to auto-configure.",
      snippet:
        'Add the Blot MCP server (command: "npx", args: ["-y", "github:cushmachine/blot", "mcp"]) to my MCP config so you can read and reply to my live Chrome page notes.'
    },
    {
      id: "claude",
      label: "Claude Code",
      hint: "Run once in your terminal, then start a new Claude session.",
      snippet: "claude mcp add blot -- npx -y github:cushmachine/blot mcp"
    },
    {
      id: "codex",
      label: "Codex",
      hint: "Run once in your terminal, then start a new Codex session.",
      snippet: "codex mcp add blot -- npx -y github:cushmachine/blot mcp"
    },
    {
      id: "json",
      label: "JSON",
      hint: "Add to your MCP config file (mcp.json / mcp_config.json).",
      snippet: JSON.stringify(
        {
          mcpServers: {
            blot: {
              command: "npx",
              args: ["-y", "github:cushmachine/blot", "mcp"]
            }
          }
        },
        null,
        2
      )
    }
  ];

  function renderMcpSetupCard() {
    if (!state.showMcpSetup || state.hubConnected || isServerBacked) {
      mcpSetupEl.style.display = "none";
      return;
    }
    mcpSetupEl.style.display = "flex";
    mcpSetupEl.replaceChildren();

    const head = document.createElement("div");
    head.className = "mcp-setup-head";
    const title = document.createElement("span");
    title.className = "mcp-setup-title";
    title.textContent = "Connect your AI agent (one-time)";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "icon-btn";
    setSvgIcon(closeBtn, ICONS.close);
    closeBtn.title = "Close setup";
    closeBtn.addEventListener("click", () => {
      state.showMcpSetup = false;
      renderDrawer();
    });
    head.appendChild(title);
    head.appendChild(closeBtn);
    mcpSetupEl.appendChild(head);

    const desc = document.createElement("p");
    desc.className = "mcp-setup-desc";
    desc.textContent = "Once connected, your agent reads pins and replies live on this page (requires Node 22+).";
    mcpSetupEl.appendChild(desc);

    const tabs = document.createElement("div");
    tabs.className = "mcp-tabs";
    const activeOpt = MCP_SETUP_OPTIONS.find((o) => o.id === state.mcpTab) || MCP_SETUP_OPTIONS[0];
    for (const opt of MCP_SETUP_OPTIONS) {
      const t = document.createElement("button");
      t.type = "button";
      t.className = `mcp-tab${opt.id === activeOpt.id ? " active" : ""}`;
      t.textContent = opt.label;
      t.addEventListener("click", () => {
        state.mcpTab = opt.id;
        renderMcpSetupCard();
      });
      tabs.appendChild(t);
    }
    mcpSetupEl.appendChild(tabs);

    const hint = document.createElement("p");
    hint.className = "mcp-setup-desc";
    hint.textContent = activeOpt.hint;
    mcpSetupEl.appendChild(hint);

    const pre = document.createElement("pre");
    pre.className = "mcp-code";
    pre.textContent = activeOpt.snippet;
    mcpSetupEl.appendChild(pre);

    const foot = document.createElement("div");
    foot.className = "mcp-setup-foot";

    const wait = document.createElement("span");
    wait.className = "mcp-wait";
    const dot = document.createElement("span");
    dot.className = "dot-wait";
    wait.appendChild(dot);
    wait.appendChild(document.createTextNode("Waiting for MCP…"));
    foot.appendChild(wait);

    const rightBtns = document.createElement("div");
    rightBtns.style.cssText = "display:inline-flex; gap:5px;";

    const checkBtn = document.createElement("button");
    checkBtn.type = "button";
    checkBtn.className = "text-btn";
    checkBtn.textContent = "Check";
    checkBtn.addEventListener("click", async () => {
      await pullFromHub();
      if (!state.hubConnected) flashStatus("Not running yet");
    });

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "text-btn primary";
    copyBtn.textContent = activeOpt.id === "agent" ? "Copy prompt" : "Copy";
    copyBtn.addEventListener("click", () => {
      navigator.clipboard?.writeText(activeOpt.snippet).then(
        () => {
          copyBtn.textContent = "Copied";
          flashStatus("Copied setup");
          setTimeout(() => {
            copyBtn.textContent = activeOpt.id === "agent" ? "Copy prompt" : "Copy";
          }, 1400);
        },
        () => flashStatus("Copy blocked")
      );
    });

    rightBtns.appendChild(checkBtn);
    rightBtns.appendChild(copyBtn);
    foot.appendChild(rightBtns);
    mcpSetupEl.appendChild(foot);
  }

  function renderDrawer() {
    drawer.classList.toggle("open", state.drawerOpen);
    if (!state.drawerOpen) {
      state.menuOpen = false;
      drawerMenuEl.classList.remove("open");
      return;
    }

    const open = state.notes.filter((n) => n.status === "open");
    const addressed = state.notes.filter((n) => n.status === "addressed");
    const resolved = state.notes.filter((n) => n.status === "resolved");

    drawerTitleEl.textContent = `Round ${state.round}`;
    const summaryParts = [];
    if (open.length > 0) summaryParts.push(`${open.length} open`);
    if (addressed.length > 0) summaryParts.push(`${addressed.length} replied`);
    if (resolved.length > 0) summaryParts.push(`${resolved.length} resolved`);
    drawerMetaEl.textContent = summaryParts.join(" · ") || "empty";

    const activeCount = open.length + addressed.length;
    drawerShareBtn.disabled = activeCount === 0;
    drawerShareBtn.title =
      activeCount > 0
        ? `Copy 1-link share URL (${activeCount} ${activeCount === 1 ? "pin" : "pins"})`
        : "Add a note to share a link";

    renderDrawerMenu();

    // Show non-destructive banner when shared pins arrive on a page that already has local notes
    drawerShareBannerEl.innerHTML = "";
    if (state.pendingShare && Array.isArray(state.pendingShare.notes) && state.pendingShare.notes.length > 0) {
      drawerShareBannerEl.style.display = "flex";
      const msg = document.createElement("span");
      const cnt = state.pendingShare.notes.length;
      msg.textContent = `${cnt} shared ${cnt === 1 ? "pin" : "pins"} ready`;
      drawerShareBannerEl.appendChild(msg);

      const btns = document.createElement("div");
      btns.style.cssText = "display:inline-flex; gap:4px; flex-shrink:0;";

      const btnMerge = document.createElement("button");
      btnMerge.type = "button";
      btnMerge.className = "text-btn resolve";
      btnMerge.textContent = "Merge";
      btnMerge.addEventListener("click", () => applyPendingShare("merge"));

      const btnReplace = document.createElement("button");
      btnReplace.type = "button";
      btnReplace.className = "text-btn";
      btnReplace.textContent = "Replace";
      btnReplace.addEventListener("click", () => applyPendingShare("replace"));

      const btnDismiss = document.createElement("button");
      btnDismiss.type = "button";
      btnDismiss.className = "icon-btn";
      setSvgIcon(btnDismiss, ICONS.close);
      btnDismiss.title = "Dismiss shared pins";
      btnDismiss.addEventListener("click", () => applyPendingShare("dismiss"));

      btns.appendChild(btnMerge);
      btns.appendChild(btnReplace);
      btns.appendChild(btnDismiss);
      drawerShareBannerEl.appendChild(btns);
    } else {
      drawerShareBannerEl.style.display = "none";
    }

    // Show slim contextual banner ONLY when there are addressed or resolved items to act on
    drawerBannerEl.innerHTML = "";
    if (addressed.length > 0 || resolved.length > 0) {
      drawerBannerEl.style.display = "flex";
      if (addressed.length > 0) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "text-btn resolve";
        b.innerHTML = `${ICONS.check}<span>Resolve addressed (${addressed.length})</span>`;
        b.addEventListener("click", resolveAllAddressed);
        drawerBannerEl.appendChild(b);
      } else {
        drawerBannerEl.appendChild(document.createElement("span"));
      }
      if (resolved.length > 0) {
        const t = document.createElement("button");
        t.type = "button";
        t.className = "text-btn";
        t.textContent = state.showResolved ? `Hide resolved` : `Show resolved (${resolved.length})`;
        t.addEventListener("click", () => {
          state.showResolved = !state.showResolved;
          renderAll();
        });
        drawerBannerEl.appendChild(t);
      }
    } else {
      drawerBannerEl.style.display = "none";
    }

    pasteBoxEl.style.display = state.showPasteBox ? "flex" : "none";
    renderMcpSetupCard();

    const ordered = [...open, ...addressed, ...(state.showResolved ? resolved : [])];

    drawerBodyEl.innerHTML = "";
    if (ordered.length === 0) {
      const msg =
        resolved.length > 0
          ? `All notes in Round ${state.round} resolved. Archive to start Round ${state.round + 1}.`
          : `Press C and click anywhere on the page to add a note.`;
      drawerBodyEl.innerHTML = `<div class="empty">${msg}</div>`;
    } else {
      for (const n of ordered) {
        const row = document.createElement("div");
        const badgeCls = noteBadgeClass(n);
        row.className = `note-row ${badgeCls}`;
        const pillText = noteLabel(n);
        const pos = computeNoteScreenPos(n);
        const ctxLabel = n.ephemeral
          ? "popover"
          : n.region
            ? "region"
            : !pos.visible
              ? "off-view"
              : "";
        const rightMeta = n.tab?.label || n.anchor?.selector || n.anchor?.tag || "";

        const topEl = document.createElement("div");
        topEl.className = "note-row-top";

        const leftWrap = document.createElement("span");
        leftWrap.style.cssText = "display:inline-flex; align-items:center; gap:5px; flex-shrink:0;";
        const pillEl = document.createElement("span");
        pillEl.className = `note-pill ${badgeCls}`;
        pillEl.textContent = pillText;
        leftWrap.appendChild(pillEl);
        if (ctxLabel) {
          const ctxEl = document.createElement("span");
          ctxEl.className = "ctx-tag";
          ctxEl.textContent = ctxLabel;
          leftWrap.appendChild(ctxEl);
        }
        topEl.appendChild(leftWrap);

        const selEl = document.createElement("span");
        selEl.className = "note-row-selector";
        selEl.textContent = rightMeta;
        topEl.appendChild(selEl);
        row.appendChild(topEl);

        const textEl = document.createElement("div");
        textEl.className = "note-row-text";
        textEl.textContent = n.text || "(empty)";
        row.appendChild(textEl);

        if (isSafeImageDataUrl(n.snapshot)) {
          const thumb = document.createElement("img");
          thumb.className = "note-row-thumb";
          thumb.alt = `${pillText} snapshot`;
          thumb.src = n.snapshot;
          row.appendChild(thumb);
        }

        if (n.reply) {
          const replyEl = document.createElement("div");
          replyEl.className = "note-row-reply";
          const strong = document.createElement("strong");
          strong.textContent = "Agent: ";
          replyEl.appendChild(strong);
          replyEl.appendChild(document.createTextNode(n.reply));
          row.appendChild(replyEl);
        }

        row.addEventListener("mouseenter", () => showSelectedHighlightForNote(n));
        row.addEventListener("mouseleave", () => {
          showSelectedHighlightForNote(getNote(state.activeNoteId));
        });
        row.addEventListener("click", () => jumpToNote(n.id));
        drawerBodyEl.appendChild(row);
      }
    }

    if (state.archive.length > 0) {
      const toggleArch = document.createElement("button");
      toggleArch.type = "button";
      toggleArch.className = "archive-toggle";
      toggleArch.textContent = state.showArchive
        ? `▾ Past rounds (${state.archive.length})`
        : `▸ Past rounds (${state.archive.length})`;
      toggleArch.addEventListener("click", () => {
        state.showArchive = !state.showArchive;
        renderDrawer();
      });
      drawerBodyEl.appendChild(toggleArch);

      if (state.showArchive) {
        for (const r of state.archive) {
          const box = document.createElement("div");
          box.className = "archive-round";
          const dateStr = r.archivedAt ? r.archivedAt.slice(0, 10) : "";
          const items = (r.notes || [])
            .map(
              (n) =>
                `<div style="margin-top:4px;"><span style="font-family:var(--font-mono); font-weight:600;">C${n.num}</span> ${escapeHtml(n.text)}${
                  n.reply ? `<div style="color:#194d33; margin-left:10px;">↳ ${escapeHtml(n.reply)}</div>` : ""
                }</div>`
            )
            .join("");
          box.innerHTML = `<div style="font-weight:600; color:#424e63;">Round ${r.round} · ${(r.notes || []).length} notes${dateStr ? ` · ${dateStr}` : ""}</div>${items}`;
          drawerBodyEl.appendChild(box);
        }
      }
    }

    // Footer: clean live MCP status + clickable #tag (or minimal local status)
    drawerFootEl.replaceChildren();
    if (isServerBacked) {
      const label = document.createElement("span");
      label.style.cssText = "overflow:hidden; text-overflow:ellipsis; white-space:nowrap;";
      label.textContent = `${targetFile.replace(/\.html$/i, "")}.notes.md`;
      drawerFootEl.appendChild(label);
    } else if (state.hubConnected) {
      const left = document.createElement("span");
      left.className = "live-pill";
      const dot = document.createElement("span");
      dot.className = "dot-live";
      left.appendChild(dot);
      left.appendChild(document.createTextNode("Live with MCP"));
      drawerFootEl.appendChild(left);

      if (state.hubTag) {
        const tagBtn = document.createElement("button");
        tagBtn.type = "button";
        tagBtn.className = "tag-pill";
        tagBtn.textContent = `#${state.hubTag}`;
        tagBtn.title = "Click to copy short prompt for your AI agent";
        tagBtn.addEventListener("click", () => {
          const prompt = `Check my Blot notes for #${state.hubTag}`;
          navigator.clipboard?.writeText(prompt).then(
            () => flashStatus(`Copied #${state.hubTag}`),
            () => flashStatus(`#${state.hubTag}`)
          );
        });
        drawerFootEl.appendChild(tagBtn);
      }
    } else if (state.dirHandle || state.pendingDirHandle) {
      const label = document.createElement("span");
      label.style.cssText = "overflow:hidden; text-overflow:ellipsis; white-space:nowrap;";
      label.textContent = state.dirHandle
        ? `Folder: ${state.dirName}`
        : `Folder paused: ${state.dirName}`;
      drawerFootEl.appendChild(label);
      if (state.pendingDirHandle) {
        const btnReconnect = document.createElement("button");
        btnReconnect.type = "button";
        btnReconnect.className = "text-btn resolve";
        btnReconnect.textContent = "Reconnect";
        btnReconnect.addEventListener("click", reconnectFolder);
        drawerFootEl.appendChild(btnReconnect);
      }
    } else {
      const label = document.createElement("span");
      label.textContent = "Local only";
      drawerFootEl.appendChild(label);

      const btnMcp = document.createElement("button");
      btnMcp.type = "button";
      btnMcp.className = state.showMcpSetup ? "text-btn primary" : "text-btn";
      btnMcp.textContent = state.showMcpSetup ? "Hide setup" : "Connect MCP";
      btnMcp.title = "Connect your AI coding agent for live two-way sync";
      btnMcp.addEventListener("click", () => {
        state.showMcpSetup = !state.showMcpSetup;
        if (state.showMcpSetup) state.showPasteBox = false;
        renderDrawer();
      });
      drawerFootEl.appendChild(btnMcp);
    }
  }

  function renderPins() {
    pinsLayer.innerHTML = "";
    if (!state.enabled || state.hidden) {
      popover.style.display = "none";
      tooltip.style.display = "none";
      selectedBox.style.display = "none";
      return;
    }

    for (const n of state.notes) {
      if (n.status === "resolved" && !state.showResolved && state.activeNoteId !== n.id) {
        continue;
      }
      const pos = computeNoteScreenPos(n);
      if (!pos.visible) continue;

      const el = document.createElement("button");
      el.type = "button";
      const badgeCls = noteBadgeClass(n);
      const pulseCls = state.pulsingIds.has(n.id) ? " pulse" : "";
      el.className = `bubble ${badgeCls} ${state.activeNoteId === n.id ? "active" : ""}${pulseCls}`;
      el.textContent = noteLabel(n);
      el.dataset.noteId = n.id;
      el.style.left = `${pos.x}px`;
      el.style.top = `${pos.y}px`;
      el.setAttribute("aria-label", `Note ${noteLabel(n)}`);

      attachBubbleInteractions(el, n);
      pinsLayer.appendChild(el);
    }

    positionPopover();
    showSelectedHighlightForNote(getNote(state.activeNoteId || state.hoveredNoteId));
  }

  function renderPopoverThread(note) {
    popThreadEl.replaceChildren();
    if (!isThreadMode(note)) {
      popThreadEl.style.display = "none";
      return;
    }
    const msgs =
      Array.isArray(note.messages) && note.messages.length > 0
        ? note.messages
        : [
            ...(note.text ? [{ author: note.author || "human", text: note.text }] : []),
            ...(note.reply ? [{ author: "agent", text: note.reply }] : [])
          ];
    if (msgs.length === 0) {
      popThreadEl.style.display = "none";
      return;
    }
    popThreadEl.style.display = "flex";
    for (const m of msgs) {
      const box = document.createElement("div");
      const isAgent = m.author === "agent";
      box.className = `thread-msg ${isAgent ? "agent" : "human"}`;
      const who = document.createElement("div");
      who.className = "thread-who";
      who.textContent = isAgent ? "Agent" : "You";
      const body = document.createElement("div");
      body.textContent = m.text;
      box.appendChild(who);
      box.appendChild(body);
      popThreadEl.appendChild(box);
    }
    popThreadEl.scrollTop = popThreadEl.scrollHeight;
  }

  function positionPopover() {
    const note = getNote(state.activeNoteId);
    if (!note || !state.enabled || state.hidden) {
      popover.style.display = "none";
      return;
    }
    const pos = computeNoteScreenPos(note);
    popover.style.display = "block";
    popIdEl.textContent = noteLabel(note);
    popIdEl.className = `note-pill ${noteBadgeClass(note)}`;

    const showOffView = !pos.visible;
    popUnanchoredEl.textContent = note.ephemeral ? "popover closed" : "off-view";
    popUnanchoredEl.style.display = showOffView ? "inline-flex" : "none";

    const ctxText = note.ephemeral && pos.visible
      ? "popover"
      : note.region
        ? `region${note.region.elements?.length ? ` · ${note.region.elements.length}` : ""}`
        : "";
    popCtxTagEl.textContent = ctxText;
    popCtxTagEl.style.display = ctxText ? "inline-flex" : "none";

    if (isSafeImageDataUrl(note.snapshot)) {
      popThumbEl.src = note.snapshot;
      popThumbWrapEl.style.display = "block";
    } else {
      popThumbEl.removeAttribute("src");
      popThumbWrapEl.style.display = "none";
    }

    renderPopoverThread(note);
    const inThread = isThreadMode(note);
    popTextEl.placeholder = inThread
      ? "Reply to agent... (Enter to send)"
      : "Add a note... (Enter to save)";

    popAnchorEl.textContent = formatAnchorLabel(note);
    popAnchorEl.title = note.anchor?.selector || "";

    const hasSavedContent = Boolean((note.text && note.text.trim()) || (note.reply && note.reply.trim()));
    const isResolved = note.status === "resolved";
    popResolveBtn.style.display = !isResolved && hasSavedContent ? "inline-flex" : "none";
    popResolveBtn.className = note.status === "addressed" ? "text-btn resolve" : "text-btn";
    popReopenBtn.style.display = isResolved ? "inline-flex" : "none";
    popDoneBtn.style.display = isResolved ? "none" : "inline-flex";
    popDoneBtn.textContent = inThread ? (popTextEl.value.trim() ? "Send" : "Done") : "Done";

    const popW = 308;
    const popH = popover.offsetHeight || 190;
    let left;
    let top;
    if (pos.visible) {
      left = pos.x + 20;
      top = pos.y - 16;
      if (left + popW > window.innerWidth - 12) left = pos.x - popW - 20;
    } else {
      // Keep editor reachable even when an ephemeral popover closes or a note is off-view
      left = state.drawerOpen
        ? Math.max(12, window.innerWidth - 344 - 28 - popW)
        : Math.max(12, window.innerWidth - popW - 16);
      top = window.innerHeight - popH - 64;
    }
    if (left < 12) left = 12;
    if (top + popH > window.innerHeight - 64) top = window.innerHeight - popH - 64;
    if (top < 12) top = 12;

    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;
  }

  function openNoteEditor(noteId, focus = true) {
    const note = getNote(noteId);
    if (!note) return;
    state.activeNoteId = noteId;
    tooltip.style.display = "none";
    popTextEl.value = isThreadMode(note) ? "" : note.text || "";
    renderPins();
    if (focus) {
      setTimeout(() => {
        popTextEl.focus({ preventScroll: true });
        popTextEl.setSelectionRange(popTextEl.value.length, popTextEl.value.length);
      }, 0);
    }
  }

  function hidePopover() {
    if (document.activeElement === popTextEl) popTextEl.blur();
    popover.style.display = "none";
    selectedBox.style.display = "none";
  }

  function closeNoteEditor({ submitThreadReply = true } = {}) {
    if (!state.activeNoteId) return;
    const note = getNote(state.activeNoteId);
    if (note) {
      const trimmed = popTextEl.value.trim();
      if (isThreadMode(note)) {
        if (submitThreadReply && trimmed) {
          appendHumanThreadReply(note, trimmed);
          scheduleSave();
        }
      } else {
        if (!trimmed && !note.reply) {
          state.notes = state.notes.filter((n) => n.id !== note.id);
        } else {
          const now = new Date().toISOString();
          note.text = trimmed;
          note.updatedAt = now;
          if (!Array.isArray(note.messages) || note.messages.length === 0) {
            note.messages = [{ author: note.author || "human", text: trimmed, at: now }];
          } else {
            note.messages[0].text = trimmed;
          }
        }
        scheduleSave();
      }
    }
    popTextEl.value = "";
    state.activeNoteId = null;
    hidePopover();
    renderAll();
  }

  function jumpToNote(noteId) {
    const note = getNote(noteId);
    if (!note) return;
    state.hidden = false;

    const tabSelectors = Array.isArray(note.tab?.selectors) && note.tab.selectors.length > 0
      ? note.tab.selectors
      : note.tab?.selector
        ? [note.tab.selector]
        : [];
    for (const sel of tabSelectors) {
      try {
        const tabBtn = document.querySelector(sel);
        const alreadyActive =
          tabBtn &&
          (tabBtn.getAttribute("aria-selected") === "true" ||
            tabBtn.getAttribute("data-state") === "active" ||
            tabBtn.getAttribute("aria-current") === "page" ||
            tabBtn.getAttribute("aria-current") === "true" ||
            tabBtn.classList.contains("active"));
        if (tabBtn && !alreadyActive) {
          tabBtn.click();
        }
      } catch {
        // ignore
      }
    }

    setTimeout(() => {
      const el = findAnchoredElement(note);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      setTimeout(() => openNoteEditor(note.id, true), 180);
    }, 60);
  }

  // --- Bubble Interactions ---
  function attachBubbleInteractions(el, note) {
    el.addEventListener("mouseenter", () => {
      state.hoveredNoteId = note.id;
      showSelectedHighlightForNote(note);
      if (state.activeNoteId === note.id || (!note.text && !note.reply)) return;
      tooltip.innerHTML =
        `<div>${escapeHtml(note.text || "")}</div>` +
        (note.reply
          ? `<div class="tooltip-reply"><strong>Agent:</strong> ${escapeHtml(note.reply)}</div>`
          : "");
      tooltip.style.display = "block";
      const rect = el.getBoundingClientRect();
      let left = rect.right + 10;
      let top = rect.top - 4;
      if (left + 268 > window.innerWidth - 12) left = rect.left - 278;
      if (left < 12) left = 12;
      if (top < 12) top = 12;
      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
    });

    el.addEventListener("mouseleave", () => {
      if (state.hoveredNoteId === note.id) {
        state.hoveredNoteId = null;
        tooltip.style.display = "none";
        showSelectedHighlightForNote(getNote(state.activeNoteId));
      }
    });

    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const startX = e.clientX;
      const startY = e.clientY;
      let dragged = false;

      const onMove = (ev) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!dragged && Math.hypot(dx, dy) > 4) {
          dragged = true;
          el.classList.add("dragging");
          tooltip.style.display = "none";
          selectedBox.style.display = "none";
          if (state.activeNoteId === note.id) popover.style.display = "none";
        }
        if (dragged) {
          el.style.left = `${ev.clientX}px`;
          el.style.top = `${ev.clientY}px`;
          showHoverHighlight(findUnderlyingElement(ev.clientX, ev.clientY));
        }
      };

      const onUp = (ev) => {
        window.removeEventListener("pointermove", onMove, true);
        window.removeEventListener("pointerup", onUp, true);
        hoverBox.style.display = "none";
        el.classList.remove("dragging");

        if (dragged) {
          const under = findUnderlyingElement(ev.clientX, ev.clientY);
          const snapped = captureAnchor(under, ev.clientX, ev.clientY);
          note.anchor = snapped.anchor;
          note.tab = snapped.tab;
          note.relPos = snapped.relPos;
          note.pagePos = snapped.pagePos;
          note.updatedAt = new Date().toISOString();
          scheduleSave();
          renderAll();
        } else {
          if (state.activeNoteId === note.id) {
            closeNoteEditor();
          } else {
            if (state.activeNoteId) closeNoteEditor();
            openNoteEditor(note.id, true);
          }
        }
      };

      window.addEventListener("pointermove", onMove, true);
      window.addEventListener("pointerup", onUp, true);
    });
  }

  function renderAll() {
    renderDock();
    renderPins();
    renderDrawer();
  }

  // --- SPA Route Tracking ---
  let routeSwitchSeq = 0;
  function handleRouteChange() {
    const nextPageKey = getPageKey();
    if (nextPageKey === pageKey) return;

    // Flush any active edit & pending save to the PREVIOUS route before switching identity
    clearTimeout(saveTimer);
    if (state.activeNoteId) {
      const activeNote = getNote(state.activeNoteId);
      if (activeNote) {
        const trimmed = popTextEl.value.trim();
        if (isThreadMode(activeNote)) {
          if (trimmed) appendHumanThreadReply(activeNote, trimmed);
        } else if (!trimmed && !activeNote.reply) {
          state.notes = state.notes.filter((n) => n.id !== activeNote.id);
        } else {
          activeNote.text = trimmed;
          activeNote.updatedAt = new Date().toISOString();
        }
      }
      popTextEl.value = "";
      state.activeNoteId = null;
      hidePopover();
    }

    const oldSnapshot = {
      storageKey,
      sidecarBase,
      pageKey,
      payload: {
        round: state.round,
        notes: state.notes,
        archive: state.archive
      }
    };
    if (oldSnapshot.payload.notes.length > 0 || oldSnapshot.payload.archive.length > 0) {
      persistNow(oldSnapshot);
    }

    refreshPageIdentity();
    state.round = 1;
    state.notes = [];
    state.archive = [];
    state.pendingShare = null;
    state.hoveredNoteId = null;
    tooltip.style.display = "none";
    selectedBox.style.display = "none";
    renderAll();

    const seq = ++routeSwitchSeq;
    loadNotes()
      .then(async () => {
        if (seq !== routeSwitchSeq) return;
        if (state.dirHandle) {
          const existing = await readFromLinkedFolder(state.dirHandle);
          if (seq !== routeSwitchSeq) return;
          if (existing && (existing.notes.length > 0 || existing.archive.length > 0)) {
            state.round = existing.round;
            state.notes = existing.notes;
            state.archive = existing.archive;
            renderAll();
          }
        }
      })
      .then(() => {
        if (seq !== routeSwitchSeq) return;
        return pullFromHub();
      })
      .then(() => {
        if (seq !== routeSwitchSeq) return;
        return checkPendingShare();
      });
  }

  if (!window.__blotHistoryPatched) {
    window.__blotHistoryPatched = true;
    for (const method of ["pushState", "replaceState"]) {
      const orig = history[method];
      if (typeof orig === "function") {
        history[method] = function (...args) {
          const ret = orig.apply(this, args);
          window.dispatchEvent(new CustomEvent("blot:routechange"));
          return ret;
        };
      }
    }
  }
  window.addEventListener("blot:routechange", handleRouteChange);
  window.addEventListener("popstate", handleRouteChange);
  window.addEventListener("hashchange", handleRouteChange);

  // --- Throttled Reposition ---
  let rafPending = false;
  function requestReposition() {
    if (!state.enabled || rafPending) return;
    if (getPageKey() !== pageKey) {
      handleRouteChange();
      return;
    }
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      renderPins();
    });
  }

  window.addEventListener("scroll", requestReposition, true);
  window.addEventListener("resize", requestReposition);

  const observer = new MutationObserver(requestReposition);
  observer.observe(document.body, {
    attributes: true,
    childList: true,
    subtree: true,
    attributeFilter: ["class", "style", "aria-selected", "data-state", "aria-current", "hidden", "open"]
  });

  // --- Host Event Shield (prevents Radix / HeadlessUI / Floating UI popovers from closing when using Blot) ---
  for (const evtName of ["pointerdown", "mousedown", "mouseup", "click", "focusin", "focusout"]) {
    host.addEventListener(evtName, (e) => {
      e.stopPropagation();
    });
  }

  // --- Pin Mode: Click-to-Pin & Drag-to-Region Listeners ---
  const DRAG_THRESHOLD_PX = 12;

  function makeBoxRect(x1, y1, x2, y2) {
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const width = Math.abs(x2 - x1);
    const height = Math.abs(y2 - y1);
    return { left, top, right: left + width, bottom: top + height, width, height };
  }

  async function createPinFromClick(clientX, clientY) {
    if (creatingPin) return;
    creatingPin = true;
    try {
      if (state.activeNoteId) closeNoteEditor();
      const under = findUnderlyingElement(clientX, clientY);
      const captured = captureAnchor(under, clientX, clientY);
      const ephemeralContainer = captured.ephemeral ? findEphemeralContainer(under) : null;
      const cropRect = ephemeralContainer
        ? ephemeralContainer.getBoundingClientRect()
        : under.getBoundingClientRect();

      let snapshot = "";
      if (captured.ephemeral) {
        snapshot = await captureCroppedSnapshot(cropRect);
      }

      const now = new Date().toISOString();
      const note = {
        id: `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        num: nextNoteNum(),
        status: "open",
        text: "",
        reply: "",
        repliedAt: null,
        resolvedAt: null,
        createdAt: now,
        updatedAt: now,
        ...captured
      };
      if (snapshot) note.snapshot = snapshot;

      state.notes.push(note);
      state.hidden = false;
      setPinMode(false);
      renderAll();
      openNoteEditor(note.id, true);
    } finally {
      creatingPin = false;
    }
  }

  async function createPinFromRegion(boxRect) {
    if (creatingPin) return;
    creatingPin = true;
    try {
      if (state.activeNoteId) closeNoteEditor();
      const centerX = boxRect.left + boxRect.width / 2;
      const centerY = boxRect.top + boxRect.height / 2;
      const collected = collectElementsInRect(boxRect);
      const primary = collected.primaryEl || document.body;
      const captured = captureAnchor(primary, centerX, centerY);

      const snapshot = await captureCroppedSnapshot(boxRect);
      const now = new Date().toISOString();
      const note = {
        id: `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        num: nextNoteNum(),
        status: "open",
        text: "",
        reply: "",
        repliedAt: null,
        resolvedAt: null,
        createdAt: now,
        updatedAt: now,
        ...captured,
        region: {
          x: Math.round(boxRect.left + window.scrollX),
          y: Math.round(boxRect.top + window.scrollY),
          w: Math.round(boxRect.width),
          h: Math.round(boxRect.height),
          elements: collected.elements
        }
      };
      if (snapshot) note.snapshot = snapshot;

      state.notes.push(note);
      state.hidden = false;
      setPinMode(false);
      renderAll();
      openNoteEditor(note.id, true);
    } finally {
      creatingPin = false;
    }
  }

  function blockPinModeEvent(e) {
    if (!state.enabled || !state.pinMode) return false;
    if (e.composedPath().includes(host)) return false;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    return true;
  }

  window.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0) return;
      if (!blockPinModeEvent(e)) return;
      pinDrag = { startX: e.clientX, startY: e.clientY, isDrag: false };
    },
    true
  );

  window.addEventListener(
    "mousedown",
    (e) => {
      if (e.button !== 0) return;
      blockPinModeEvent(e);
    },
    true
  );

  window.addEventListener(
    "pointermove",
    (e) => {
      if (!state.enabled || !state.pinMode) return;
      if (pinDrag) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const dist = Math.hypot(e.clientX - pinDrag.startX, e.clientY - pinDrag.startY);
        if (!pinDrag.isDrag && dist > DRAG_THRESHOLD_PX) {
          pinDrag.isDrag = true;
          hoverBox.style.display = "none";
        }
        if (pinDrag.isDrag) {
          const box = makeBoxRect(pinDrag.startX, pinDrag.startY, e.clientX, e.clientY);
          dragBox.style.display = "block";
          dragBox.style.left = `${box.left}px`;
          dragBox.style.top = `${box.top}px`;
          dragBox.style.width = `${box.width}px`;
          dragBox.style.height = `${box.height}px`;
          const count = collectElementsInRect(box).elements.length;
          dragTag.textContent = count > 0 ? `Region · ${count} ${count === 1 ? "element" : "elements"}` : "Region";
          dragTag.style.top = box.top < 26 ? `${box.height + 4}px` : "-22px";
        }
        return;
      }
      if (e.composedPath().includes(host)) return;
      showHoverHighlight(findUnderlyingElement(e.clientX, e.clientY));
    },
    true
  );

  window.addEventListener(
    "pointerup",
    (e) => {
      if (!pinDrag) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const drag = pinDrag;
      pinDrag = null;
      dragBox.style.display = "none";
      hoverBox.style.display = "none";
      suppressNextClick = true;
      setTimeout(() => {
        suppressNextClick = false;
      }, 250);

      if (drag.isDrag) {
        const box = makeBoxRect(drag.startX, drag.startY, e.clientX, e.clientY);
        createPinFromRegion(box);
      } else {
        createPinFromClick(e.clientX, e.clientY);
      }
    },
    true
  );

  window.addEventListener(
    "mouseup",
    (e) => {
      if (!state.enabled) return;
      if (state.pinMode || suppressNextClick) {
        if (e.composedPath().includes(host)) return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    },
    true
  );

  window.addEventListener(
    "click",
    (e) => {
      if (!state.enabled) return;
      if (e.composedPath().includes(host)) return;

      if (suppressNextClick) {
        suppressNextClick = false;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        return;
      }

      if (state.pinMode) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        createPinFromClick(e.clientX, e.clientY);
        return;
      }

      if (state.activeNoteId) closeNoteEditor();
      setTimeout(requestReposition, 20);
    },
    true
  );

  // --- Popover, Drawer & Dock Controls ---
  function syncActiveNoteText() {
    const note = getNote(state.activeNoteId);
    if (!note) return;
    if (isThreadMode(note)) {
      popDoneBtn.textContent = popTextEl.value.trim() ? "Send" : "Done";
      return;
    }
    const now = new Date().toISOString();
    note.text = popTextEl.value;
    if (!Array.isArray(note.messages) || note.messages.length === 0) {
      note.messages = [{ author: note.author || "human", text: popTextEl.value.trim(), at: now }];
    } else {
      note.messages[0].text = popTextEl.value.trim();
    }
    note.updatedAt = now;
    scheduleSave();
  }

  function submitActiveNote() {
    const note = getNote(state.activeNoteId);
    if (!note) return;
    if (isThreadMode(note)) {
      const trimmed = popTextEl.value.trim();
      if (trimmed) {
        appendHumanThreadReply(note, trimmed);
        popTextEl.value = "";
        scheduleSave();
        renderAll();
        return;
      }
      closeNoteEditor({ submitThreadReply: false });
      return;
    }
    closeNoteEditor();
  }

  popTextEl.addEventListener("input", syncActiveNoteText);
  popTextEl.addEventListener("change", syncActiveNoteText);
  popTextEl.addEventListener("compositionend", syncActiveNoteText);
  popTextEl.addEventListener("paste", () => setTimeout(syncActiveNoteText, 0));

  popTextEl.addEventListener("keydown", (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitActiveNote();
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeNoteEditor();
    }
  });

  popDoneBtn.addEventListener("click", () => submitActiveNote());
  popCloseBtn.addEventListener("click", () => closeNoteEditor());
  popResolveBtn.addEventListener("click", () => {
    if (state.activeNoteId) setNoteStatus(state.activeNoteId, "resolved");
  });
  popReopenBtn.addEventListener("click", () => {
    if (state.activeNoteId) setNoteStatus(state.activeNoteId, "open");
  });

  popDeleteBtn.addEventListener("click", () => {
    const id = state.activeNoteId;
    if (!id) return;
    state.notes = state.notes.filter((n) => n.id !== id);
    state.activeNoteId = null;
    hidePopover();
    scheduleSave();
    renderAll();
  });

  btnPin.addEventListener("click", () => {
    if (state.activeNoteId) closeNoteEditor();
    state.hidden = false;
    setPinMode(!state.pinMode);
    renderAll();
  });

  btnDrawer.addEventListener("click", () => {
    state.drawerOpen = !state.drawerOpen;
    if (!state.drawerOpen) state.showPasteBox = false;
    renderAll();
  });

  btnHide.addEventListener("click", () => {
    state.hidden = !state.hidden;
    if (state.hidden && state.activeNoteId) closeNoteEditor();
    if (state.hidden) setPinMode(false);
    renderAll();
  });

  function downloadMarkdown() {
    const blob = new Blob([buildMarkdown()], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${sidecarBase}.notes.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
    flashStatus("Downloaded");
  }

  function copyMarkdown() {
    navigator.clipboard?.writeText(buildMarkdown()).then(
      () => flashStatus("Copied Markdown"),
      () => flashStatus("Copy blocked")
    );
  }

  // --- Color Preset Toggle (Acid Lime default + Amber / Vermilion / Cobalt) ---
  function applyPreset(name, persist = false) {
    const key = COLOR_PRESETS[name] ? name : "lime";
    const p = COLOR_PRESETS[key];
    state.preset = key;
    host.style.setProperty("--pin-bg", p.bg);
    host.style.setProperty("--pin-hover", p.hover);
    host.style.setProperty("--pin-ink", p.ink);
    host.style.setProperty("--pin-ring", p.ring);
    host.style.setProperty("--pin-tint", p.tint);
    drawerPresetBtn.title = `Pin color: ${p.label} (click to switch)`;

    if (persist) {
      if (hasChromeStorage) {
        chrome.storage.local.set({ [presetStorageKey]: key }).catch(() => {});
      }
      try {
        localStorage.setItem(presetStorageKey, key);
      } catch {
        // ignore
      }
    }
  }

  async function loadPreset() {
    if (hasChromeStorage) {
      try {
        const res = await chrome.storage.local.get(presetStorageKey);
        if (res?.[presetStorageKey]) {
          applyPreset(res[presetStorageKey], false);
          return;
        }
      } catch {
        // fallback
      }
    }
    try {
      const saved = localStorage.getItem(presetStorageKey);
      if (saved) applyPreset(saved, false);
    } catch {
      // ignore
    }
  }

  drawerPresetBtn.addEventListener("click", () => {
    const idx = PRESET_ORDER.indexOf(state.preset);
    const next = PRESET_ORDER[(idx + 1) % PRESET_ORDER.length];
    applyPreset(next, true);
    flashStatus(COLOR_PRESETS[next].label);
  });

  // --- Stateless 1-Link Share (client-side gzip #hash, zero backend) ---
  function isPublicPageUrl(urlStr) {
    try {
      const u = new URL(urlStr);
      if (u.protocol !== "https:" && u.protocol !== "http:") return false;
      const h = u.hostname.toLowerCase();
      return !(
        h === "localhost" ||
        h === "0.0.0.0" ||
        h === "::1" ||
        h === "[::1]" ||
        h.endsWith(".local") ||
        h.endsWith(".localhost") ||
        /^127\./.test(h) ||
        /^10\./.test(h) ||
        /^192\.168\./.test(h) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
        !h.includes(".")
      );
    } catch {
      return false;
    }
  }

  function bytesToBase64Url(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  async function buildShareLink() {
    if (typeof CompressionStream === "undefined") {
      throw new Error("CompressionStream unsupported");
    }
    const active = state.notes.filter((n) => n.status !== "resolved");
    const compact = {
      v: 1,
      u: location.href,
      r: state.round,
      n: active.map((n, idx) => {
        const item = {
          num: Number(n.num) || idx + 1,
          s: n.status === "addressed" ? "a" : "o",
          t: String(n.text || "").slice(0, 2000)
        };
        if (n.author === "agent") item.au = "a";
        if (n.reply && n.reply.trim()) item.re = n.reply.trim().slice(0, 2000);
        if (n.anchor) {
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
      })
    };
    const cs = new CompressionStream("gzip");
    const buf = await new Response(
      new Blob([JSON.stringify(compact)]).stream().pipeThrough(cs)
    ).arrayBuffer();
    const frag = bytesToBase64Url(new Uint8Array(buf));
    return `${SHARE_BASE_URL}#${frag}`;
  }

  async function copyShareLink() {
    if (state.notes.filter((n) => n.status !== "resolved").length === 0) return;
    try {
      const link = await buildShareLink();
      await navigator.clipboard.writeText(link);
      flashStatus(isPublicPageUrl(location.href) ? "Link copied" : "Link copied (preview)");
      const labelSpan = drawerShareBtn.querySelector("span");
      if (labelSpan) {
        labelSpan.textContent = "Copied";
        setTimeout(() => {
          labelSpan.textContent = "Share";
        }, 1400);
      }
    } catch {
      flashStatus("Share copy failed");
    }
  }

  async function clearStoredPendingShare() {
    state.pendingShare = null;
    if (hasChromeStorage) {
      await chrome.storage.local.remove(shareStorageKey).catch(() => {});
    }
  }

  async function applyPendingShare(mode) {
    const pending = state.pendingShare;
    await clearStoredPendingShare();
    if (!pending || mode === "dismiss") {
      renderAll();
      return;
    }
    const incoming = (pending.notes || []).map(normalizeNote);
    if (mode === "replace") {
      state.round = Number(pending.round) || 1;
      state.notes = incoming;
    } else {
      let nextNum = nextNoteNum();
      for (const n of incoming) {
        state.notes.push({
          ...n,
          id: `n-sh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          num: nextNum++
        });
      }
    }
    state.hidden = false;
    scheduleSave();
    renderAll();
    flashStatus(`Loaded ${incoming.length} shared ${incoming.length === 1 ? "pin" : "pins"}`);
  }

  async function checkPendingShare() {
    if (!hasChromeStorage) return;
    try {
      const res = await chrome.storage.local.get(shareStorageKey);
      const pending = res?.[shareStorageKey];
      if (!pending || !Array.isArray(pending.notes) || pending.notes.length === 0) return;

      if (state.notes.length === 0) {
        state.round = Number(pending.round) || 1;
        state.notes = pending.notes.map(normalizeNote);
        state.hidden = false;
        await chrome.storage.local.remove(shareStorageKey).catch(() => {});
        scheduleSave();
        renderAll();
        flashStatus(`Loaded ${state.notes.length} shared ${state.notes.length === 1 ? "pin" : "pins"}`);
      } else {
        state.pendingShare = pending;
        state.drawerOpen = true;
        renderAll();
      }
    } catch {
      // ignore
    }
  }

  async function openPasteRepliesBox() {
    if (state.showPasteBox) {
      state.showPasteBox = false;
      renderDrawer();
      return;
    }
    try {
      const clip = await navigator.clipboard?.readText?.();
      if (clip) {
        const count = applyAgentRepliesText(clip);
        if (count > 0) {
          flashStatus(`Applied ${count} ${count === 1 ? "reply" : "replies"}`);
          return;
        }
      }
    } catch {
      // Clipboard read denied — open manual paste box below
    }
    state.showPasteBox = true;
    renderDrawer();
    setTimeout(() => pasteInputEl.focus(), 0);
  }

  drawerShareBtn.addEventListener("click", copyShareLink);
  drawerMoreBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    state.menuOpen = !state.menuOpen;
    renderDrawerMenu();
  });
  drawer.addEventListener("click", (e) => {
    if (state.menuOpen && !drawerMenuEl.contains(e.target) && e.target !== drawerMoreBtn) {
      state.menuOpen = false;
      drawerMenuEl.classList.remove("open");
    }
  });
  shadow.getElementById("drawerClose").addEventListener("click", () => {
    state.drawerOpen = false;
    state.menuOpen = false;
    state.showPasteBox = false;
    renderAll();
  });

  shadow.getElementById("pasteCancel").addEventListener("click", () => {
    state.showPasteBox = false;
    pasteInputEl.value = "";
    renderDrawer();
  });

  shadow.getElementById("pasteApply").addEventListener("click", () => {
    const count = applyAgentRepliesText(pasteInputEl.value);
    if (count > 0) {
      pasteInputEl.value = "";
      state.showPasteBox = false;
      renderDrawer();
      flashStatus(`Applied ${count} ${count === 1 ? "reply" : "replies"}`);
    } else if (count === 0) {
      flashStatus("No matching notes");
    } else {
      flashStatus("No JSON replies found");
    }
  });

  document.addEventListener("keydown", (e) => {
    if (!state.enabled) return;
    const active = document.activeElement;
    const isTyping =
      (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable)) ||
      shadow.activeElement === popTextEl ||
      shadow.activeElement === pasteInputEl;

    if (e.key === "Escape") {
      if (state.activeNoteId) closeNoteEditor();
      else if (state.pinMode) setPinMode(false);
      else if (state.showPasteBox) {
        state.showPasteBox = false;
        renderDrawer();
      } else if (state.drawerOpen) {
        state.drawerOpen = false;
        renderAll();
      }
      return;
    }

    if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === "c" || e.key === "C") {
      e.preventDefault();
      state.hidden = false;
      setPinMode(!state.pinMode);
      renderAll();
    } else if (e.key === "h" || e.key === "H") {
      e.preventDefault();
      state.hidden = !state.hidden;
      if (state.hidden) setPinMode(false);
      renderAll();
    }
  });

  loadPreset();
  loadNotes()
    .then(() => pullFromHub())
    .then(() => restorePersistedFolder())
    .then(() => checkPendingShare());
})();
