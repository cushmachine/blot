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

  function getPageKey() {
    if (targetFile) return targetFile;
    if (location.protocol === "file:") return location.pathname;
    return `${location.origin}${location.pathname}`;
  }

  function getSidecarBaseName() {
    if (targetFile) {
      const name = targetFile.split("/").pop() || "page";
      return name.replace(/\.html?$/i, "");
    }
    if (location.protocol === "file:") {
      const parts = decodeURIComponent(location.pathname).split("/").filter(Boolean);
      const file = (parts.pop() || "page").replace(/\.html?$/i, "") || "page";
      const parent = parts.pop() || "";
      const combined = parent ? `${parent}-${file}` : file;
      return combined.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-|-$/g, "") || "page";
    }
    const raw = `${location.host}${location.pathname}`
      .replace(/^\/+|\/+$/g, "")
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");
    return raw || "page";
  }

  const pageKey = getPageKey();
  const storageKey = `blot:${pageKey}`;
  const shareStorageKey = `blot:share:${pageKey}`;
  const presetStorageKey = "blot:preset";
  const sidecarBase = getSidecarBaseName();
  const SHARE_BASE_URL = "https://cushmachine.github.io/blot/s";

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
    folder: `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4.4c0-.7.5-1.2 1.2-1.2h3.2l1.4 1.5h5c.7 0 1.2.5 1.2 1.2v5.7c0 .7-.5 1.2-1.2 1.2H3.2c-.7 0-1.2-.5-1.2-1.2V4.4z"/></svg>`
  };

  const state = {
    enabled: true,
    round: 1,
    notes: [],
    archive: [],
    pinMode: false,
    hidden: false,
    drawerOpen: false,
    showResolved: false,
    showArchive: false,
    showPasteBox: false,
    activeNoteId: null,
    hoveredNoteId: null,
    dirHandle: null,
    pendingDirHandle: null,
    dirName: "",
    pendingShare: null,
    preset: "lime"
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
    .text-btn.resolve { background: var(--done-soft); border-color: var(--done-border); color: var(--done-ink); }
    .text-btn.resolve:hover { background: #e0f2fe; }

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

    .agent-reply-box {
      margin-top: 6px;
      padding: 7px 9px;
      border-radius: 6px;
      background: var(--done-soft);
      border: 1px solid var(--done-border);
      font: 400 12px/1.42 var(--font-ui);
      color: var(--done-ink);
      display: none;
    }

    #popReplyText {
      white-space: pre-wrap;
      word-break: break-word;
    }

    .agent-reply-label {
      font: 600 11px/1.2 var(--font-ui);
      color: var(--done-hover);
      margin-bottom: 2px;
    }

    .popover-foot {
      margin-top: 6px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .popover-anchor {
      font: 400 11px/1.3 var(--font-mono);
      color: var(--ink-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 175px;
    }

    .popover-actions {
      display: inline-flex;
      align-items: center;
      gap: 2px;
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
      .dock, .drawer, .popover, .tooltip, .hover-box, .selected-box { display: none !important; }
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
        <span class="drift-tag" id="popUnanchored" style="display:none;">moved</span>
      </span>
      <button type="button" class="icon-btn" id="popClose" title="Save & close (Enter)" aria-label="Done">${ICONS.close}</button>
    </div>
    <slot name="note-editor"></slot>
    <div class="agent-reply-box" id="popReplyBox">
      <div class="agent-reply-label">Agent</div>
      <div id="popReplyText"></div>
    </div>
    <div class="popover-foot">
      <span class="popover-anchor" id="popAnchor"></span>
      <div class="popover-actions">
        <button type="button" class="icon-btn danger" id="popDelete" title="Delete note" aria-label="Delete">${ICONS.trash}</button>
        <button type="button" class="icon-btn" id="popReopen" title="Reopen note" aria-label="Reopen" style="display:none;">${ICONS.reopen}</button>
        <button type="button" class="icon-btn resolve" id="popResolve" title="Resolve note" aria-label="Resolve">${ICONS.check}</button>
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
    "all:initial;box-sizing:border-box;display:block;width:100%;min-height:70px;margin:0;padding:7px 9px;border:1px solid #dfe3ea;border-radius:6px;font-family:-apple-system,BlinkMacSystemFont,'Inter','Segoe UI',sans-serif;font-size:13px;line-height:1.45;color:#181e29;background:#fafbfd;resize:vertical;outline:none;pointer-events:auto;";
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
        <button type="button" class="icon-btn" id="drawerCopy" title="Copy notes for LLM" aria-label="Copy notes">${ICONS.copy}</button>
        <button type="button" class="icon-btn" id="drawerShare" title="Copy 1-link share URL" aria-label="Copy share link">${ICONS.share}</button>
        <button type="button" class="icon-btn" id="drawerPaste" title="Paste agent replies (JSON)" aria-label="Paste agent replies">${ICONS.paste}</button>
        <button type="button" class="icon-btn" id="drawerArchive" title="Archive round & start next" aria-label="Archive round">${ICONS.archive}</button>
        <button type="button" class="icon-btn" id="drawerClose" title="Close panel" aria-label="Close panel">${ICONS.close}</button>
      </div>
    </div>
    <div class="share-banner" id="drawerShareBanner"></div>
    <div class="drawer-banner" id="drawerBanner"></div>
    <div class="paste-box" id="pasteBox">
      <textarea id="pasteInput" placeholder='Paste agent response or JSON: [{"num":1,"reply":"Fixed","status":"addressed"}]'></textarea>
      <div style="display:flex; justify-content:flex-end; gap:5px;">
        <button type="button" class="text-btn" id="pasteCancel">Cancel</button>
        <button type="button" class="text-btn resolve" id="pasteApply">Apply Replies</button>
      </div>
    </div>
    <div class="drawer-body" id="drawerBody"></div>
    <div class="drawer-foot" id="drawerFoot"></div>
  `;
  shadow.appendChild(drawer);

  const dock = document.createElement("div");
  dock.className = "dock";
  dock.innerHTML = `
    <button type="button" class="dock-btn" id="btnPin">Pin <span class="kbd">C</span></button>
    <span class="dock-sep"></span>
    <button type="button" class="dock-btn" id="btnDrawer">Notes <span id="dockCount">0</span><span class="dot-addressed" id="dockAddressedDot" style="display:none;"></span></button>
    <button type="button" class="dock-btn" id="btnHide">Hide <span class="kbd">H</span></button>
    <span class="dock-status" id="dockStatus" style="display:none;"></span>
  `;
  shadow.appendChild(dock);

  const popIdEl = shadow.getElementById("popId");
  const popUnanchoredEl = shadow.getElementById("popUnanchored");
  const popAnchorEl = shadow.getElementById("popAnchor");
  const popReplyBox = shadow.getElementById("popReplyBox");
  const popReplyText = shadow.getElementById("popReplyText");
  const popDeleteBtn = shadow.getElementById("popDelete");
  const popResolveBtn = shadow.getElementById("popResolve");
  const popReopenBtn = shadow.getElementById("popReopen");
  const popCloseBtn = shadow.getElementById("popClose");

  const btnPin = shadow.getElementById("btnPin");
  const btnDrawer = shadow.getElementById("btnDrawer");
  const btnHide = shadow.getElementById("btnHide");
  const dockCountEl = shadow.getElementById("dockCount");
  const dockAddressedDot = shadow.getElementById("dockAddressedDot");
  const dockStatusEl = shadow.getElementById("dockStatus");

  const drawerTitleEl = shadow.getElementById("drawerTitle");
  const drawerMetaEl = shadow.getElementById("drawerMeta");
  const drawerPresetBtn = shadow.getElementById("drawerPreset");
  const drawerShareBtn = shadow.getElementById("drawerShare");
  const drawerShareBannerEl = shadow.getElementById("drawerShareBanner");
  const drawerBannerEl = shadow.getElementById("drawerBanner");
  const drawerBodyEl = shadow.getElementById("drawerBody");
  const drawerFootEl = shadow.getElementById("drawerFoot");
  const drawerArchiveBtn = shadow.getElementById("drawerArchive");
  const pasteBoxEl = shadow.getElementById("pasteBox");
  const pasteInputEl = shadow.getElementById("pasteInput");

  // --- Helpers ---
  function normalizeNote(n) {
    const status = ["open", "addressed", "resolved"].includes(n?.status) ? n.status : "open";
    const author = n?.author === "agent" ? "agent" : "human";
    return {
      ...n,
      author,
      status,
      reply: typeof n?.reply === "string" ? n.reply : "",
      repliedAt: n?.repliedAt || null,
      resolvedAt: n?.resolvedAt || null
    };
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

  function findUnderlyingElement(clientX, clientY) {
    const stack = document.elementsFromPoint(clientX, clientY);
    for (const raw of stack) {
      if (isOwnElement(raw)) continue;
      if (raw === document.documentElement || raw === document.body) continue;
      const svgSemantic = raw.closest?.("[data-node-id], [data-edge-id]");
      if (svgSemantic) return svgSemantic;
      return raw;
    }
    return document.body;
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
    const activeTab =
      document.querySelector('[role="tab"][aria-selected="true"]') ||
      document.querySelector(".tab-btn.active") ||
      document.querySelector("[data-tab].active");
    if (!activeTab) return null;
    return {
      label: (activeTab.textContent || "").replace(/\s+/g, " ").trim(),
      selector: buildSelector(activeTab)
    };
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

    return {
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
  }

  function findAnchoredElement(note) {
    const anchor = note?.anchor;
    if (!anchor) return null;

    if (anchor.selector) {
      try {
        const direct = document.querySelector(anchor.selector);
        if (direct && !isOwnElement(direct)) return direct;
      } catch {
        // Invalid selector syntax — fall through to tag + text matching
      }
    }

    // Resilient fallback (especially for AI-authored pins): match visible element by tag + text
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
      if (isOwnElement(el)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;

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
    const curTab = detectActiveTab();
    if (note.tab?.label && curTab?.label && note.tab.label !== curTab.label) {
      return { visible: false, anchored: false, x: 0, y: 0, el: null };
    }
    return {
      visible: true,
      anchored: false,
      x: (note.pagePos?.x || 60) - window.scrollX,
      y: (note.pagePos?.y || 60) - window.scrollY,
      el: null
    };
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
      if (n.reply) lines.push(`- **Agent reply**: ${n.reply}`);
      if (n.anchor?.heading) lines.push(`- **Section**: ${n.anchor.heading}`);
      if (n.anchor?.selector) {
        const rx = `${Math.round((n.relPos?.rx ?? 0.5) * 100)}%`;
        const ry = `${Math.round((n.relPos?.ry ?? 0.5) * 100)}%`;
        lines.push(`- **Element**: \`${n.anchor.selector}\` (offset ${rx}, ${ry})`);
      }
      if (n.anchor?.text) lines.push(`- **Element text**: "${n.anchor.text}"`);
      if (n.anchor?.html) lines.push(`- **HTML snippet**: \`${n.anchor.html.replace(/`/g, "'")}\``);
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
        note.reply = item.reply.trim();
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

  async function syncToLinkedFolder(payload) {
    if (!state.dirHandle) return false;
    try {
      const record = {
        schemaVersion: "1.1",
        file: pageKey,
        round: payload.round,
        updatedAt: new Date().toISOString(),
        notes: payload.notes,
        archive: payload.archive
      };
      await writeTextToDir(
        state.dirHandle,
        `${sidecarBase}.notes.json`,
        JSON.stringify(record, null, 2) + "\n"
      );
      await writeTextToDir(state.dirHandle, `${sidecarBase}.notes.md`, buildMarkdown());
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

  async function persistNow() {
    const payload = {
      round: state.round,
      notes: state.notes,
      archive: state.archive
    };

    if (hasChromeStorage) {
      try {
        await chrome.storage.local.set({ [storageKey]: payload });
      } catch {
        // ignore
      }
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // ignore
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

    if (state.dirHandle) {
      const ok = await syncToLinkedFolder(payload);
      flashStatus(ok ? "Synced" : "Sync failed");
      return;
    }

    flashStatus("Saved");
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
      if (trimmed) note.text = trimmed;
    }
    const now = new Date().toISOString();
    note.status = nextStatus;
    note.updatedAt = now;
    note.resolvedAt = nextStatus === "resolved" ? now : null;
    if (nextStatus === "resolved" && state.activeNoteId === noteId) {
      state.activeNoteId = null;
      popover.style.display = "none";
      selectedBox.style.display = "none";
    }
    scheduleSave();
    renderAll();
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
        popover.style.display = "none";
        selectedBox.style.display = "none";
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
    popover.style.display = "none";
    selectedBox.style.display = "none";
    scheduleSave();
    renderAll();
    flashStatus(`Round ${state.round}`);
  }

  function setPinMode(on) {
    state.pinMode = Boolean(on);
    btnPin.classList.toggle("active", state.pinMode);
    document.documentElement.style.cursor = state.pinMode ? "crosshair" : "";
    if (!state.pinMode) hoverBox.style.display = "none";
  }

  function setEnabled(nextEnabled) {
    state.enabled = Boolean(nextEnabled);
    host.style.display = state.enabled ? "block" : "none";
    if (!state.enabled) {
      if (state.activeNoteId) closeNoteEditor();
      setPinMode(false);
      selectedBox.style.display = "none";
    } else {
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
      }
    });
  }

  // --- Rendering ---
  function renderDock() {
    const openCount = state.notes.filter((n) => n.status === "open").length;
    const addressedCount = state.notes.filter((n) => n.status === "addressed").length;
    dockCountEl.textContent = String(openCount + addressedCount);
    dockAddressedDot.style.display = addressedCount > 0 ? "inline-block" : "none";
    btnPin.classList.toggle("active", state.pinMode);
    btnDrawer.classList.toggle("active", state.drawerOpen);
    btnHide.classList.toggle("active", state.hidden);
    btnHide.innerHTML = `${state.hidden ? "Show" : "Hide"} <span class="kbd">H</span>`;
  }

  function renderDrawer() {
    drawer.classList.toggle("open", state.drawerOpen);
    if (!state.drawerOpen) return;

    const open = state.notes.filter((n) => n.status === "open");
    const addressed = state.notes.filter((n) => n.status === "addressed");
    const resolved = state.notes.filter((n) => n.status === "resolved");

    drawerTitleEl.textContent = `Round ${state.round}`;
    const summaryParts = [];
    if (open.length > 0) summaryParts.push(`${open.length} open`);
    if (addressed.length > 0) summaryParts.push(`${addressed.length} addressed`);
    if (resolved.length > 0) summaryParts.push(`${resolved.length} resolved`);
    drawerMetaEl.textContent = summaryParts.join(" · ") || "empty";

    drawerArchiveBtn.disabled = state.notes.length === 0;
    drawerArchiveBtn.title = `Archive Round ${state.round} & start Round ${state.round + 1}`;
    const activeCount = open.length + addressed.length;
    drawerShareBtn.disabled = activeCount === 0;
    drawerShareBtn.title =
      activeCount > 0
        ? `Copy 1-link share URL (${activeCount} ${activeCount === 1 ? "pin" : "pins"})`
        : "Add a note to share a link";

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
        const rightMeta = n.tab?.label || n.anchor?.selector || n.anchor?.tag || "";
        row.innerHTML = `
          <div class="note-row-top">
            <span class="note-pill ${badgeCls}">${pillText}</span>
            <span class="note-row-selector">${escapeHtml(rightMeta)}</span>
          </div>
          <div class="note-row-text">${escapeHtml(n.text || "(empty)")}</div>
          ${n.reply ? `<div class="note-row-reply"><strong>Agent:</strong> ${escapeHtml(n.reply)}</div>` : ""}
        `;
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

    // Footer
    drawerFootEl.innerHTML = "";
    const makeDownloadBtn = () => {
      const btnDl = document.createElement("button");
      btnDl.type = "button";
      btnDl.className = "icon-btn";
      btnDl.innerHTML = ICONS.download;
      btnDl.title = `Download ${sidecarBase}.notes.md`;
      btnDl.setAttribute("aria-label", "Download Markdown");
      btnDl.disabled = state.notes.length === 0;
      btnDl.addEventListener("click", downloadMarkdown);
      return btnDl;
    };

    if (isServerBacked) {
      const label = document.createElement("span");
      label.style.cssText = "overflow:hidden; text-overflow:ellipsis; white-space:nowrap;";
      label.textContent = `${targetFile.replace(/\.html$/i, "")}.notes.md`;
      drawerFootEl.appendChild(label);
      drawerFootEl.appendChild(makeDownloadBtn());
    } else if (supportsFolderPicker) {
      const label = document.createElement("span");
      label.style.cssText = "overflow:hidden; text-overflow:ellipsis; white-space:nowrap;";
      label.textContent = state.dirHandle
        ? `${state.dirName}/${sidecarBase}.notes.md`
        : state.pendingDirHandle
          ? `Folder: ${state.dirName}`
          : "Saved locally in browser";
      drawerFootEl.appendChild(label);

      const actions = document.createElement("div");
      actions.style.cssText = "display:flex; gap:4px; align-items:center; flex-shrink:0;";
      actions.appendChild(makeDownloadBtn());
      if (state.dirHandle) {
        const btnReload = document.createElement("button");
        btnReload.type = "button";
        btnReload.className = "text-btn";
        btnReload.textContent = "Sync";
        btnReload.title = "Reload agent replies from linked folder";
        btnReload.addEventListener("click", reloadFromLinkedFolder);
        actions.appendChild(btnReload);
      } else if (state.pendingDirHandle) {
        const btnReconnect = document.createElement("button");
        btnReconnect.type = "button";
        btnReconnect.className = "text-btn resolve";
        btnReconnect.textContent = `Reconnect`;
        btnReconnect.title = `Reconnect ${state.dirName} without picking again`;
        btnReconnect.addEventListener("click", reconnectFolder);
        actions.appendChild(btnReconnect);
      }
      const btnLink = document.createElement("button");
      btnLink.type = "button";
      btnLink.className = "text-btn";
      btnLink.innerHTML = `${ICONS.folder}<span>${state.dirHandle || state.pendingDirHandle ? "Change" : "Link folder"}</span>`;
      btnLink.addEventListener("click", linkFolder);
      actions.appendChild(btnLink);
      drawerFootEl.appendChild(actions);
    } else {
      const label = document.createElement("span");
      label.textContent = "Saved locally in browser";
      drawerFootEl.appendChild(label);
      drawerFootEl.appendChild(makeDownloadBtn());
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
      el.className = `bubble ${badgeCls} ${state.activeNoteId === n.id ? "active" : ""}`;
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

  function positionPopover() {
    const note = getNote(state.activeNoteId);
    if (!note || !state.enabled || state.hidden) {
      popover.style.display = "none";
      return;
    }
    const pos = computeNoteScreenPos(note);
    if (!pos.visible) {
      popover.style.display = "none";
      return;
    }
    popover.style.display = "block";
    popIdEl.textContent = noteLabel(note);
    popIdEl.className = `note-pill ${noteBadgeClass(note)}`;
    popUnanchoredEl.style.display = pos.anchored ? "none" : "inline-flex";
    popAnchorEl.textContent = note.anchor?.selector || note.anchor?.text || note.anchor?.tag || "";
    popAnchorEl.title = note.anchor?.selector || "";

    if (note.reply && note.reply.trim()) {
      popReplyBox.style.display = "block";
      popReplyText.textContent = note.reply;
    } else {
      popReplyBox.style.display = "none";
    }

    popResolveBtn.style.display = note.status === "resolved" ? "none" : "inline-flex";
    popReopenBtn.style.display = note.status === "open" ? "none" : "inline-flex";

    const popW = 300;
    const popH = popover.offsetHeight || 168;
    let left = pos.x + 20;
    let top = pos.y - 16;
    if (left + popW > window.innerWidth - 12) left = pos.x - popW - 20;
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
    popTextEl.value = note.text || "";
    renderPins();
    if (focus) {
      setTimeout(() => {
        popTextEl.focus({ preventScroll: true });
        popTextEl.setSelectionRange(popTextEl.value.length, popTextEl.value.length);
      }, 0);
    }
  }

  function closeNoteEditor() {
    if (!state.activeNoteId) return;
    const note = getNote(state.activeNoteId);
    if (note) {
      const trimmed = popTextEl.value.trim();
      if (!trimmed && !note.reply) {
        state.notes = state.notes.filter((n) => n.id !== note.id);
      } else {
        note.text = trimmed;
        note.updatedAt = new Date().toISOString();
      }
      scheduleSave();
    }
    state.activeNoteId = null;
    popover.style.display = "none";
    selectedBox.style.display = "none";
    renderAll();
  }

  function jumpToNote(noteId) {
    const note = getNote(noteId);
    if (!note) return;
    state.hidden = false;

    if (note.tab?.selector) {
      try {
        const tabBtn = document.querySelector(note.tab.selector);
        if (tabBtn && tabBtn.getAttribute("aria-selected") !== "true" && !tabBtn.classList.contains("active")) {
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

  // --- Throttled Reposition ---
  let rafPending = false;
  function requestReposition() {
    if (!state.enabled || rafPending) return;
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
    attributeFilter: ["class", "style", "aria-selected", "hidden"]
  });

  // --- Pin Mode Listeners ---
  document.addEventListener(
    "mousemove",
    (e) => {
      if (!state.enabled || !state.pinMode) return;
      showHoverHighlight(findUnderlyingElement(e.clientX, e.clientY));
    },
    true
  );

  document.addEventListener(
    "click",
    (e) => {
      if (!state.enabled) return;
      if (e.composedPath().includes(host)) return;

      if (state.pinMode) {
        e.preventDefault();
        e.stopPropagation();

        if (state.activeNoteId) closeNoteEditor();
        const under = findUnderlyingElement(e.clientX, e.clientY);
        const captured = captureAnchor(under, e.clientX, e.clientY);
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
        state.notes.push(note);
        state.hidden = false;
        setPinMode(false);
        renderAll();
        openNoteEditor(note.id, true);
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
    note.text = popTextEl.value;
    note.updatedAt = new Date().toISOString();
    scheduleSave();
  }

  popTextEl.addEventListener("input", syncActiveNoteText);
  popTextEl.addEventListener("change", syncActiveNoteText);
  popTextEl.addEventListener("compositionend", syncActiveNoteText);
  popTextEl.addEventListener("paste", () => setTimeout(syncActiveNoteText, 0));

  popTextEl.addEventListener("keydown", (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      closeNoteEditor();
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeNoteEditor();
    }
  });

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
    popover.style.display = "none";
    selectedBox.style.display = "none";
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

  const drawerCopyBtn = shadow.getElementById("drawerCopy");
  function copyMarkdown() {
    navigator.clipboard?.writeText(buildMarkdown()).then(
      () => {
        flashStatus("Copied");
        drawerCopyBtn.innerHTML = ICONS.check;
        setTimeout(() => {
          drawerCopyBtn.innerHTML = ICONS.copy;
        }, 1400);
      },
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
          item.tab = { l: String(n.tab.label).slice(0, 80) };
          if (n.tab.selector) item.tab.s = String(n.tab.selector).slice(0, 200);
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
      setSvgIcon(drawerShareBtn, ICONS.check);
      setTimeout(() => {
        setSvgIcon(drawerShareBtn, ICONS.share);
      }, 1400);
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

  drawerCopyBtn.addEventListener("click", copyMarkdown);
  drawerShareBtn.addEventListener("click", copyShareLink);
  drawerArchiveBtn.addEventListener("click", archiveAndStartNextRound);
  shadow.getElementById("drawerClose").addEventListener("click", () => {
    state.drawerOpen = false;
    state.showPasteBox = false;
    renderAll();
  });

  // Paste agent replies (tries clipboard first; falls back to inline paste box)
  shadow.getElementById("drawerPaste").addEventListener("click", async () => {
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
    .then(() => restorePersistedFolder())
    .then(() => checkPendingShare());
})();
