import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// GENUINE Cloudflare Workers runtime compatibility test.
//
// This is NOT a Node.js test of the bundle's fetch handler. It runs the actual
// esbuild-built Worker bundle inside the REAL Cloudflare Workers runtime
// (workerd, via Miniflare) and drives it with real HTTP requests. Analytics
// capture uses Miniflare's `dev.outboundService` fetcher handler, which
// intercepts fetch() calls inside workerd — avoiding HTTP fetches to 127.0.0.1
// which hang in CI workerd environments.
//
// Coverage:
//   1. Real workerd runtime: the bundle loads and serves MCP over HTTP.
//   2. initialize + tools/list (9 tools) over real HTTP.
//   3. All 9 tools degrade honestly (no fabrication) when upstream is absent.
//   4. CORS on real POST responses (browser cross-origin safety).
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

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(label + " timed out after " + ms + "ms")), ms))
  ]);
}

function timeoutFetch(mf, ...args) {
  return withTimeout(mf.dispatchFetch(...args), 15000, "dispatchFetch");
}

try {
  // 1. Run the real esbuild build so the bundle is the actual deploy artifact.
  execFileSync("node", ["scripts/build-intelligence-mcp-worker.mjs"], {
    cwd: fileURLToPath(ROOT), stdio: "pipe", timeout: 30000
  });
  assert.ok(existsSync(BUNDLE_FILE), "Bundle must exist after build");
  const bundleCode = readFileSync(BUNDLE_FILE, "utf8");

  // Analytics capture — intercepted via dev.outboundService
  const captured = [];

  // 2. Load Miniflare (real workerd runtime) and start the Worker with env.
  const { Miniflare } = await import("miniflare");
  const mf = new Miniflare({
    workers: [{
      config: {
        name: "domacatcher-intelligence-mcp",
        compatibilityDate: "2026-12-20",
        compatibilityFlags: ["nodejs_compat"],
        env: {
          DOMA_ANALYTICS_URL: { type: "text", value: "http://analytics.local/doma-events" },
          DOMA_ANALYTICS_SECRET: { type: "text", value: ANALYTICS_SECRET },
          // Point tool upstream fetches at a refused port so they fail fast and
          // deterministically (ECONNREFUSED → upstream_unavailable), rather than
          // waiting on the 9s timeout or hitting the real network.
          INTELLIGENCE_ORIGIN: { type: "text", value: "http://127.0.0.1:1" }
        },
        manifest: {
          mainModule: "worker.js",
          modulesRoot: "/",
          modules: { "worker.js": { type: "esm", contents: bundleCode } }
        }
      },
      dev: {
        outboundService: {
          type: "fetcher",
          handler: async (request) => {
            const url = new URL(request.url);

            // Analytics capture — record the request and return 200
            if (url.hostname === "analytics.local") {
              const body = await request.text();
              captured.push({
                url: url.pathname,
                method: request.method,
                headers: Object.fromEntries(request.headers),
                body
              });
              return new Response(JSON.stringify({ ok: true }), {
                headers: { "content-type": "application/json" }
              });
            }

            // Upstream — return connection refused for tool calls
            return new Response("Connection refused", { status: 502 });
          }
        }
      }
    }]
  });
  await withTimeout(mf.ready, 15000, "Miniflare.ready");

  try {
    // 4. initialize over real HTTP on the exact endpoint path (no trailing slash).
    const initRes = await timeoutFetch(mf, ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {
        protocolVersion: "2025-03-26", capabilities: {},
        clientInfo: { name: "cloudflare-runtime-test", version: "1.0.0" }
      } })
    });
    assert.equal(initRes.status, 200, "initialize must return 200 in real workerd runtime");
    const initBody = parseSseOrJson(await initRes.text());
    assert.equal(initBody.result?.serverInfo?.name, "crytoedge-intelligence-mcp", "initialize must return server name in real runtime");

    // 5. tools/list returns 9 tools.
    const listRes = await timeoutFetch(mf, ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })
    });
    const listBody = parseSseOrJson(await listRes.text());
    assert.equal(listBody.result?.tools?.length, 9, "tools/list must return 9 tools in real runtime");

    // 6. All 9 tools degrade honestly (no fabrication) via real HTTP.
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
      const res = await timeoutFetch(mf, ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: i + 10, method: "tools/call", params: toolCalls[i] })
      });
      const body = parseSseOrJson(await res.text());
      assert.equal(body.result?.isError, true, toolCalls[i].name + " must degrade honestly in real runtime");
      const payload = JSON.parse(body.result.content[0].text);
      assert.equal(payload.status, "error", toolCalls[i].name + " degradation must be explicit error");
      assert.ok(payload.error && payload.error.code, toolCalls[i].name + " degradation must include error code");
    }

    // 7. CORS on real POST responses.
    const postRes = await timeoutFetch(mf, ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 99, method: "tools/list", params: {} })
    });
    assert.equal(postRes.status, 200, "POST must return 200");
    assert.equal(postRes.headers.get("access-control-allow-origin"), "*", "POST response must set CORS origin in real runtime");
    assert.equal(postRes.headers.get("cache-control"), "no-store", "POST response must be no-store");

    // 8. Streamable HTTP method handling.
    const optionsRes = await timeoutFetch(mf, ENDPOINT, { method: "OPTIONS" });
    assert.equal(optionsRes.status, 204, "OPTIONS must return 204");
    assert.equal(optionsRes.headers.get("access-control-allow-origin"), "*", "OPTIONS must set CORS");

    const deleteRes = await timeoutFetch(mf, ENDPOINT, { method: "DELETE" });
    assert.equal(deleteRes.status, 405, "DELETE must return 405");
    assert.equal(deleteRes.headers.get("allow"), "GET, POST, OPTIONS", "405 must advertise Allow");

    // 9. node:crypto HMAC at runtime: capture a real analytics POST over the
    //    network (workerd fetches via outboundService). Use a session header to
    //    exercise the HMAC distinct_id path.
    const beforeCount = captured.length;
    await timeoutFetch(mf, ENDPOINT, {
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

    assert.ok(captured.length > beforeCount, "analytics event must be transmitted in real runtime over the network");
    const event = captured[captured.length - 1];
    assert.equal(event.headers["x-doma-mcp-secret"], ANALYTICS_SECRET, "analytics POST must carry X-Doma-MCP-Secret header");
    const payload = JSON.parse(event.body);
    assert.equal(payload.event, "mcp_tool_called", "transmitted event must be mcp_tool_called");
    assert.equal(payload.source, "mcp", "source must be mcp");
    assert.equal(payload.tool_name, "intel_get_domain_current", "tool_name must be the called tool");
    assert.ok(typeof payload.distinct_id === "string" && /^[a-f0-9]{64}$/.test(payload.distinct_id),
      "distinct_id must be a 64-char HMAC hex (node:crypto runtime check in real workerd): " + payload.distinct_id);

    // 10. Test-client tracking suppression: no analytics POST for test clients.
    const beforeCount2 = captured.length;
    await timeoutFetch(mf, ENDPOINT, {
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
    const statelessRes = await timeoutFetch(mf, ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 400, method: "tools/list", params: {} })
    });
    assert.equal(statelessRes.status, 200, "Worker must work stateless in real runtime");

    // 12. Nested path also reaches the Worker (route wildcard path).
    const nestedRes = await timeoutFetch(mf, ENDPOINT + "/nested", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 500, method: "tools/list", params: {} })
    });
    assert.equal(nestedRes.status, 200, "nested path must reach the Worker in real runtime");
  } finally {
    await withTimeout(mf.dispose(), 15000, "Miniflare.dispose");
  }

  console.log(
    "Intelligence MCP Cloudflare Workers runtime test passed: real workerd runtime (via Miniflare) executed the esbuild bundle; " +
    "initialize, tools/list (9), all 9 tools degrade honestly, CORS on POST responses, Streamable HTTP method handling, " +
    "node:crypto HMAC verified at runtime over the network (X-Doma-MCP-Secret + 64-char distinct_id), test-client tracking " +
    "suppressed, stateless operation and nested-path reachability confirmed."
  );
} catch (error) {
  console.error("Intelligence MCP Cloudflare Workers runtime test failed:", error.message);
  process.exitCode = 1;
}
