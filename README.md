# Blot

**Zero-dependency C-bubble page notes, MCP server, and stateless 1-link sharing built for human ↔ AI review loops.**

Drop high-contrast Acid Lime notes directly onto any webpage, dev server (`localhost`), or local HTML mockup — with semantic DOM anchoring, voice-dictation support, round-trip agent replies (`C1✓`), a built-in stdio MCP server (`blot mcp`), and zero-backend share links.

![Blot page annotations and agent reply loop](docs/assets/demo-light.png)

## Why Blot?

- **Built for AI coding loops**: Every note captures the exact active tab, nearest section heading, shortest CSS/SVG selector, relative offset, visible text, and clipped HTML snippet — not brittle pixel coordinates.
- **SPA, multi-tab & popover durable**: Tracks `history.pushState` / `replaceState` / hash routes and Radix/Shadcn/ARIA tabs cleanly with zero ghost pins across views. Pinning inside dropdowns/popovers shields the click so the menu stays open while you type, auto-captures a cropped JPEG snapshot (saved beside `.notes.md` when synced), and lets you **click** to pin one element or **drag** a box to capture a multi-element region + snapshot.
- **100% local & zero telemetry**: Minimal Chrome permissions (`activeTab`, `scripting`, `storage`, plus a single-page bridge on Blot's own static share landing page). Blot never reads any page until you click its icon.
- **Four ways to close the loop with agents**:
  - **Two-way & AI-initiated critiques**:
  - **Human → AI**: Drop Acid Lime `C1` pins on a page; your agent reads `blot mcp` and flips them to Sky Blue `C1✓`.
  - **AI → Human**: Paste any URL into your AI tool and ask it to critique the design with Blot — the agent calls `blot_create_share_link` (or `blot_add_note`) to drop Electric Violet `A1` pins directly onto the live DOM elements (with resilient `tag + text` fallback anchoring).
- **Built-in MCP server (`blot mcp`)**: Native stdio MCP tools (`blot_list_notes`, `blot_read_notes`, `blot_reply`, `blot_add_note`, `blot_create_share_link`, `blot_resolve`) for Claude Code, Cursor, Codex, T3 Code, and Antigravity.
  - **Zero-terminal folder sync**: Click **Link folder** once per origin (persisted via IndexedDB) to auto-save `<page>.notes.json` + `<page>.notes.md` straight into your repo, and automatically pull in Sky Blue `C1✓` agent replies when you focus Chrome.
  - **Browser-only**: Click **Copy** → paste to Claude/ChatGPT/Cursor → click the **Import (↑)** icon to paste the agent's JSON replies back in.
  - **Local CLI server**: Run `node bin/blot.mjs` to serve any directory of HTML files with live overlay injection and sidecar files.
- **Stateless 1-Link Share**: Click the **Share link** icon in the drawer to gzip-compress your active notes into a client-side `#hash` URL (`https://cushmachine.github.io/blot/s#...`) that never touches a server. Recipients with Blot can open the pins live on publicly reachable URLs; recipients without Blot get a clean read-only preview, Markdown copy, and an install CTA that stashes the notes for one-click hydration after install.
- **Voice-dictation friendly**: Uses a Light-DOM slotted `<textarea>` inside a Shadow-DOM UI so macOS Dictation, Granola speech-to-text, Wispr, and Superwhisper focus and insert text reliably without host CSS interference.
- **Color presets**: Defaults to Acid Lime (`#A3E635`) + Sky Blue (`#0EA5E9`) for addressed notes, with a subtle swatch toggle in the drawer header for Amber, Vermilion, and Cobalt when annotating lime-green sites.

## Install Chrome Extension

1. Clone or download this repo (`https://github.com/cushmachine/blot`).
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select `chrome-extension/`.
4. *(Optional, for `file://` HTML files)*: Click **Details** → enable **Allow access to file URLs**.
5. Pin the Acid Lime **C** icon to your toolbar (or press **`Option+Shift+C`** / **`Alt+Shift+C`**, customizable at `chrome://extensions/shortcuts`).

## MCP Server (`blot mcp`)

Requires Node.js 22+ (zero `npm install`):

```json
{
  "mcpServers": {
    "blot": {
      "command": "node",
      "args": ["/path/to/blot/bin/blot.mjs", "mcp"]
    }
  }
}
```

Blot automatically discovers `*.notes.json` sidecars across the host's workspace `cwd` or MCP `roots/list` (or pass `--dir <path>`), skipping `node_modules`, `.git`, `dist`, and `build`.

| Tool | Purpose |
| --- | --- |
| `blot_list_notes` | List all discovered `*.notes.json` files with round and open/addressed/resolved counts |
| `blot_read_notes` | Read open/addressed notes (LLM-ready Markdown or structured JSON) for one file or the entire workspace |
| `blot_reply` | Attach single or batch agent replies and set status (`addressed` or `open`), syncing `.notes.json` & `.notes.md` |
| `blot_add_note` | Drop single or batch AI-authored (`A1`) or human notes directly into a page's sidecar (`.notes.json` & `.notes.md`) |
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
