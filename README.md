# Blot

**Zero-dependency C-bubble page notes built for human ↔ AI review loops.**

Drop high-contrast Acid Lime notes directly onto any webpage, dev server (`localhost`), or local HTML mockup — with semantic DOM anchoring, voice-dictation support, and round-trip agent replies (`C1✓`).

## Why Blot?

- **Built for AI coding loops**: Every note captures the exact active tab, nearest section heading, CSS selector, relative offset, visible text, and clipped HTML snippet — not useless raw pixel coordinates.
- **100% local & zero telemetry**: Minimal Chrome permissions (`activeTab`, `scripting`, `storage`). Blot never reads any page until you click its icon.
- **Two-way agent replies**:
  - **Browser-only**: Click **Copy** → paste to Claude/ChatGPT/Cursor → click the **Import (↑)** icon to paste the agent's JSON replies back in.
  - **Zero-terminal folder sync**: Click **Link folder** once per origin (persisted via IndexedDB) to auto-save `<page>.notes.json` + `<page>.notes.md` straight into your repo, and automatically pull in Sky Blue `C1✓` agent replies when you focus Chrome.
  - **Local CLI server**: Run `node bin/blot.mjs` to serve any directory of HTML files with live overlay injection and sidecar files.
- **Voice-dictation friendly**: Uses a Light-DOM slotted `<textarea>` inside a Shadow-DOM UI so macOS Dictation, Granola speech-to-text, Wispr, and Superwhisper focus and insert text reliably without host CSS interference.

## Install Chrome Extension (Unpacked)

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select `chrome-extension/`.
3. *(Optional, for `file://` HTML files)*: Click **Details** → enable **Allow access to file URLs**.
4. Pin the Acid Lime **C** icon to your toolbar (or press **`Option+Shift+C`** / **`Alt+Shift+C`**, customizable at `chrome://extensions/shortcuts`).

## Keyboard & Controls

| Shortcut / Action | Behavior |
| --- | --- |
| `Option+Shift+C` / toolbar icon | Toggle Blot ON / OFF on the active tab |
| `C` | Toggle Pin mode (hover shows target element & tag) |
| `Enter` / `Shift+Enter` | Save & collapse note / insert newline |
| `H` | Hide / show bubbles for clean screenshots or screen-shares |
| Drag any bubble | Reposition and re-anchor to a new element |

## Local CLI (Optional)

Requires Node.js 22+ (zero `npm install`):

```bash
# Serve current folder (or demo/) with live overlay injection & sidecars
node bin/blot.mjs demo/

# Reply to a note from an agent or terminal (updates .notes.json & .notes.md)
node bin/blot.mjs reply demo/index.html C1 "Tightened spacing above heading."

# List active round notes
node bin/blot.mjs list demo/index.html

# Rebuild Chrome extension bundle after editing src/overlay.js
npm run build:extension

# Run tests
npm test
```

## License

MIT
