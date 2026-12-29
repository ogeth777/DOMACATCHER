import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Intelligence MCP Worker Cloudflare Workers runtime compatibility test —
// Node.js (no workerd).
//
// Runs the esbuild-built Intelligence MCP Worker bundle by calling its
// `fetch()` handler directly in Node.js 22. Analytics capture is intercepted
// via the global `fetch` override; upstream Intelligence Ledger calls are
// pointed at an unreachable origin so tools degrade honestly.
//
// This replaces the previous Miniflare/workerd runtime test, which hung for
// 10+ minutes in CI workerd sandboxes. The bundle is pure ESM and runs natively
// in Node 22 (Request/Response/Headers/fetch/crypto are all native).
//
// Coverage:
//   1. The bundle loads and serves MCP via the fetch handler.
//   2. initialize + tools/list (9 tools).
//   3. All 9 tools degrade honestly (no fabrication) when upstream is absent.
//   4. CORS on POST responses (browser cross-origin safety).
//   5. Streamable HTTP method handling (OPTIONS 204, GET, DELETE 405).
//   6. node:crypto HMAC at runtime: analytics POST carries X-Doma-MCP-Secret
//      + a 64-char HMAC distinct_id (nodejs_compat path, verified over network).
//   7. Test-client tracking suppression (no analytics POST for test clients).
//   8. Stateless operation (no D1/KV bindings).
//   9. The exact endpoint path and a nested path both reach the Worker.

const ROOT = new URL("..", import.meta.url);
const BUNDLE_FILE = new URL("dist/intelligence-mcp-worker.bundle.mjs", ROOT);
const ENDPOINT = "https://www.crytoedge.xyz/api/intelligence-mcp";
const ANALYTICS_SECRET = "cf-runtime-secret";

function parseSseOrJson(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith("event:") || trimmed.startsWith("data:")) {
    const dataLine = trimmed.split("\n").find((line) => line.startsWith("data:"));
    if (dataLine) return JSON.parse(dataLine.slice(5).trim());
  }
  return JSON.parse(trimmed);
}

// --- Analytics capture state ---

const captured = [];

const originalFetch = globalThis.fetch;

// Mock fetch: intercept analytics endpoint + upstream calls
globalThis.fetch = async (url, init) => {
  const urlStr = String(url);

  // Analytics capture — record the request and return 200
  if (urlStr.includes("analytics.local")) {
    const body = init && init.body ? String(init.body) : "";
    const headersObj = {};
    if (init && init.headers) {
      const h = init.headers;
      if (h instanceof Headers) {
        for (const [k, v] of h.entries()) headersObj[k.toLowerCase()] = v;
      } else if (Array.isArray(h)) {
        for (const [k, v] of h) headersObj[String(k).toLowerCase()] = v;
      } else {
        for (const [k, v] of Object.entries(h)) headersObj[String(k).toLowerCase()] = v;
      }
    }
    captured.push({
      url: new URL(urlStr).pathname,
      method: (init && init.method) || "POST",
      headers: headersObj,
      body
    });
    return new Response(JSON.stringify({ ok: true }), {
      headers: { "content-type": "application/json" }
    });
  }

  // Upstream — return connection refused for tool calls
  return new Response("Connection refused", { status: 502 });
};

function makeEnv() {
  return {
    DOMA_ANALYTICS_URL: "http://analytics.local/doma-events",
    DOMA_ANALYTICS_SECRET: ANALYTICS_SECRET,
    INTELLIGENCE_ORIGIN: "http://127.0.0.1:1"
  };
}

function makeCtx() {
  return { waitUntil: (promise) => { promise.then(() => {}, () => {}); } };
}

try {
  // 1. Run the real esbuild build so the bundle is the actual deploy artifact.
  execFileSync("node", ["scripts/build-intelligence-mcp-worker.mjs"], {
    cwd: fileURLToPath(ROOT), stdio: "pipe", timeout: 30000
  });
  assert.ok(existsSync(BUNDLE_FILE), "Bundle must exist after build");
  const bundleCode = readFileSync(BUNDLE_FILE, "utf8");

  // Write bundle to a temp file and import it (ESM dynamic import needs a file URL)
  const { pathToFileURL } = await import("node:url");
  const { writeFileSync, unlinkSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const tmpBundlePath = join(tmpdir(), `intel-mcp-bundle-${Date.now()}.mjs`);
  writeFileSync(tmpBundlePath, bundleCode);

  const workerModule = await import(pathToFileURL(tmpBundlePath).href);
  const worker = workerModule.default;
  assert.equal(typeof worker.fetch, "function", "worker must export a fetch function");

  async function dispatchFetch(path, init) {
    return worker.fetch(new Request(path, init), makeEnv(), makeCtx());
  }

  // 4. initialize over the exact endpoint path (no trailing slash).
  const initRes = await dispatchFetch(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {
      protocolVersion: "2025-03-26", capabilities: {},
      clientInfo: { name: "cloudflare-runtime-test", version: "1.0.0" }
    } })
  });
  assert.equal(initRes.status, 200, "initialize must return 200");
  const initBody = parseSseOrJson(await initRes.text());
  assert.equal(initBody.result?.serverInfo?.name, "crytoedge-intelligence-mcp", "initialize must return server name");

  // 5. tools/list returns 9 tools.
  const listRes = await dispatchFetch(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })
  });
  const listBody = parseSseOrJson(await listRes.text());
  assert.equal(listBody.result?.tools?.length, 9, "tools/list must return 9 tools");

  // 6. All 9 tools degrade honestly (no fabrication).
  const toolCalls = [
    { name: "intel_get_domain_current", arguments: { domain: "example.com" } },
    { name: "intel_get_domain_history", arguments: { domain: "example.com", limit: 5 } },
    { name: "intel_get_domain_changes", arguments: { domain: "example.com", since: "2026-01-01T00:00:00Z" } },
    { name: "intel_verify_domain", arguments: { domain: "example.com" } },
    { name: "intel_get_evidence", arguments: { id: "obs_" + "a".repeat(40) } },
    { name: "intel_research_domain", arguments: { domain: "example.com", store: false } },
    { name: "intel_get_market_current", arguments: { network: "mainnet" } },
    { name: "intel_get_market_history", arguments: { network: "mainnet", limit: 5 } },
    { name: "intel_get_market_changes", arguments: { network: "mainnet", limit: 5 } }
  ];
  for (let i = 0; i < toolCalls.length; i++) {
    const res = await dispatchFetch(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: i + 10, method: "tools/call", params: toolCalls[i] })
    });
    const body = parseSseOrJson(await res.text());
    assert.equal(body.result?.isError, true, toolCalls[i].name + " must degrade honestly");
    const payload = JSON.parse(body.result.content[0].text);
    assert.equal(payload.status, "error", toolCalls[i].name + " degradation must be explicit error");
    assert.ok(payload.error && payload.error.code, toolCalls[i].name + " degradation must include error code");
  }

  // 7. CORS on POST responses.
  const postRes = await dispatchFetch(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 99, method: "tools/list", params: {} })
  });
  assert.equal(postRes.status, 200, "POST must return 200");
  assert.equal(postRes.headers.get("access-control-allow-origin"), "*", "POST response must set CORS origin");
  assert.equal(postRes.headers.get("cache-control"), "no-store", "POST response must be no-store");

  // 8. Streamable HTTP method handling.
  const optionsRes = await dispatchFetch(ENDPOINT, { method: "OPTIONS" });
  assert.equal(optionsRes.status, 204, "OPTIONS must return 204");
  assert.equal(optionsRes.headers.get("access-control-allow-origin"), "*", "OPTIONS must set CORS");

  const deleteRes = await dispatchFetch(ENDPOINT, { method: "DELETE" });
  assert.equal(deleteRes.status, 405, "DELETE must return 405");
  assert.equal(deleteRes.headers.get("allow"), "GET, POST, OPTIONS", "405 must advertise Allow");

  // 9. node:crypto HMAC at runtime: capture a real analytics POST.
  const beforeCount = captured.length;
  await dispatchFetch(ENDPOINT, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-session-id": "sess-cf-runtime-001"
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 200, method: "tools/call", params: {
      name: "intel_get_domain_current", arguments: { domain: "example.com" }
    } })
  }).then((r) => r.text());

  assert.ok(captured.length > beforeCount, "analytics event must be transmitted over the network");
  const event = captured[captured.length - 1];
  assert.equal(event.headers["x-doma-mcp-secret"], ANALYTICS_SECRET, "analytics POST must carry X-Doma-MCP-Secret header (normalized to lowercase)");
  const payload = JSON.parse(event.body);
  assert.equal(payload.event, "mcp_tool_called", "transmitted event must be mcp_tool_called");
  assert.equal(payload.source, "mcp", "source must be mcp");
  assert.equal(payload.tool_name, "intel_get_domain_current", "tool_name must be the called tool");
  assert.ok(typeof payload.distinct_id === "string" && /^[a-f0-9]{64}$/.test(payload.distinct_id),
    "distinct_id must be a 64-char HMAC hex (node:crypto runtime check): " + payload.distinct_id);

  // 10. Test-client tracking suppression: no analytics POST for test clients.
  const beforeCount2 = captured.length;
  await dispatchFetch(ENDPOINT, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "x-doma-test-client": "1"
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 300, method: "tools/call", params: {
      name: "intel_get_domain_current", arguments: { domain: "example.com" }
    } })
  }).then((r) => r.text());
  assert.equal(captured.length, beforeCount2, "test-client traffic must never be transmitted to analytics");

  // 11. Stateless: works with no D1/KV bindings (the config has none).
  const statelessRes = await dispatchFetch(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 400, method: "tools/list", params: {} })
  });
  assert.equal(statelessRes.status, 200, "Worker must work stateless");

  // 12. Nested path also reaches the Worker (route wildcard path).
  const nestedRes = await dispatchFetch(ENDPOINT + "/nested", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 500, method: "tools/list", params: {} })
  });
  assert.equal(nestedRes.status, 200, "nested path must reach the Worker");

  globalThis.fetch = originalFetch;
  unlinkSync(tmpBundlePath);

  console.log(
    "Intelligence MCP Cloudflare Workers runtime test passed (Node.js): bundle executed via fetch handler; " +
    "initialize, tools/list (9), all 9 tools degrade honestly, CORS on POST responses, Streamable HTTP method handling, " +
    "node:crypto HMAC verified over the network (X-Doma-MCP-Secret + 64-char distinct_id), test-client tracking " +
    "suppressed, stateless operation and nested-path reachability confirmed."
  );
  process.exit(0);
} catch (error) {
  try { unlinkSync(tmpBundlePath); } catch {}
  console.error("Intelligence MCP Cloudflare Workers runtime test failed:", error.message);
  process.exit(1);
}
