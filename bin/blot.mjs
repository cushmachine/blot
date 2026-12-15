#!/usr/bin/env node
/**
 * Blot CLI — unified entry point
 *
 * Usage:
 *   blot [dir|file.html] [--port 4310]        Start local artifacts server & shelf
 *   blot reply <file> <C1|1> "<reply>" [...]  Reply to a note and sync sidecar files
 *   blot list <file>                          List notes in the current round
 *   blot share <file> [--url <url>]           Generate a zero-backend 1-link share URL
 *   blot mcp [--dir <path>]                   Start zero-dependency stdio MCP server
 */

import { runServeCli } from "../src/serve.mjs";
import { runReplyCli } from "../src/reply.mjs";
import { runMcpServer } from "../src/mcp.mjs";
import { runShareCli } from "../src/share.mjs";

const args = process.argv.slice(2);
const cmd = args[0];

if (cmd === "reply") {
  runReplyCli(args.slice(1));
} else if (cmd === "list") {
  runReplyCli([args[1], "--list"]);
} else if (cmd === "share") {
  runShareCli(args.slice(1));
} else if (cmd === "mcp") {
  runMcpServer(args.slice(1));
} else if (cmd === "serve") {
  runServeCli(args.slice(1));
} else {
  runServeCli(args);
}
