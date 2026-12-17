# Privacy Policy — Blot

_Last updated: December 17, 2026_

**Blot** is a 100% local-first browser extension and CLI tool. We do not collect, transmit, sell, or store any user data, analytics, or telemetry.

## What Data Blot Accesses & Where It Lives

- **Page notes & element anchors**: Only when you explicitly activate Blot on a tab (by clicking the toolbar icon or pressing `Option+Shift+C` / `Alt+Shift+C`), Blot injects its overlay into that active tab so you can drop notes on elements. Notes are saved locally in your browser via `chrome.storage.local` (and optionally `localStorage` or a local folder you explicitly pick using the browser's File System Access API).
- **Zero background tracking**: Blot never reads pages in the background and does not request broad host permissions (`<all_urls>`).
- **1-Link Share (`https://cushmachine.github.io/blot/s#...`)**: When you click **Share link**, Blot compresses your notes entirely inside your browser into the URL `#hash` fragment. URL fragments are never sent to web servers in HTTP requests. A minimal bridge script runs only on Blot's own static share page (`https://cushmachine.github.io/blot/s*`) so recipients who have Blot installed can open shared pins on the target page.
- **Zero telemetry & zero third-party SDKs**: Blot contains zero external dependencies, zero analytics, and zero remote API calls.

## Chrome Permissions Explained

| Permission | Why it is needed |
| --- | --- |
| `activeTab` | Inject the Blot overlay into the current tab only when you click the toolbar icon or press the shortcut. |
| `scripting` | Run Blot's self-contained Shadow-DOM overlay on the active tab on demand. |
| `storage` | Persist your per-page notes, color preset preference, and staged shared pins locally on your device. |
| `http://127.0.0.1/*` | Connect exclusively to your own local Blot MCP bridge (`127.0.0.1:4319`) for real-time two-way note sync with local coding agents. Never accesses remote servers. |
| Content script (`https://cushmachine.github.io/blot/s*`) | Detect Blot on the static share landing page so shared links can hand off pins to the target page. |

## Contact

Questions or issues? Open an issue at [github.com/cushmachine/blot](https://github.com/cushmachine/blot/issues).
