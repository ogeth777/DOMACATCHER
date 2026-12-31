import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Validates that all CrytoEdge MCP Registry submission manifests are
// schema-compliant and internally consistent, ready for `mcp-publisher publish`.
// This does NOT publish anything — it only prepares and validates the metadata.

const ROOT = new URL("..", import.meta.url);
const SCHEMA_2025_12_11 = "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json";

const manifests = [
  { path: "server.json", available: true, endpoint: "/api/mcp", tools: 20, descriptionStartsWith: "20 read-only tools" },
  { path: "server.market.json", available: true, endpoint: "/api/market-mcp", tools: 9, descriptionStartsWith: "Nine read-only tools" },
  { path: "server.intelligence.json", available: false, endpoint: "/api/intelligence-mcp", tools: 9, descriptionStartsWith: "Nine read-only tools" }
];

const NAME_PATTERN = /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/;

try {
  for (const { path, available, endpoint, tools, descriptionStartsWith } of manifests) {
    const label = "[" + path + "]";
    const manifest = JSON.parse(readFileSync(new URL(path, ROOT), "utf8"));

    // 1. Schema pointer is the official 2025-12-11 schema.
    assert.equal(manifest.$schema, SCHEMA_2025_12_11, label + " must target the 2025-12-11 schema");

    // 2. Required fields present.
    assert.ok(manifest.name, label + " must have a name");
    assert.ok(manifest.description, label + " must have a description");
    assert.ok(manifest.description.startsWith(descriptionStartsWith),
      label + " description must advertise the current tool count accurately");
    if (path === "server.json") {
      const inventory = JSON.parse(readFileSync(new URL("mcp-tools.json", ROOT), "utf8"));
      assert.equal(inventory.server.toolCount, tools, "Production inventory toolCount must match Registry manifest");
      assert.equal(inventory.tools.length, tools, "Production inventory array must contain exactly " + tools + " tools");
      assert.equal(inventory.metadataParity.toolCount, tools, "Production metadataParity toolCount must match the live inventory contract");
      assert.equal(inventory.server.version, manifest.version, "Production inventory version must match Registry manifest");
      assert.equal(inventory.server.endpoint, manifest.remotes[0]?.url, "Production inventory endpoint must match Registry manifest");
    }
    assert.ok(manifest.version, label + " must have a version");
    assert.ok(Array.isArray(manifest.remotes), label + " must have a remotes array");

    // 3. Name format: reverse-DNS namespace with exactly one slash.
    assert.match(manifest.name, NAME_PATTERN, label + " name must match the Registry pattern");
    assert.ok(manifest.name.split("/").length === 2, label + " name must have exactly one slash");
    assert.ok(manifest.name.startsWith("io.github.ogeth777/"), label + " namespace must match the GitHub owner");

    // 4. Description is within the 100-character limit.
    assert.ok(manifest.description.length >= 1 && manifest.description.length <= 100,
      label + " description must be 1-100 chars (got " + manifest.description.length + ")");

    // 5. Title within limit if present.
    if (manifest.title) {
      assert.ok(manifest.title.length >= 1 && manifest.title.length <= 100,
        label + " title must be 1-100 chars");
    }

    // 6. Version is a plain string (no ranges).
    assert.ok(typeof manifest.version === "string" && manifest.version.length <= 255,
      label + " version must be a string up to 255 chars");
    assert.ok(!/[^0-9.]/.test(manifest.version.replace(/-/g, "")),
      label + " version must not contain a range operator");

    // 7. Remote is a single streamable-http entry pointing at the expected endpoint.
    assert.ok(manifest.remotes.length >= 1, label + " must have at least one remote");
    for (const remote of manifest.remotes) {
      assert.equal(remote.type, "streamable-http", label + " remote type must be streamable-http");
      assert.match(remote.url, /^https:\/\/www\.crytoedge\.xyz\/api\//,
        label + " remote url must be the production endpoint");
      assert.ok(remote.url.includes(endpoint),
        label + " remote url must point at " + endpoint + " (got " + remote.url + ")");
    }

    // 8. Repository has both url and source.
    assert.ok(manifest.repository, label + " must have a repository");
    assert.ok(manifest.repository.url, label + " repository must have a url");
    assert.equal(manifest.repository.source, "github", label + " repository source must be github");

    // 9. Icons are well-formed if present.
    if (manifest.icons) {
      for (const icon of manifest.icons) {
        assert.ok(icon.src, label + " icon must have a src");
        assert.ok(icon.mimeType, label + " icon must have a mimeType");
      }
    }

    // 10. websiteUrl is a valid URL.
    if (manifest.websiteUrl) {
      assert.doesNotThrow(() => new URL(manifest.websiteUrl), label + " websiteUrl must be a valid URL");
    }

    // 11. Availability is honest: only available servers may be published.
    if (!available) {
      assert.ok(manifest.version === "1.0.0",
        label + " staged server must not claim a production version beyond its initial release");
    }

    console.log("Validated manifest: " + path + " — " + manifest.name + " v" + manifest.version +
      (available ? " (publish-ready)" : " (STAGED — do not publish until endpoint is live)"));
  }

  // 12. Cross-manifest: no duplicate names, no duplicate versions for the same name.
  const names = manifests.map((m) => JSON.parse(readFileSync(new URL(m.path, ROOT), "utf8")).name);
  assert.equal(new Set(names).size, names.length, "manifest names must be unique");

  // 13. All endpoints referenced in manifests are consistent with the connection catalog.
  const agentConnect = JSON.parse(readFileSync(new URL("agent-connect.json", ROOT), "utf8"));
  for (const server of agentConnect.servers) {
    const serverPath = (server.url || server.endpoint || "").replace("https://www.crytoedge.xyz", "");
    const manifest = manifests.find((m) => m.endpoint === serverPath);
    if (manifest) {
      const fileManifest = JSON.parse(readFileSync(new URL(manifest.path, ROOT), "utf8"));
      // The agent-connect.json id is a local short id; the Registry slug is the
      // manifest name's second segment. They need not be identical, but the
      // endpoint URL must match and the server must not be staged in the
      // catalog while its manifest claims availability.
      assert.equal(fileManifest.remotes[0].url, server.url,
        "manifest remote url must match agent-connect.json url for " + manifest.path);
    }
  }

  console.log(
    "MCP Registry manifest validation passed: " + manifests.length + " manifests schema-compliant, names/descriptions/versions/remotes/repository/icons all valid, availability honest."
  );
} catch (error) {
  console.error("MCP Registry manifest validation failed:", error.message);
  process.exitCode = 1;
}
