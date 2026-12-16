import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createServer } from "../src/serve.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

test("Blot server, overlay injection, sidecar sync, reply CLI, and round archiving", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "blot-test-"));
  const demoHtml = path.join(tmpDir, "sample.html");
  fs.writeFileSync(
    demoHtml,
    "<!DOCTYPE html><html><body><h1 id='top'>Hello Blot</h1></body></html>\n",
    "utf8"
  );

  const server = createServer(tmpDir);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Shelf lists sample.html
    const shelfRes = await fetch(`${base}/`);
    assert.equal(shelfRes.status, 200);
    assert.match(await shelfRes.text(), /sample\.html/);

    // 2. HTML response injects overlay script cleanly
    const pageHtml = await (await fetch(`${base}/sample.html`)).text();
    assert.match(
      pageHtml,
      /<script src="\/__blot\/overlay\.js" data-blot-file="sample\.html"><\/script>/
    );

    // 3. Overlay JS serves cleanly
    const js = await (await fetch(`${base}/__blot/overlay.js`)).text();
    assert.match(js, /blot-host/);
    assert.match(js, /__blotLoaded/);

    // 4. PUT writes sidecar .notes.json and .notes.md
    const put1 = await fetch(`${base}/__blot/notes?file=sample.html`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        round: 1,
        notes: [
          {
            id: "n-1",
            num: 1,
            status: "open",
            text: "Make heading slightly larger.",
            anchor: { selector: "#top", tag: "h1", heading: "Hello Blot", text: "Hello Blot", html: "<h1 id=\"top\">Hello Blot</h1>" },
            relPos: { rx: 0.5, ry: 0.5 },
            updatedAt: "2026-12-14T10:00:00.000Z"
          }
        ],
        archive: []
      })
    });
    assert.equal(put1.status, 200);

    const mdPath = path.join(tmpDir, "sample.notes.md");
    const jsonPath = path.join(tmpDir, "sample.notes.json");
    assert.equal(fs.existsSync(mdPath), true);
    assert.match(fs.readFileSync(mdPath, "utf8"), /# Page Notes — sample\.html/);

    // 5. CLI reply marks C1 addressed and syncs both sidecars
    const replyOut = execFileSync(
      "node",
      [path.join(repoRoot, "bin/blot.mjs"), "reply", demoHtml, "C1", "Bumped heading to 28px."],
      { cwd: tmpDir, encoding: "utf8" }
    );
    assert.match(replyOut, /Updated C1 -> addressed/);
    assert.match(fs.readFileSync(mdPath, "utf8"), /Bumped heading to 28px\./);

    // 6. CLI list shows addressed status
    const listOut = execFileSync(
      "node",
      [path.join(repoRoot, "bin/blot.mjs"), "list", demoHtml],
      { cwd: tmpDir, encoding: "utf8" }
    );
    assert.match(listOut, /C1 \(addressed\)/);

    // 7. Path traversal blocked
    const bad = await fetch(`${base}/__blot/notes?file=../../etc/passwd`);
    assert.equal(bad.status, 404);

    // 8. Empty notes + empty archive cleans up sidecars
    const clear = await fetch(`${base}/__blot/notes?file=sample.html`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ round: 1, notes: [], archive: [] })
    });
    assert.equal(clear.status, 200);
    assert.equal(fs.existsSync(mdPath), false);
    assert.equal(fs.existsSync(jsonPath), false);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Sidecar extracts ephemeral/region snapshots to disk and embeds context in Markdown", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "blot-snap-"));
  const demoHtml = path.join(tmpDir, "app.html");
  fs.writeFileSync(demoHtml, "<!DOCTYPE html><html><body><div id='menu'></div></body></html>\n", "utf8");

  const server = createServer(tmpDir);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  // Minimal valid 1x1 JPEG bytes encoded as base64
  const fakeJpegB64 = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

  try {
    const put = await fetch(`${base}/__blot/notes?file=app.html`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        round: 1,
        notes: [
          {
            id: "n-pop",
            num: 1,
            status: "open",
            ephemeral: true,
            text: "Popover menu clips on narrow viewports.",
            anchor: { selector: "#menu", tag: "div", text: "Export CSV", html: "<div id='menu'>Export CSV</div>" },
            region: {
              x: 100,
              y: 120,
              w: 220,
              h: 90,
              elements: [
                { selector: "#export-csv", tag: "button", text: "Export CSV" },
                { selector: "#export-pdf", tag: "button", text: "Export PDF" }
              ]
            },
            snapshot: `data:image/jpeg;base64,${fakeJpegB64}`,
            relPos: { rx: 0.5, ry: 0.5 },
            updatedAt: "2026-12-16T12:00:00.000Z"
          }
        ],
        archive: []
      })
    });
    assert.equal(put.status, 200);

    const imgPath = path.join(tmpDir, "app-c1.jpg");
    const jsonPath = path.join(tmpDir, "app.notes.json");
    const mdPath = path.join(tmpDir, "app.notes.md");

    assert.equal(fs.existsSync(imgPath), true);
    assert.equal(fs.readFileSync(imgPath).toString("base64"), fakeJpegB64);

    const savedJson = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
    assert.equal(savedJson.notes[0].snapshotFile, "app-c1.jpg");
    assert.equal(savedJson.notes[0].snapshot, undefined);
    assert.equal(savedJson.notes[0].ephemeral, true);
    assert.equal(savedJson.notes[0].region.elements.length, 2);

    const savedMd = fs.readFileSync(mdPath, "utf8");
    assert.match(savedMd, /- \*\*Context\*\*: ephemeral popover \/ overlay/);
    assert.match(savedMd, /- \*\*Region elements\*\*: `#export-csv` \("Export CSV"\); `#export-pdf` \("Export PDF"\)/);
    assert.match(savedMd, /- \*\*Snapshot\*\*: !\[C1 snapshot\]\(\.\/app-c1\.jpg\)/);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
