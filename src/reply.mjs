/**
 * Agent CLI helper for replying to & inspecting Blot sidecar notes in-place.
 * Keeps `<file>.notes.json` and `<file>.notes.md` in sync.
 */

import fs from "node:fs";
import path from "node:path";
import { readSidecar, writeSidecar } from "./store.mjs";

function usage() {
  console.log(
    [
      "Usage:",
      '  blot reply <artifact.html> <C1|1|noteId> "<reply text>" [--status addressed|open|resolved]',
      "  blot list <artifact.html>"
    ].join("\n")
  );
}

function findNote(notes, ref) {
  const cleaned = String(ref || "").trim();
  const numMatch = /^c?(\d+)$/i.exec(cleaned);
  if (numMatch) {
    const targetNum = Number(numMatch[1]);
    return notes.find((n) => Number(n.num) === targetNum) || null;
  }
  return notes.find((n) => n.id === cleaned) || null;
}

export function runReplyCli(args, rootDir = process.cwd()) {
  if (args.length === 0 || args.includes("-h") || args.includes("--help")) {
    usage();
    process.exit(args.length === 0 ? 1 : 0);
  }

  let status = null;
  let listMode = false;
  const positional = [];

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--list") {
      listMode = true;
    } else if (args[i] === "--status" && args[i + 1]) {
      status = args[i + 1];
      i += 1;
    } else {
      positional.push(args[i]);
    }
  }

  const [fileArg, noteRef, replyText] = positional;
  if (!fileArg) {
    console.error("Error: Missing target artifact path.");
    process.exit(1);
  }

  const absInput = path.resolve(rootDir, fileArg);
  const baseRoot = absInput.startsWith(path.resolve(rootDir) + path.sep)
    ? path.resolve(rootDir)
    : path.dirname(absInput);

  const loaded = readSidecar(absInput, baseRoot);
  if (!loaded || (!fs.existsSync(loaded.paths.htmlAbs) && !fs.existsSync(loaded.paths.jsonPath))) {
    console.error(`Error: Target file or sidecar not found: ${fileArg}`);
    process.exit(1);
  }

  const { paths, record } = loaded;

  if (listMode) {
    console.log(
      `${record.file} (Round ${record.round} · ${record.notes.length} notes · ${record.archive.length} archived rounds)`
    );
    if (record.notes.length === 0) {
      console.log("  (no active notes)");
      return;
    }
    for (const n of record.notes) {
      const tab = n.tab?.label ? ` [${n.tab.label}]` : "";
      console.log(`  C${n.num} (${n.status})${tab}: ${n.text}`);
      if (n.reply) console.log(`    ↳ Agent: ${n.reply}`);
    }
    return;
  }

  if (!noteRef) {
    console.error("Error: Missing note reference (e.g. C1).");
    process.exit(1);
  }

  const note = findNote(record.notes, noteRef);
  if (!note) {
    console.error(`Error: Note "${noteRef}" not found in Round ${record.round} of ${record.file}.`);
    process.exit(1);
  }

  const nextStatus = status || (replyText ? "addressed" : note.status);
  if (!["open", "addressed", "resolved"].includes(nextStatus)) {
    console.error(`Error: Invalid --status "${nextStatus}". Expected open, addressed, or resolved.`);
    process.exit(1);
  }

  const now = new Date().toISOString();
  if (typeof replyText === "string" && replyText.trim()) {
    note.reply = replyText.trim();
    note.repliedAt = now;
  }
  note.status = nextStatus;
  note.resolvedAt = nextStatus === "resolved" ? now : null;
  note.updatedAt = now;

  writeSidecar(paths.htmlAbs, record, baseRoot);
  console.log(
    `Updated C${note.num} -> ${note.status} in ${path.relative(rootDir, paths.jsonPath)} & ${path.relative(rootDir, paths.mdPath)}`
  );
}
