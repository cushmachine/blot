import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { createHubClient } from "../src/hub.mjs";
import { createMcpHandler } from "../src/mcp.mjs";

async function getFreePort() {
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const { port } = srv.address();
  await new Promise((r) => srv.close(r));
  return port;
}

test("Live MCP Hub shares one port across parallel agents, scopes #tags per session, streams SSE replies, and wakes blot_watch_notes", async () => {
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "blot-hub-test-"));
  const port = await getFreePort();

  // Two parallel MCP agent sessions sharing the exact same hub port
  const hubA = createHubClient({ port, dataDir: tmpDataDir, hostIfFree: true });
  const hubB = createHubClient({ port, dataDir: tmpDataDir, hostIfFree: true });
  const mcpA = createMcpHandler({ defaultDirs: [tmpDataDir], enableHub: true, hubClient: hubA });
  const mcpB = createMcpHandler({ defaultDirs: [tmpDataDir], enableHub: true, hubClient: hubB });

  const fakeJpegB64 = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

  try {
    assert.equal(await hubA.ensureRunning(), true, "First MCP session starts hub");
    assert.equal(await hubB.ensureRunning(), true, "Second MCP session shares existing hub");

    // Browser Tab 1 pushes a note with a cropped snapshot
    const sync1 = await hubA.upsertPage({
      pageKey: "http://localhost:3000/dashboard",
      url: "http://localhost:3000/dashboard",
      title: "Dashboard",
      round: 1,
      notes: [
        {
          id: "n-dash-1",
          num: 1,
          status: "open",
          ephemeral: true,
          text: "Tighten header padding",
          snapshot: `data:image/jpeg;base64,${fakeJpegB64}`,
          anchor: { selector: "header h1", tag: "h1", text: "Dashboard" },
          updatedAt: new Date().toISOString()
        }
      ],
      archive: []
    });
    assert.equal(sync1.ok, true);
    assert.equal(sync1.tag, "dashboard");

    // Browser Tab 2 pushes a note on a different route
    const sync2 = await hubA.upsertPage({
      pageKey: "http://localhost:3000/billing",
      url: "http://localhost:3000/billing",
      title: "Billing",
      round: 1,
      notes: [
        {
          id: "n-bill-1",
          num: 1,
          status: "open",
          text: "Rename Upgrade button",
          anchor: { selector: "#upgrade", tag: "button", text: "Upgrade" },
          updatedAt: new Date().toISOString()
        }
      ],
      archive: []
    });
    assert.equal(sync2.ok, true);
    assert.equal(sync2.tag, "billing");

    // Unbound agent reading with 2 active tabs gets crisp #tag disambiguation
    const disambig = await mcpA.callTool("blot_read_notes", {});
    assert.match(disambig.content[0].text, /#dashboard/);
    assert.match(disambig.content[0].text, /#billing/);

    // Lock Agent A to #dashboard and Agent B to #billing
    const readA = await mcpA.callTool("blot_read_notes", { page: "#dashboard" });
    assert.match(readA.content[0].text, /Tighten header padding/);
    assert.match(readA.content[0].text, /dashboard-c1\.jpg/);
    assert.equal(fs.existsSync(path.join(tmpDataDir, "snapshots", "dashboard-c1.jpg")), true);

    const readB = await mcpB.callTool("blot_read_notes", { page: "#billing" });
    assert.match(readB.content[0].text, /Rename Upgrade button/);

    // Subsequent calls without `page` stay locked to each agent's own tab!
    const replyA = await mcpA.callTool("blot_reply", {
      note: "C1",
      reply: "Reduced header padding to 12px."
    });
    const replyAData = JSON.parse(replyA.content[0].text);
    assert.equal(replyAData.live, true);
    assert.equal(replyAData.tag, "#dashboard");
    assert.equal(replyAData.updated[0].status, "addressed");

    // Agent B adds a live Electric Violet A2 critique pin to #billing (not #dashboard!)
    const addB = await mcpB.callTool("blot_add_note", {
      selector: "#plan-card",
      tag: "div",
      elementText: "Pro Plan",
      text: "Add annual savings callout."
    });
    const addBData = JSON.parse(addB.content[0].text);
    assert.equal(addBData.live, true);
    assert.equal(addBData.tag, "#billing");
    assert.equal(addBData.added[0].label, "A2");

    // Verify multi-turn messages array on #dashboard
    const dashAfter = await hubA.getPage("#dashboard");
    assert.equal(dashAfter.page.notes[0].messages.length, 2);
    assert.equal(dashAfter.page.notes[0].messages[0].author, "human");
    assert.equal(dashAfter.page.notes[0].messages[1].author, "agent");
    assert.equal(dashAfter.page.notes[0].messages[1].text, "Reduced header padding to 12px.");

    // Verify blot_watch_notes wakes up immediately when Chrome sends a follow-up reply
    const watchPromise = mcpA.callTool("blot_watch_notes", { timeoutSeconds: 5 });
    await new Promise((r) => setTimeout(r, 80));
    await hubA.upsertPage({
      pageKey: "http://localhost:3000/dashboard",
      url: "http://localhost:3000/dashboard",
      title: "Dashboard",
      round: 1,
      notes: [
        {
          ...dashAfter.page.notes[0],
          status: "open",
          messages: [
            ...dashAfter.page.notes[0].messages,
            { author: "human", text: "Looks great, maybe 14px instead?", at: new Date().toISOString() }
          ]
        }
      ],
      archive: []
    });
    const watchRes = await watchPromise;
    assert.match(watchRes.content[0].text, /Looks great, maybe 14px instead\?/);
  } finally {
    hubB.close();
    hubA.close();
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }
});
