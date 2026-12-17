# Blot

**Zero-dependency C-bubble page notes, MCP server, and stateless 1-link sharing built for human ↔ AI review loops.**

Drop high-contrast Acid Lime notes directly onto any webpage, dev server (`localhost`), or local HTML mockup — with semantic DOM anchoring, voice-dictation support, round-trip agent replies (`C1✓`), a built-in stdio MCP server (`blot mcp`), and zero-backend share links.

![Blot page annotations and agent reply loop](docs/assets/demo-light.png)

## Why Blot?

- **Built for AI coding loops**: Every note captures the exact active tab, nearest section heading, shortest CSS/SVG selector, relative offset, visible text, and clipped HTML snippet — not brittle pixel coordinates.
- **SPA, multi-tab & popover durable**: Tracks `history.pushState` / `replaceState` / hash routes and Radix/Shadcn/ARIA tabs cleanly with zero ghost pins across views. Pinning inside dropdowns/popovers shields the click so the menu stays open while you type, auto-captures a cropped JPEG snapshot (saved beside `.notes.md` when synced), and lets you **click** to pin one element or **drag** a box to capture a multi-element region + snapshot.
- **100% local & zero telemetry**: Minimal Chrome permissions (`activeTab`, `scripting`, `storage`, loopback-only `http://127.0.0.1/*` for local MCP live sync, plus a single-page bridge on Blot's own static share page). Blot never reads any page until you click its icon and never sends data to remote servers.
- **Real-time two-sided dialogue with MCP (`blot mcp`)**:
  - **Zero-friction live bridge**: Starting `blot mcp` automatically hosts a tiny loopback bridge (`127.0.0.1:4319`) shared across all your parallel AI sessions (T3 Code, Claude Code, Cursor, Codex). Blot shows **`● Live with MCP`** and a short clickable **`#tag`** (e.g. `#cm-tool-v3`) so multiple threads never mix up pages.
  - **Multi-turn threads & live color flips**: Drop Acid Lime `C1` pins → tell your agent *"check Blot"* (or click `#tag` to copy a 6-word prompt) → the agent replies via `blot_reply` and the chip flips **live in Chrome** to Sky Blue (`C1✓`) without reloading. Reply back inside the chip or click **Resolve**.
  - **AI → Human critiques live**: Ask an agent to critique your open tab → `blot_add_note` drops Electric Violet `A1` pins directly onto the live DOM elements in real time (or `blot_create_share_link` for remote teammates).
  - **Live co-browsing (`blot_watch_notes`)**: Tell an agent to watch your Blot tab and it wakes up the instant you drop or reply to a pin.
- **Stateless 1-Link Share**: Click the **Share link** icon in the drawer to gzip-compress your active notes into a client-side `#hash` URL (`https://cushmachine.github.io/blot/s#...`) that never touches a server. Recipients with Blot can open the pins live on publicly reachable URLs; recipients without Blot get a clean read-only preview, Markdown copy, and an install CTA that stashes the notes for one-click hydration after install.
- **Voice-dictation friendly**: Uses a Light-DOM slotted `<textarea>` inside a Shadow-DOM UI so macOS Dictation, Granola speech-to-text, Wispr, and Superwhisper focus and insert text reliably without host CSS interference.
- **Color presets**: Defaults to Acid Lime (`#A3E635`) + Sky Blue (`#0EA5E9`) for addressed notes, with a subtle swatch toggle in the drawer header for Amber, Vermilion, and Cobalt when annotating lime-green sites.

## Install Chrome Extension

1. Clone or download this repo (`https://github.com/cushmachine/blot`).
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select `chrome-extension/`.
4. *(Optional, for `file://` HTML files)*: Click **Details** → enable **Allow access to file URLs**.
5. Pin the Acid Lime **C** icon to your toolbar (or press **`Option+Shift+C`** / **`Alt+Shift+C`**, customizable at `chrome://extensions/shortcuts`).

## Connect Your AI Agent (One-Time MCP Setup)

Requires Node.js 22+ — **no `git clone` and no separate server to run.** Starting `blot mcp` automatically hosts the local Chrome bridge (`127.0.0.1:4319`) shared across all your parallel agent threads:

```bash
# Claude Code
claude mcp add blot -- npx -y github:cushmachine/blot mcp

# Codex
codex mcp add blot -- npx -y github:cushmachine/blot mcp
```

Or add directly to Cursor / Antigravity / Windsurf / Claude Desktop (`mcp.json` / `mcp_config.json`):

```json
{
  "mcpServers": {
    "blot": {
      "command": "npx",
      "args": ["-y", "github:cushmachine/blot", "mcp"]
    }
  }
}
```

Once connected, Blot's drawer flips to **`● Live with MCP`** with a clickable **`#tag`** (e.g. `#billing`) for disambiguating parallel browser tabs. Blot also discovers `*.notes.json` sidecars across the workspace `cwd` or MCP `roots/list` (or `--dir <path>`), skipping `node_modules`, `.git`, `dist`, and `build`.

| Tool | Purpose |
| --- | --- |
| `blot_list_notes` | List live Chrome tabs (with `#tag` session identifiers) and workspace `*.notes.json` sidecars |
| `blot_read_notes` | Read open/addressed notes & multi-turn threads (auto-scoped per session/workspace, or pass `#tag` / file path) |
| `blot_reply` | Reply live to a Chrome chip (flips Acid Lime → Sky Blue `C1✓` over SSE) and/or sync `.notes.json` & `.notes.md` |
| `blot_add_note` | Drop Electric Violet `A1` critique pins live onto an open Chrome tab or into a sidecar |
| `blot_watch_notes` | Wait in real time for the next human pin or thread reply from Chrome |
| `blot_create_share_link` | Generate a zero-backend 1-link share URL carrying AI critique pins for any webpage (including `localhost`) |
| `blot_resolve` | Resolve/reopen a note, resolve all addressed notes, archive a round, or list archived rounds |

## Keyboard & Controls

| Shortcut / Action | Behavior |
| --- | --- |
| `Option+Shift+C` / toolbar icon | Toggle Blot ON / OFF on the active tab |
| `C` | Toggle Pin mode (**click** to pin one element, or **drag** a box to capture a region + cropped snapshot) |
| `Enter` / `Shift+Enter` | Save & collapse note / insert newline |
| `H` | Hide / show bubbles for clean screenshots or screen-shares |
| Drag any bubble | Reposition and re-anchor to a new element |

## Local CLI

```bash
# Serve current folder (or demo/) with live overlay injection & sidecars
node bin/blot.mjs demo/

# Reply to a note from an agent or terminal (updates .notes.json & .notes.md)
node bin/blot.mjs reply demo/index.html C1 "Tightened spacing above heading."

# List active round notes
node bin/blot.mjs list demo/index.html

# Generate a zero-backend 1-link share URL (from a sidecar or inline JSON)
node bin/blot.mjs share --url https://example.com --json '[{"tag":"button","elementText":"Sign up","text":"Increase contrast"}]'

# Start zero-dependency stdio MCP server
node bin/blot.mjs mcp [--dir ./path]

# Rebuild Chrome extension bundle after editing src/overlay.js
npm run build:extension

# Package a clean Chrome Web Store release .zip into dist/
npm run package:extension

# Run tests
npm test
```

## Privacy & License

- [Privacy Policy](PRIVACY.md) — zero telemetry, zero remote servers.
- [MIT License](LICENSE)
