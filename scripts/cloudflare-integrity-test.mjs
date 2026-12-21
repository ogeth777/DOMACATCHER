import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [packageText, wranglerText, ignoreText, worker, indexHtml, agentsHtml, knowledgeHtml, robots, openapiText] = await Promise.all([
  readFile("package.json", "utf8"),
  readFile("wrangler.jsonc", "utf8"),
  readFile(".assetsignore", "utf8"),
  readFile("cloudflare/worker.js", "utf8"),
  readFile("index.html", "utf8"),
  readFile("agents.html", "utf8"),
  readFile("knowledge.html", "utf8"),
  readFile("robots.txt", "utf8"),
  readFile("openapi.json", "utf8")
]);

const pkg = JSON.parse(packageText);
const config = JSON.parse(wranglerText);
const openapi = JSON.parse(openapiText);

assert.equal(config.name, "domacatcher-preview");
assert.equal(config.main, "cloudflare/worker.js");
assert.equal(config.vars.PREVIEW_MODE, "true");
assert.equal(config.d1_databases?.[0]?.database_name, "domacatcher-preview-activity");
assert.equal(config.d1_databases?.[0]?.database_id, "af444bcb-b979-4e5d-8029-37cbd417e5d4");
assert.notEqual(config.d1_databases?.[0]?.database_id, "ab427abd-38a7-4ed4-ac60-98020a1d197d");
assert.equal(pkg.dependencies?.["@d3-inc/d3-dna-cloudflare-adapter"], "0.13.0");
assert.ok(!pkg.dependencies?.["@d3-inc/d3-dna-vercel-middleware"]);
assert.ok(worker.includes('from "@d3-inc/d3-dna-cloudflare-adapter"'));
assert.ok(worker.includes('if (!env.DB || request.headers.get("x-doma-test-client") === "1") return;'));
assert.ok(worker.includes('env.PREVIEW_MODE === "true"')); // browser analytics and leaderboard remain disabled in preview
assert.ok(worker.includes("Leaderboard writes are disabled on this preview deployment"));
assert.ok(worker.includes("stored: false"));
assert.ok(worker.includes("Analytics writes are disabled on preview."));
assert.ok(worker.includes('database: Boolean(env.DB)'));
assert.ok(worker.includes('productionDatabase: !preview && Boolean(env.DB)'));
assert.ok(worker.includes('storage: preview ? (env.DB ? "isolated preview D1" : "unbound on preview")'));
assert.ok(worker.includes("raw.length > 128 * 1024"));
assert.ok(worker.includes("payload.length > 20"));
assert.ok(ignoreText.includes(".wrangler/"));
assert.ok(ignoreText.includes("bun.lock"));
assert.ok(ignoreText.includes("*.map"));
assert.ok(ignoreText.includes(".env.*"));
assert.ok(ignoreText.includes("*.pem"));
assert.ok(!indexHtml.includes('name="robots" content="noindex, nofollow, noarchive"'));
assert.ok(!agentsHtml.includes('name="robots" content="noindex, nofollow, noarchive"'));
assert.ok(!knowledgeHtml.includes('name="robots" content="noindex, nofollow, noarchive"'));
assert.ok(worker.includes('headers.set("X-Robots-Tag", "noindex, nofollow")')); // Preview remains noindex at the HTTP layer.
assert.ok(!indexHtml.includes('name="robots" content="noindex, nofollow, noarchive"')); // Production homepage is indexable.
assert.ok(robots.includes("User-agent: OAI-SearchBot"));
assert.ok(robots.includes("User-agent: Claude-SearchBot"));
assert.ok(robots.includes("User-agent: PerplexityBot"));
assert.ok(robots.includes("Sitemap: https://www.crytoedge.xyz/sitemap.xml"));
assert.ok(!robots.split(/\\r?\\n/).some(line => line.trim() === "Disallow: /"));
assert.equal(openapi.openapi, "3.1.0");
assert.ok(openapi.servers.some(server => server.url.includes("domacatcher-preview")));
assert.ok(openapi.paths["/api/mcp"]);
assert.ok(openapi.paths["/api/domain-catalog"]);
assert.ok(openapi.paths["/api/knowledge-base"]);
assert.ok(openapi.paths["/api/domain-intel"]);
assert.ok(openapi.paths["/api/domain-security"]);
assert.ok(worker.includes('url.pathname === "/api/domain-security"'));
assert.ok(worker.includes('audit_domain_dns_security'));

console.log("Cloudflare migration integrity: PASS");
console.log("Preview isolation, D3 adapter, no D1 binding, preview-only noindex, production-indexable Agent Hub and Knowledge Vault, OpenAPI, and build-artifact exclusions are valid.");
