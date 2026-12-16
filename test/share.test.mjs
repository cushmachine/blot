import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildShareUrl,
  decodeShareFragment,
  encodeShareFragment,
  fromBase64Url,
  isPubliclyReachableUrl,
  toBase64Url
} from "../src/share.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

test("Stateless 1-link share codec round-trips and matches browser CompressionStream gzip", async () => {
  const input = {
    url: "https://example.com/pricing",
    round: 2,
    notes: [
      {
        num: 1,
        status: "open",
        text: "Tighten hero headline line-height.",
        anchor: {
          selector: "h1.hero",
          tag: "h1",
          heading: "Pricing",
          text: "Simple pricing",
          html: "<h1 class=\"hero\">Simple pricing</h1>"
        },
        tab: { label: "Annual", selector: "[data-tab='annual']" },
        relPos: { rx: 0.42, ry: 0.65 },
        pagePos: { x: 300, y: 120 }
      },
      {
        num: 2,
        author: "agent",
        status: "addressed",
        ephemeral: true,
        text: "Bump button contrast.",
        reply: "Darkened text to #0F172A.",
        anchor: { selector: "#cta", tag: "button", heading: "Pricing", text: "Start" },
        tab: { label: "Data / Invoices", selector: "#tab-inv", selectors: ["#nav-data", "#tab-inv"] },
        region: {
          x: 100,
          y: 200,
          w: 240,
          h: 90,
          elements: [
            { selector: "#cta", tag: "button", text: "Start" },
            { selector: "#secondary", tag: "button", text: "Learn more" }
          ]
        },
        relPos: { rx: 0.5, ry: 0.5 },
        pagePos: { x: 420, y: 260 }
      },
      {
        num: 3,
        status: "resolved",
        text: "Already resolved — should be omitted from share link."
      }
    ]
  };

  // 1. Node encode -> Node decode round-trip
  const shareUrl = buildShareUrl(input);
  assert.match(shareUrl, /^https:\/\/cushmachine\.github\.io\/blot\/s#[A-Za-z0-9_-]+$/);
  const fragment = shareUrl.split("#")[1];
  const decoded = decodeShareFragment(fragment);

  assert.equal(decoded.url, "https://example.com/pricing");
  assert.equal(decoded.pageKey, "https://example.com/pricing");
  assert.equal(decoded.hostLabel, "example.com");
  assert.equal(decoded.isPublicUrl, true);
  assert.equal(decoded.round, 2);
  assert.equal(decoded.notes.length, 2); // resolved note omitted
  assert.equal(decoded.notes[0].author, "human");
  assert.equal(decoded.notes[0].text, "Tighten hero headline line-height.");
  assert.equal(decoded.notes[0].tab.label, "Annual");
  assert.equal(decoded.notes[1].author, "agent");
  assert.equal(decoded.notes[1].status, "addressed");
  assert.equal(decoded.notes[1].reply, "Darkened text to #0F172A.");
  assert.equal(decoded.notes[1].ephemeral, true);
  assert.deepEqual(decoded.notes[1].tab.selectors, ["#nav-data", "#tab-inv"]);
  assert.equal(decoded.notes[1].region.w, 240);
  assert.equal(decoded.notes[1].region.elements.length, 2);
  assert.equal(decoded.notes[1].region.elements[1].selector, "#secondary");

  // 2. Interop check: Browser DecompressionStream("gzip") decodes Node-encoded fragment
  const gzBytes = fromBase64Url(fragment);
  const ds = new DecompressionStream("gzip");
  const browserText = await new Response(new Blob([gzBytes]).stream().pipeThrough(ds)).text();
  const browserParsed = JSON.parse(browserText);
  assert.equal(browserParsed.v, 1);
  assert.equal(browserParsed.u, "https://example.com/pricing");
  assert.equal(browserParsed.n.length, 2);

  // 3. Interop check: Browser CompressionStream("gzip") encodes -> Node decodeShareFragment reads it
  const cs = new CompressionStream("gzip");
  const compressedBuf = await new Response(
    new Blob([JSON.stringify(browserParsed)]).stream().pipeThrough(cs)
  ).arrayBuffer();
  const browserFragment = toBase64Url(new Uint8Array(compressedBuf));
  const decodedFromBrowser = decodeShareFragment(browserFragment);
  assert.equal(decodedFromBrowser.notes.length, 2);
  assert.equal(decodedFromBrowser.notes[1].reply, "Darkened text to #0F172A.");

  // 4. URL safety & public vs private detection
  assert.equal(isPubliclyReachableUrl("https://blot.dev/demo"), true);
  assert.equal(isPubliclyReachableUrl("http://localhost:3000/app"), false);
  assert.equal(isPubliclyReachableUrl("http://127.0.0.1:4310/demo.html"), false);
  assert.equal(isPubliclyReachableUrl("http://192.168.1.25/test"), false);
  assert.equal(isPubliclyReachableUrl("file:///Users/me/demo.html"), false);
  assert.equal(isPubliclyReachableUrl("javascript:alert(1)"), false);

  assert.throws(
    () => encodeShareFragment({ url: "javascript:alert(1)", notes: [] }),
    /http:\/\/, https:\/\/, or file:\/\//
  );

  // 5. CLI `blot share --url ... --json ...` creates a decodable agent critique link
  const cliOut = execFileSync(
    "node",
    [
      path.join(repoRoot, "bin/blot.mjs"),
      "share",
      "--url",
      "http://localhost:3000/dashboard",
      "--json",
      JSON.stringify([{ tag: "button", elementText: "Publish", text: "Add loading spinner state." }])
    ],
    { encoding: "utf8" }
  ).trim();
  assert.match(cliOut, /^https:\/\/cushmachine\.github\.io\/blot\/s#[A-Za-z0-9_-]+$/);
  const cliDecoded = decodeShareFragment(cliOut.split("#")[1]);
  assert.equal(cliDecoded.url, "http://localhost:3000/dashboard");
  assert.equal(cliDecoded.notes[0].author, "agent");
  assert.equal(cliDecoded.notes[0].anchor.tag, "button");
  assert.equal(cliDecoded.notes[0].anchor.text, "Publish");
});
