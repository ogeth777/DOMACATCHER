import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Real reproducible Cloudflare Worker bundle builder for the D3 DNA edge
// Worker, the D3 DNA-wrapped Intelligence MCP Worker, and the D3 DNA-wrapped
// main DOMA CATCHER MCP Worker.
//
// Three bundles are produced:
//   1. dist/d3-dna-edge-worker.bundle.mjs
//      Standalone DNA edge Worker (workers/d3-dna/worker.js). Attached to the
//      zone with a route www.crytoedge.xyz/* and proxies pass-traffic to the
//      main domacatcher-preview Worker via a service binding (ORIGIN).
//   2. dist/intelligence-mcp-worker-dna.bundle.mjs
//      The Intelligence MCP Worker wrapped with withD3Edge()
//      (workers/intelligence-mcp/worker-dna.js). Its own zone routes are more
//      specific than the edge Worker's /* route, so it runs its own DNA check
//      via withD3Edge().
//   3. dist/main-mcp-worker-dna.bundle.mjs
//      The main DOMA CATCHER MCP Worker (18 tools) wrapped with withD3Edge()
//      (workers/main-mcp/worker-dna.js). Its own zone routes (/api/mcp and
//      /api/mcp/*) are more specific than the edge Worker's /* route, so it
//      runs its own DNA check via withD3Edge().
//
// Platform: neutral with node:* externalised. Cloudflare Workers provide
// node:crypto and node:process natively via the nodejs_compat flag. No
// Node-only modules are allowed in the bundle.

const OUT_DIR = new URL("../dist/", import.meta.url);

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

const TARGETS = [
  {
    name: "d3-dna-edge-worker",
    entry: new URL("../workers/d3-dna/worker.js", import.meta.url),
    outFile: new URL("../dist/d3-dna-edge-worker.bundle.mjs", import.meta.url),
    manifestFile: new URL("../dist/d3-dna-edge-worker.bundle.manifest.json", import.meta.url),
    sourceEntry: "workers/d3-dna/worker.js",
    compatFlag: "nodejs_compat"
  },
  {
    name: "intelligence-mcp-worker-dna",
    entry: new URL("../workers/intelligence-mcp/worker-dna.js", import.meta.url),
    outFile: new URL("../dist/intelligence-mcp-worker-dna.bundle.mjs", import.meta.url),
    manifestFile: new URL("../dist/intelligence-mcp-worker-dna.bundle.manifest.json", import.meta.url),
    sourceEntry: "workers/intelligence-mcp/worker-dna.js",
    compatFlag: "nodejs_compat"
  },
  {
    name: "main-mcp-worker-dna",
    entry: new URL("../workers/main-mcp/worker-dna.js", import.meta.url),
    outFile: new URL("../dist/main-mcp-worker-dna.bundle.mjs", import.meta.url),
    manifestFile: new URL("../dist/main-mcp-worker-dna.bundle.manifest.json", import.meta.url),
    sourceEntry: "workers/main-mcp/worker-dna.js",
    compatFlag: "nodejs_compat"
  }
];

function checkForbidden(source, label) {
  const codeOnly = source.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  for (const forbidden of FORBIDDEN_IMPORTS) {
    const patterns = [
      `from "${forbidden}"`,
      `from '${forbidden}'`,
      `require("${forbidden}")`,
      `require('${forbidden}')`
    ];
    for (const pattern of patterns) {
      if (codeOnly.includes(pattern)) {
        throw new Error(`${label} entry must not import forbidden Node-only module: ${forbidden}`);
      }
    }
  }
  if (codeOnly.includes("AsyncLocalStorage")) {
    throw new Error(`${label} entry must not use AsyncLocalStorage`);
  }
}

async function buildTarget(target) {
  const entrySource = await readFile(target.entry, "utf8");
  checkForbidden(entrySource, target.name);

  await build({
    entryPoints: [fileURLToPath(target.entry)],
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    external: ["node:*"],
    outfile: fileURLToPath(target.outFile),
    logLevel: "warning",
    sourcemap: false,
    minify: false,
    legalComments: "none"
  });

  const bundleText = await readFile(target.outFile, "utf8");
  const size = Buffer.byteLength(bundleText, "utf8");

  // No unresolved relative imports.
  const relativeImportPattern = /^import\s+.*\s+from\s+["']\.\.?\/.*["'];?\s*$/gm;
  const unresolvedRelative = bundleText.match(relativeImportPattern) || [];
  if (unresolvedRelative.length > 0) {
    throw new Error(`${target.name} bundle has unresolved relative imports:\n` + unresolvedRelative.join("\n"));
  }

  // No forbidden Node-only imports in the bundle.
  for (const forbidden of FORBIDDEN_IMPORTS) {
    const pattern = `from "${forbidden}"`;
    if (bundleText.includes(pattern)) {
      throw new Error(`${target.name} bundle contains forbidden Node-only import: ${forbidden}`);
    }
  }

  // Allowed external node: imports: node:crypto, node:process and node:url only
  // (node:url is used by domain-intelligence.js for domainToASCII normalisation,
  // which Cloudflare Workers provide via nodejs_compat).
  const nodeImports = [...bundleText.matchAll(/from\s+["'](node:[a-z]+)["']/g)].map((m) => m[1]);
  const allowedNode = new Set(["node:crypto", "node:process", "node:url"]);
  for (const imp of nodeImports) {
    if (!allowedNode.has(imp)) {
      throw new Error(`${target.name} bundle contains unexpected node: import: ${imp} (allowed: node:crypto, node:process, node:url)`);
    }
  }

  // Verify the adapter is actually present in the bundle (real D3 DNA, not a stub).
  if (target.name === "d3-dna-edge-worker" && !bundleText.includes("withD3Edge") && !bundleText.includes("d3-dna-cloudflare-adapter")) {
    throw new Error(`${target.name} bundle missing the D3 DNA adapter`);
  }
  if (target.name === "intelligence-mcp-worker-dna" && !bundleText.includes("withD3Edge")) {
    throw new Error(`${target.name} bundle missing withD3Edge wrapper`);
  }
  if (target.name === "intelligence-mcp-worker-dna" && !bundleText.includes("createIntelligenceMcpServer")) {
    throw new Error(`${target.name} bundle missing createIntelligenceMcpServer`);
  }
  if (target.name === "main-mcp-worker-dna" && !bundleText.includes("withD3Edge")) {
    throw new Error(`${target.name} bundle missing withD3Edge wrapper`);
  }
  if (target.name === "main-mcp-worker-dna" && !bundleText.includes("buildServer")) {
    throw new Error(`${target.name} bundle missing buildServer (18-tool DOMA CATCHER MCP handler)`);
  }
  if (target.name === "main-mcp-worker-dna" && !bundleText.includes("registerTool")) {
    throw new Error(`${target.name} bundle missing registerTool (MCP tool registration)`);
  }

  await mkdir(dirname(fileURLToPath(OUT_DIR)), { recursive: true });
  const manifest = {
    status: "built",
    entry: target.sourceEntry,
    bundle: target.outFile.pathname.replace(/^\.\.\//, ""),
    format: "esm",
    platform: "neutral",
    target: "es2022",
    external: ["node:crypto", "node:process"],
    sizeBytes: size,
    sizeKB: Math.round(size / 1024),
    nodeOnlyImports: nodeImports,
    unresolvedRelativeImports: unresolvedRelative.length,
    forbiddenImports: 0,
    forbiddenImportsChecked: FORBIDDEN_IMPORTS,
    compatibilityFlagRequired: target.compatFlag,
    d3Dna: true
  };
  await writeFile(target.manifestFile, JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}

async function main() {
  const manifests = [];
  for (const target of TARGETS) {
    manifests.push(await buildTarget(target));
  }
  console.log(JSON.stringify({
    status: "built",
    bundles: manifests.map((m) => ({
      entry: m.entry,
      bundle: m.bundle,
      sizeBytes: m.sizeBytes,
      sizeKB: m.sizeKB,
      externalNodeImports: m.nodeOnlyImports,
      unresolvedRelativeImports: 0,
      forbiddenImports: 0,
      compatibilityFlag: m.compatibilityFlagRequired,
      d3Dna: true
    })),
  }, null, 2));
}

main().catch((error) => {
  console.error("D3 DNA Worker build failed:", error.message || error);
  process.exitCode = 1;
});
