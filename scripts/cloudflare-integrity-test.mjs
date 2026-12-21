import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [packageText, wranglerText, ignoreText, worker, indexHtml, agentsHtml, robots, openapiText] = await Promise.all([
  readFile("package.json", "utf8"),
  readFile("wrangler.jsonc", "utf8"),
  readFile(".assetsignore", "utf8"),
  readFile("cloudflare/worker.js", "utf8"),
  readFile("index.html", "utf8"),
  readFile("agents.html", "utf8"),
  readFile("robots.txt", "utf8"),
  readFile("openapi.json", "utf8")
]);

const pkg = JSON.parse(packageText);
const config = JSON.parse(wranglerText);
const openapi = JSON.parse(openapiText);

assert.equal(config.name, "domacatcher-preview");
assert.equal(config.main, "cloudflare/worker.js");
assert.equal(config.vars.PREVIEW_MODE, "true");
assert.equal(config.d1_databases, undefined, "Preview Worker must not bind the production D1 database");
assert.equal(pkg.dependencies?.["@d3-inc/d3-edge-cloudflare-adapter"], "0.5.0");
assert.ok(!pkg.dependencies?.["@d3-inc/d3-dna-vercel-middleware"]);
assert.ok(worker.includes('from "@d3-inc/d3-edge-cloudflare-adapter"'));
assert.ok(worker.includes('env.PREVIEW_MODE === "true"'));
assert.ok(worker.includes('request.headers.get("x-doma-test-client") === "1"'));
assert.ok(worker.includes("Leaderboard writes are disabled on this preview deployment"));
assert.ok(worker.includes("stored: false"));
assert.ok(worker.includes("Analytics writes are disabled on preview."));
assert.ok(worker.includes('storage: preview ? "unbound on preview"'));
assert.ok(ignoreText.includes(".wrangler/"));
assert.ok(ignoreText.includes("bun.lock"));
assert.ok(ignoreText.includes("*.map"));
assert.ok(indexHtml.includes('name="robots" content="noindex, nofollow, noarchive"'));
assert.ok(agentsHtml.includes('name="robots" content="noindex, nofollow, noarchive"'));
assert.ok(robots.includes("Disallow: /"));
assert.equal(openapi.openapi, "3.1.0");
assert.ok(openapi.servers.some(server => server.url.includes("domacatcher-preview")));
assert.ok(openapi.paths["/api/mcp"]);
assert.ok(openapi.paths["/api/domain-catalog"]);
assert.ok(openapi.paths["/api/knowledge-base"]);

console.log("Cloudflare migration integrity: PASS");
console.log("Preview isolation, D3 adapter, no D1 binding, noindex, OpenAPI, and build-artifact exclusions are valid.");
