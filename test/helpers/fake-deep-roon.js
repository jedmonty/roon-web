"use strict";

// A stand-in for deep-roon-mcp, run as a child process by the Deep Roon tests.
// It speaks MCP's stdio transport the way the real one does: JSON-RPC, one
// message per line, on stdin and stdout; its log goes to stderr; it ends when
// stdin closes. What a tool does is chosen by its arguments:
//   { crash: true }   the process exits mid-call
//   { hang: true }    never answers
//   { big: n }        answers with n kilobytes of text (one long line)
//   { fail: "why" }   a tool error
// Anything else answers { tool, args, http, read_only }: `http` is the port
// setting it was started with (there must be none).

const out = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
const log = (text) => process.stderr.write(`2026-01-01 12:00:00 deep-roon-mcp: ${text}\n`);

log("Roon Core: Test Core 2.0 at 10.1.2.3");
process.stdout.write("something printed that isn't a protocol message\n");
let initialized = false;

function handle(msg) {
  if (msg.method === "initialize") {
    initialized = true;
    return out({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: msg.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake-deep-roon", version: "0" } } });
  }
  if (msg.id === undefined) { if (msg.method === "notifications/cancelled") log(`cancelled ${msg.params.requestId}`); return; }
  if (msg.method === "tools/list") {
    return out({ jsonrpc: "2.0", id: msg.id, result: { tools: ["roon_status", "roon_dsp", "roon_dsp_set", "roon_bio", "roon_review", "roon_library_add"].map((name) => ({ name })) } });
  }
  if (msg.method === "tools/call") {
    const { name, arguments: args = {} } = msg.params;
    const answer = (value, isError) => out({ jsonrpc: "2.0", id: msg.id, result: { ...(isError ? { isError: true } : {}), content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }] } });
    if (!initialized) return answer("not initialized", true);
    if (args.crash) return process.exit(3);
    if (args.hang) return;
    if (args.fail) return answer(args.fail, true);
    if (args.big) return answer({ text: "é".repeat(args.big * 512) }); // 2 bytes each: n KB, split across many chunks
    if (name === "roon_status") return answer({ deep_roon_mcp: true });
    return answer({ tool: name, args, http: process.env.DEEP_ROON_HTTP || null, read_only: process.env.DEEP_ROON_READ_ONLY });
  }
  out({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Method not found" } });
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  for (let i = buffer.indexOf("\n"); i >= 0; i = buffer.indexOf("\n")) {
    const line = buffer.slice(0, i);
    buffer = buffer.slice(i + 1);
    if (line.trim()) handle(JSON.parse(line));
  }
});
process.stdin.on("close", () => process.exit(0));
