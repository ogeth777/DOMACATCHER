// Real reproducible Cloudflare Worker bundle builder for the CrytoEdge
// DOMA CATCHER main MCP Worker (the full 20-tool /api/mcp handler).
//
// Bundles workers/main-mcp/worker.js and ALL its local relative imports
// (../../api/mcp-core.js, domain-catalog.js, knowledge-base.js,
// knowledge-parser.js, knowledge-index.generated.js,
// docs/cloudflare/domain-intelligence-source/domain-intelligence.js,
// domain-watchlist.js) plus the external npm dependencies
// (@modelcontextprotocol/server, zod) into a single deployable Worker module.
//
// Platform: neutral with node:* externalised. Cloudflare Workers provide
// node:crypto, node:process and node:url natively via the nodejs_compat flag,
// so they are kept as external imports in the bundle (not inlined, not
// polyfilled). No Node-only modules (node:fs, node:path, node:http,
// node:async_hooks) are allowed — the bundle would not be a valid Worker if
// it pulled those in.

import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ENTRY = new URL("../workers/main-mcp/worker.js", import.meta.url);
const OUT_DIR = new URL("../dist/", import.meta.url);
const OUT_FILE = new URL("../dist/main-mcp-worker.bundle.mjs", import.meta.url);

const FORBIDDEN_IMPORTS = [
  "node:async_hooks",
  "node:fs",
  "node:path",
  "node:http",
  "node:https",
  "node:net",
  "node:stream",
  "node:buffer"
];

async function main() {
  // 1. Read and validate the entry source.
  const entrySource = await readFile(ENTRY, "utf8");
  const codeOnly = entrySource.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

  for (const forbidden of FORBIDDEN_IMPORTS) {
    const patterns = [
      `from "${forbidden}"`,
      `from '${forbidden}'`,
      `require("${forbidden}")`,
      `require('${forbidden}')`
    ];
    for (const pattern of patterns) {
      if (codeOnly.includes(pattern)) {
        throw new Error("Bundle entry must not import forbidden Node-only module: " + forbidden);
      }
    }
  }
  if (codeOnly.includes("AsyncLocalStorage")) {
    throw new Error("Bundle entry must not use AsyncLocalStorage");
  }

  // 2. Bundle with esbuild.
  await build({
    entryPoints: [fileURLToPath(ENTRY)],
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    external: ["node:*"],
    outfile: fileURLToPath(OUT_FILE),
    logLevel: "warning",
    sourcemap: false,
    minify: false,
    legalComments: "none"
  });

  // Read the bundle back from disk to verify its contents.
  const bundleText = await readFile(OUT_FILE, "utf8");
  const size = Buffer.byteLength(bundleText, "utf8");

  // No unresolved relative imports (all local modules must be bundled).
  const relativeImportPattern = /^import\s+.*\s+from\s+["']\.\.?\/.*["'];?\s*$/gm;
  const unresolvedRelative = bundleText.match(relativeImportPattern) || [];
  if (unresolvedRelative.length > 0) {
    throw new Error("Bundle has unresolved relative imports:\n" + unresolvedRelative.join("\n"));
  }

  // No forbidden Node-only imports (node:fs, node:path, etc.) in the bundle.
  for (const forbidden of FORBIDDEN_IMPORTS) {
    const pattern = `from "${forbidden}"`;
    if (bundleText.includes(pattern)) {
      throw new Error("Bundle contains forbidden Node-only import: " + forbidden);
    }
  }

  // Allowed external node: imports: node:crypto, node:process and node:url only
  // (node:url is used by domain-intelligence.js for domainToASCII normalisation,
  // which Cloudflare Workers provide via nodejs_compat).
  const nodeImports = [...bundleText.matchAll(/from\s+["'](node:[a-z]+)["']/g)].map((m) => m[1]);
  const allowedNode = new Set([
    "node:crypto",
    "node:process",
    "node:url"
  ]);
  for (const imp of nodeImports) {
    if (!allowedNode.has(imp)) {
      throw new Error("Bundle contains unexpected node: import: " + imp + " (allowed: node:crypto, node:process, node:url)");
    }
  }

  // 3. Write the build manifest (bundle already written by esbuild).
  await mkdir(dirname(fileURLToPath(OUT_DIR)), { recursive: true });

  const manifest = {
    status: "built",
    entry: "workers/main-mcp/worker.js",
    bundle: "dist/main-mcp-worker.bundle.mjs",
    format: "esm",
    platform: "neutral",
    target: "es2022",
    external: [...allowedNode].sort(),
    sizeBytes: size,
    sizeKB: Math.round(size / 1024),
    nodeOnlyImports: nodeImports,
    unresolvedRelativeImports: unresolvedRelative.length,
    forbiddenImports: 0,
    forbiddenImportsChecked: FORBIDDEN_IMPORTS,
    compatibilityFlagRequired: "nodejs_compat"
  };
  await writeFile(new URL("../dist/main-mcp-worker.bundle.manifest.json", import.meta.url),
    JSON.stringify(manifest, null, 2) + "\n");

  console.log(JSON.stringify({
    status: "built",
    entry: manifest.entry,
    bundle: manifest.bundle,
    sizeBytes: manifest.sizeBytes,
    sizeKB: manifest.sizeKB,
    externalNodeImports: nodeImports,
    unresolvedRelativeImports: 0,
    forbiddenImports: 0,
    compatibilityFlag: "nodejs_compat"
  }, null, 2));
}

main().catch((error) => {
  console.error("Main MCP Worker build failed:", error.message || error);
  process.exitCode = 1;
});
