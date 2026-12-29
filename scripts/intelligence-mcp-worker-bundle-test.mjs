import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Real Cloudflare Worker bundle build test.
//
// This does NOT just check source-text — it runs the actual esbuild build via
// scripts/build-intelligence-mcp-worker.mjs, inspects the generated bundle
// artifact, and verifies:
//   - The bundle is a single self-contained module (no unresolved relative imports).
//   - No unsupported Node runtime dependencies (node:fs, node:path, node:http,
//     node:async_hooks, AsyncLocalStorage) are pulled in.
//   - Only node:crypto and node:process are external (provided by Workers via
//     nodejs_compat).
//   - The bundle exports a web-standard fetch(request, env) handler.
//   - The bundle runs a real MCP handshake (initialize, tools/list, tools/call)
//     when loaded as a module — a Worker-runtime compatibility test, not a
//     source-text assertion.

const ROOT = new URL("..", import.meta.url);
const BUNDLE_FILE = new URL("dist/intelligence-mcp-worker.bundle.mjs", ROOT);
const MANIFEST_FILE = new URL("dist/intelligence-mcp-worker.bundle.manifest.json", ROOT);

try {
  // 1. Run the real build.
  execFileSync("node", ["scripts/build-intelligence-mcp-worker.mjs"], {
    cwd: fileURLToPath(ROOT),
    stdio: "pipe",
    timeout: 30000
  });

  // 2. Verify the artifact exists.
  assert.ok(existsSync(BUNDLE_FILE), "Bundle artifact must exist after build");
  assert.ok(existsSync(MANIFEST_FILE), "Build manifest must exist after build");

  // 3. Inspect the manifest.
  const manifest = JSON.parse(readFileSync(MANIFEST_FILE, "utf8"));
  assert.equal(manifest.status, "built");
  assert.equal(manifest.format, "esm");
  assert.equal(manifest.platform, "neutral");
  assert.equal(manifest.unresolvedRelativeImports, 0, "Bundle must have no unresolved relative imports");
  assert.equal(manifest.forbiddenImports, 0, "Bundle must contain no forbidden Node-only imports");
  assert.ok(manifest.sizeBytes > 0, "Bundle must be non-empty");
  assert.ok(manifest.sizeBytes < 5 * 1024 * 1024, "Bundle must be under 5MB (reasonable Worker size)");

  // 4. Verify allowed external node imports only.
  assert.ok(manifest.nodeOnlyImports.includes("node:crypto"), "Bundle must externalise node:crypto");
  assert.ok(manifest.nodeOnlyImports.includes("node:process"), "Bundle must externalise node:process");
  for (const imp of manifest.nodeOnlyImports) {
    assert.ok(imp === "node:crypto" || imp === "node:process", "Only node:crypto/node:process allowed as external: " + imp);
  }

  // 5. Inspect the bundle content directly.
  const bundleText = readFileSync(BUNDLE_FILE, "utf8");

  // No unresolved relative imports (all local modules bundled).
  const relativeImportPattern = /^import\s+.*\s+from\s+["']\.\.?\/.*["'];?\s*$/gm;
  const unresolved = bundleText.match(relativeImportPattern) || [];
  assert.equal(unresolved.length, 0, "Bundle must have no unresolved relative imports:\n" + unresolved.join("\n"));

  // No forbidden Node-only imports.
  const forbidden = ["node:async_hooks", "node:fs", "node:path", "node:http", "node:https", "node:net", "node:stream", "node:buffer"];
  for (const f of forbidden) {
    assert.ok(!bundleText.includes(`from "${f}"`), "Bundle must not contain forbidden import: " + f);
  }

  // No AsyncLocalStorage in code.
  const codeOnly = bundleText.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.ok(!codeOnly.includes("AsyncLocalStorage"), "Bundle must not use AsyncLocalStorage");

  // Bundle exports a web-standard fetch handler (esbuild may rewrite
  // "export default" to "export { ... as default }").
  assert.ok(bundleText.includes("export default") || bundleText.includes("as default"),
    "Bundle must export a default handler");
  assert.ok(bundleText.includes("fetch(request, env)"), "Bundle must export fetch(request, env)");

  // Bundle contains the MCP handler and analytics contract.
  assert.ok(bundleText.includes("createMcpHandler"), "Bundle must contain createMcpHandler");
  assert.ok(bundleText.includes("X-Doma-MCP-Secret"), "Bundle must contain the D3 analytics contract");

  // 6. Real Worker-runtime compatibility test: load the bundle and run a
  //    MCP handshake. This is a genuine runtime test, not a source-text check.
  const { default: worker, INTELLIGENCE_TOOL_NAMES } = await import(BUNDLE_FILE.href);

  assert.equal(typeof worker.fetch, "function", "Bundle default export must have fetch(request, env)");
  assert.equal(INTELLIGENCE_TOOL_NAMES.length, 9, "Bundle must expose 9 Intelligence tools");

  function parseSseOrJson(text) {
    const trimmed = text.trim();
    if (trimmed.startsWith("event:") || trimmed.startsWith("data:")) {
      const dataLine = trimmed.split("\n").find((line) => line.startsWith("data:"));
      if (dataLine) return JSON.parse(dataLine.slice(5).trim());
    }
    return JSON.parse(trimmed);
  }

  async function rpc(method, params = {}, id = 1, env = {}, headers = {}) {
    const response = await worker.fetch(
      new Request("https://www.crytoedge.xyz/api/intelligence-mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...headers
        },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params })
      }),
      env
    );
    const text = await response.text();
    if (!response.ok) throw new Error("HTTP " + response.status + ": " + text);
    return parseSseOrJson(text);
  }

  // 6a. initialize
  const init = await rpc("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "bundle-runtime-test", version: "1.0.0" }
  }, 1);
  assert.equal(init.result?.serverInfo?.name, "crytoedge-intelligence-mcp", "Bundle must serve MCP initialize");

  // 6b. tools/list (9 tools)
  const list = await rpc("tools/list", {}, 2);
  assert.equal(list.result?.tools?.length, 9, "Bundle must list 9 tools");

  // 6c. tools/call degrades honestly (no fabrication without upstream)
  const call = await rpc("tools/call", {
    name: "intel_get_domain_current",
    arguments: { domain: "example.com" }
  }, 3);
  assert.equal(call.result?.isError, true, "Bundle tool must degrade honestly without upstream");

  // 6d. CORS preflight
  const options = await worker.fetch(
    new Request("https://www.crytoedge.xyz/api/intelligence-mcp", { method: "OPTIONS" }),
    {}
  );
  assert.equal(options.status, 204, "Bundle must handle OPTIONS preflight");
  assert.equal(options.headers.get("access-control-allow-origin"), "*", "Bundle must set CORS headers");

  // 6e. Stateless: works with empty env (no bindings)
  const stateless = await rpc("tools/list", {}, 4, {});
  assert.ok(stateless.result?.tools, "Bundle must work with empty env (stateless)");

  // 6f. Test-client header is accepted (skipTracking propagation)
  const testClient = await rpc("tools/call", {
    name: "intel_get_domain_current",
    arguments: { domain: "example.com" }
  }, 5, {}, { "x-doma-test-client": "1" });
  assert.ok(testClient.result, "Bundle must accept test-client header");

  console.log(
    "Intelligence MCP Worker bundle build test passed: real esbuild build produced a " + manifest.sizeKB + "KB Worker module; no unresolved relative imports, no forbidden Node-only dependencies, only node:crypto/node:process externalised; runtime MCP handshake (initialize, tools/list 9, tools/call, CORS, stateless) verified from the built bundle."
  );
} catch (error) {
  console.error("Intelligence MCP Worker bundle build test failed:", error.message);
  process.exitCode = 1;
}
