import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { decodeShareFragment } from "../src/share.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const binPath = path.join(repoRoot, "bin", "blot.mjs");

function startMcpClient(args = [], cwd = repoRoot) {
  const child = spawn("node", [binPath, "mcp", ...args], {
    cwd,
    env: { ...process.env, BLOT_NO_HUB: "1" },
    stdio: ["pipe", "pipe", "pipe"]
  });

  let stdoutBuf = "";
  const waiters = [];
  const incomingRequests = [];

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    stdoutBuf += chunk;
    let idx;
    while ((idx = stdoutBuf.indexOf("\n")) !== -1) {
      const line = stdoutBuf.slice(0, idx).trim();
      stdoutBuf = stdoutBuf.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.method && msg.id !== undefined) {
        incomingRequests.push(msg);
        for (let i = waiters.length - 1; i >= 0; i -= 1) {
          if (waiters[i].match(msg)) {
            const w = waiters.splice(i, 1)[0];
            w.resolve(msg);
          }
        }
        continue;
      }
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        if (waiters[i].match(msg)) {
          const w = waiters.splice(i, 1)[0];
          w.resolve(msg);
        }
      }
    }
  });

  let nextId = 1;

  function send(obj) {
    child.stdin.write(JSON.stringify(obj) + "\n");
  }

  function request(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${method}`)), 5000);
      waiters.push({
        match: (m) => m.id === id && !m.method,
        resolve: (m) => {
          clearTimeout(timer);
          resolve(m);
        }
      });
      send({ jsonrpc: "2.0", id, method, params });
    });
  }

  function waitForServerRequest(method) {
    const existingIdx = incomingRequests.findIndex((m) => m.method === method);
    if (existingIdx !== -1) {
      return Promise.resolve(incomingRequests.splice(existingIdx, 1)[0]);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout waiting for server ${method}`)), 5000);
      waiters.push({
        match: (m) => m.method === method,
        resolve: (m) => {
          clearTimeout(timer);
          resolve(m);
        }
      });
    });
  }

  function notify(method, params = {}) {
    send({ jsonrpc: "2.0", method, params });
  }

  async function close() {
    child.stdin.end();
    await new Promise((resolve) => {
      child.once("exit", resolve);
      setTimeout(() => {
        child.kill();
        resolve();
      }, 1000);
    });
  }

  return { send, request, notify, waitForServerRequest, close };
}

test("Blot MCP server stdio JSON-RPC initialize, roots discovery, read/reply/resolve round-trip", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "blot-mcp-"));
  const subDir = path.join(tmpDir, "pages");
  const ignoredDir = path.join(tmpDir, "node_modules", "pkg");
  fs.mkdirSync(subDir, { recursive: true });
  fs.mkdirSync(ignoredDir, { recursive: true });

  // Fixture 1: Local HTML artifact sidecar with archived round
  fs.writeFileSync(path.join(subDir, "pricing.html"), "<html><body><h1>Pricing</h1></body></html>", "utf8");
  fs.writeFileSync(
    path.join(subDir, "pricing.notes.json"),
    JSON.stringify(
      {
        schemaVersion: "1.1",
        file: "pages/pricing.html",
        round: 2,
        updatedAt: "2026-12-14T10:00:00.000Z",
        notes: [
          {
            id: "n-1",
            num: 1,
            status: "open",
            text: "Make the CTA button contrast stronger.",
            anchor: { selector: "#cta", tag: "button", heading: "Pricing", text: "Start free", html: "<button id='cta'>Start free</button>" },
            relPos: { rx: 0.5, ry: 0.5 },
            updatedAt: "2026-12-14T10:00:00.000Z"
          },
          {
            id: "n-2",
            num: 2,
            status: "open",
            text: "Check annual toggle spacing.",
            anchor: { selector: ".toggle", tag: "div", heading: "Pricing", text: "Annual", html: "<div class='toggle'>Annual</div>" },
            relPos: { rx: 0.25, ry: 0.5 },
            updatedAt: "2026-12-14T10:01:00.000Z"
          }
        ],
        archive: [
          {
            round: 1,
            archivedAt: "2026-12-13T18:00:00.000Z",
            notes: [
              { id: "n-old", num: 1, status: "resolved", text: "Fix typo in headline.", reply: "Fixed." }
            ]
          }
        ]
      },
      null,
      2
    ),
    "utf8"
  );

  // Fixture 2: Linked-folder Chrome Extension sidecar for a live web app URL (no .html file on disk)
  fs.writeFileSync(
    path.join(tmpDir, "localhost-3000-dashboard.notes.json"),
    JSON.stringify(
      {
        schemaVersion: "1.1",
        file: "http://localhost:3000/dashboard",
        round: 1,
        updatedAt: "2026-12-14T10:05:00.000Z",
        notes: [
          {
            id: "n-dash-1",
            num: 1,
            status: "open",
            text: "Sidebar icon looks misaligned on narrow widths.",
            anchor: { selector: "nav .logo", tag: "svg", heading: "Dashboard", text: "" },
            relPos: { rx: 0.5, ry: 0.5 }
          }
        ],
        archive: []
      },
      null,
      2
    ),
    "utf8"
  );

  // Ignored fixture inside node_modules
  fs.writeFileSync(
    path.join(ignoredDir, "skip.notes.json"),
    JSON.stringify({ round: 1, notes: [{ id: "x", num: 1, status: "open", text: "Ignore me" }], archive: [] }),
    "utf8"
  );

  // Start without --dir; supply workspace via MCP roots/list!
  const client = startMcpClient([], repoRoot);

  try {
    // 1. Initialize handshake
    const initRes = await client.request("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: { roots: { listChanged: true } },
      clientInfo: { name: "test-client", version: "1.0.0" }
    });
    assert.equal(initRes.result.protocolVersion, "2025-03-26");
    assert.equal(initRes.result.serverInfo.name, "blot");
    assert.ok(initRes.result.capabilities.tools);

    // 2. notifications/initialized triggers roots/list from server
    const rootsReqPromise = client.waitForServerRequest("roots/list");
    client.notify("notifications/initialized", {});
    const rootsReq = await rootsReqPromise;
    client.send({
      jsonrpc: "2.0",
      id: rootsReq.id,
      result: { roots: [{ uri: pathToFileURL(tmpDir).href, name: "tmp-workspace" }] }
    });

    // 3. tools/list exposes all 7 expected tools
    const listToolsRes = await client.request("tools/list", {});
    const toolNames = listToolsRes.result.tools.map((t) => t.name).sort();
    assert.deepEqual(toolNames, [
      "blot_add_note",
      "blot_create_share_link",
      "blot_list_notes",
      "blot_read_notes",
      "blot_reply",
      "blot_resolve",
      "blot_watch_notes"
    ]);

    // 4. blot_list_notes discovers both valid sidecars and skips node_modules
    const listRes = await client.request("tools/call", {
      name: "blot_list_notes",
      arguments: {}
    });
    assert.ok(!listRes.result.isError);
    const listed = JSON.parse(listRes.result.content[0].text);
    assert.equal(listed.count, 2);
    const relPaths = listed.files.map((f) => f.file).sort();
    assert.deepEqual(relPaths, [
      "localhost-3000-dashboard.notes.json",
      "pages/pricing.notes.json"
    ]);

    // 5. blot_read_notes (workspace-wide markdown)
    const allMdRes = await client.request("tools/call", {
      name: "blot_read_notes",
      arguments: {}
    });
    const allMd = allMdRes.result.content[0].text;
    assert.match(allMd, /Make the CTA button contrast stronger\./);
    assert.match(allMd, /Sidebar icon looks misaligned/);

    // 6. blot_read_notes (single file JSON)
    const singleJsonRes = await client.request("tools/call", {
      name: "blot_read_notes",
      arguments: { file: "pages/pricing.html", format: "json" }
    });
    const singleJson = JSON.parse(singleJsonRes.result.content[0].text);
    assert.equal(singleJson.round, 2);
    assert.equal(singleJson.notes.length, 2);
    assert.equal(singleJson.archivedRounds, 1);

    // 7. blot_reply (batch: C1 addressed, C2 open clarifying question)
    const replyRes = await client.request("tools/call", {
      name: "blot_reply",
      arguments: {
        file: "pages/pricing.notes.json",
        replies: [
          { note: "C1", reply: "Darkened CTA ink to #0F172A for 9.4:1 contrast." },
          { note: "2", reply: "Did you mean 8px or 12px gap?", status: "open" }
        ]
      }
    });
    assert.ok(!replyRes.result.isError);
    const replyOut = JSON.parse(replyRes.result.content[0].text);
    assert.equal(replyOut.updated.length, 2);
    assert.equal(replyOut.updated[0].status, "addressed");
    assert.equal(replyOut.updated[1].status, "open");

    // Verify both .notes.json and .notes.md updated on disk
    const pricingMd = fs.readFileSync(path.join(subDir, "pricing.notes.md"), "utf8");
    assert.match(pricingMd, /Darkened CTA ink to #0F172A/);
    assert.match(pricingMd, /Did you mean 8px or 12px gap\?/);

    // 8. blot_reply on linked-folder URL sidecar preserves original URL in record.file
    const dashReplyRes = await client.request("tools/call", {
      name: "blot_reply",
      arguments: {
        file: "localhost-3000-dashboard.notes.json",
        note: "C1",
        reply: "Aligned SVG to 20x20 grid."
      }
    });
    assert.ok(!dashReplyRes.result.isError);
    const dashJson = JSON.parse(
      fs.readFileSync(path.join(tmpDir, "localhost-3000-dashboard.notes.json"), "utf8")
    );
    assert.equal(dashJson.file, "http://localhost:3000/dashboard");
    assert.equal(dashJson.notes[0].status, "addressed");

    // 9. blot_resolve: resolve C1, then list_archive
    const resolveRes = await client.request("tools/call", {
      name: "blot_resolve",
      arguments: { file: "pages/pricing.notes.json", note: "C1", action: "resolve" }
    });
    assert.ok(!resolveRes.result.isError);
    const resolvedOut = JSON.parse(resolveRes.result.content[0].text);
    assert.equal(resolvedOut.status, "resolved");

    const archiveRes = await client.request("tools/call", {
      name: "blot_resolve",
      arguments: { file: "pages/pricing.notes.json", action: "list_archive" }
    });
    const archiveOut = JSON.parse(archiveRes.result.content[0].text);
    assert.equal(archiveOut.archivedRounds, 1);
    assert.equal(archiveOut.archive[0].notes[0].text, "Fix typo in headline.");

    // 10. blot_add_note drops AI-authored critique notes into a brand-new sidecar
    const addRes = await client.request("tools/call", {
      name: "blot_add_note",
      arguments: {
        file: "pages/audit.html",
        sourceUrl: "http://localhost:3000/audit",
        notes: [
          {
            selector: "#hero-cta",
            tag: "button",
            elementText: "Start free",
            heading: "Hero",
            text: "Button contrast is 3.4:1 — darken ink for WCAG AA."
          },
          {
            tag: "h1",
            elementText: "Audit Dashboard",
            text: "Tighten headline tracking slightly."
          }
        ]
      }
    });
    assert.ok(!addRes.result.isError);
    const addOut = JSON.parse(addRes.result.content[0].text);
    assert.equal(addOut.added.length, 2);
    assert.equal(addOut.added[0].label, "A1");
    assert.equal(addOut.added[1].label, "A2");
    const auditMd = fs.readFileSync(path.join(subDir, "audit.notes.md"), "utf8");
    assert.match(auditMd, /### A1 \[agent\]/);
    assert.match(auditMd, /Button contrast is 3\.4:1/);

    // Verify A1 can be resolved via blot_resolve using "A1" reference
    const resolveAiRes = await client.request("tools/call", {
      name: "blot_resolve",
      arguments: { file: "pages/audit.notes.json", note: "A1", action: "resolve" }
    });
    assert.ok(!resolveAiRes.result.isError);

    // 11. blot_create_share_link generates a valid zero-backend share link for AI critiques
    const shareRes = await client.request("tools/call", {
      name: "blot_create_share_link",
      arguments: {
        url: "https://acme.cloud/pricing",
        notes: [
          {
            selector: "#pro-cta",
            tag: "button",
            elementText: "Start 14-day trial",
            text: "Add 'No credit card required' beneath the primary button."
          }
        ]
      }
    });
    assert.ok(!shareRes.result.isError);
    const shareOut = JSON.parse(shareRes.result.content[0].text);
    assert.equal(shareOut.count, 1);
    assert.equal(shareOut.isPublicUrl, true);
    assert.match(shareOut.shareUrl, /^https:\/\/cushmachine\.github\.io\/blot\/s#/);
    const decodedShare = decodeShareFragment(shareOut.shareUrl.split("#")[1]);
    assert.equal(decodedShare.notes[0].author, "agent");
    assert.equal(decodedShare.notes[0].anchor.text, "Start 14-day trial");

    // 12. Path traversal outside root is rejected
    const badRes = await client.request("tools/call", {
      name: "blot_read_notes",
      arguments: { file: "../../etc/passwd" }
    });
    assert.equal(badRes.result.isError, true);
  } finally {
    await client.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
