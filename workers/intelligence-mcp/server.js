// CrytoEdge Intelligence MCP server factory (Cloudflare-Worker-safe shared module).
//
// This module contains the Node-runtime-free parts of the Intelligence MCP
// service: the tool-name list and the server factory. It deliberately avoids
// @modelcontextprotocol/node and any Node-only server adapter so it can be
// bundled into a Cloudflare Worker. The Node-style HTTP handler in
// api/intelligence-mcp.js re-exports these same symbols and adds the
// toNodeHandler wrapper for the local Node test server.

import * as z from "zod/v4";
import { McpServer } from "@modelcontextprotocol/server";
import {
  INTELLIGENCE_TOOL_NAMES,
  createIntelligenceToolHandlers
} from "../market-pulse/intelligence-tools.js";

export { INTELLIGENCE_TOOL_NAMES, createIntelligenceToolHandlers };

export function createIntelligenceMcpServer(options = {}) {
  const server = new McpServer({
    name: "crytoedge-intelligence-mcp",
    version: "1.0.0"
  });
  const handlers = createIntelligenceToolHandlers(options);

  server.registerTool(
    "intel_get_domain_current",
    {
      description: "Retrieve current public DNS, RDAP and DNS-security intelligence for a domain without storing a new snapshot.",
      inputSchema: {
        domain: z.string().min(1).max(253).describe("Public hostname only, e.g. example.com")
      },
      outputSchema: z.object({}).passthrough().describe('Current public DNS, RDAP and DNS-security observations for one domain, with collection time, source provenance and partial errors.'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    handlers.intel_get_domain_current
  );

  server.registerTool(
    "intel_get_domain_history",
    {
      description: "Retrieve paginated historical snapshots for a domain from the CrytoEdge Intelligence Ledger.",
      inputSchema: {
        domain: z.string().min(1).max(253).describe("Public hostname only, e.g. example.com"),
        limit: z.number().int().min(1).max(100).optional().describe("Page size (1-100, default 20)"),
        cursor: z.string().min(1).optional().describe("Opaque pagination cursor from a previous response")
      },
      outputSchema: z.object({}).passthrough().describe('Paginated historical domain snapshots, including snapshot identifiers, timestamps, evidence references and pagination cursor.'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    handlers.intel_get_domain_history
  );

  server.registerTool(
    "intel_get_domain_changes",
    {
      description: "Retrieve paginated facet change events for a domain since a snapshot_id or ISO 8601 UTC timestamp.",
      inputSchema: {
        domain: z.string().min(1).max(253).describe("Public hostname only, e.g. example.com"),
        since: z.string().min(1).describe("snapshot_id (snap_...) or ISO 8601 UTC timestamp"),
        limit: z.number().int().min(1).max(100).optional().describe("Page size (1-100, default 20)"),
        cursor: z.string().min(1).optional().describe("Opaque pagination cursor from a previous response")
      },
      outputSchema: z.object({}).passthrough().describe('Paginated domain facet-change events since the requested snapshot or timestamp, including previous/current values and pagination cursor.'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    handlers.intel_get_domain_changes
  );

  server.registerTool(
    "intel_verify_domain",
    {
      description: "Cross-check normalized DNS, RDAP and DNSSEC observations with explicit classifications (match, mismatch, partial_match, insufficient_data, unavailable, incomplete) and provenance caveats.",
      inputSchema: {
        domain: z.string().min(1).max(253).describe("Public hostname only, e.g. example.com"),
        max_skew_seconds: z.number().int().min(60).max(604800).optional().describe("Maximum allowed timestamp skew in seconds (default 86400)")
      },
      outputSchema: z.object({}).passthrough().describe('Cross-source DNS, RDAP and DNSSEC comparison with explicit classification, evidence, timestamps, provenance and limitations.'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    handlers.intel_verify_domain
  );

  server.registerTool(
    "intel_get_evidence",
    {
      description: "Retrieve an immutable observation receipt from the Intelligence Ledger by Evidence ID (obs_<40 hex>).",
      inputSchema: {
        id: z.string().regex(/^obs_[a-f0-9]{40}$/).describe("CrytoEdge Evidence ID (obs_ followed by 40 lowercase hex characters)")
      },
      outputSchema: z.object({}).passthrough().describe('Immutable evidence receipt identified by the requested Evidence ID, including observation details, source metadata and found/not-found status.'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    handlers.intel_get_evidence
  );

  server.registerTool(
    "intel_research_domain",
    {
      description: "Run a read-only (default) public domain research query. Set store:true only to persist the snapshot in the shared public ledger.",
      inputSchema: {
        domain: z.string().min(1).max(253).describe("Public hostname only, e.g. example.com"),
        store: z.boolean().optional().describe("Whether to store the observation in the shared public ledger (default false)")
      },
      outputSchema: z.object({}).passthrough().describe('Read-only domain research result with current DNS/RDAP/security observations; when store=true, includes ledger persistence status and snapshot/evidence identifiers.'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    handlers.intel_research_domain
  );

  server.registerTool(
    "intel_get_market_current",
    {
      description: "Retrieve latest persisted Doma aggregate market metrics for mainnet or testnet from the Intelligence Ledger.",
      inputSchema: {
        network: z.enum(["mainnet", "testnet"]).describe("Doma network: mainnet or testnet")
      },
      outputSchema: z.object({}).passthrough().describe('Latest persisted Doma aggregate market metrics for the selected network, including observation timestamp and data availability.'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    handlers.intel_get_market_current
  );

  server.registerTool(
    "intel_get_market_history",
    {
      description: "Retrieve paginated historical Doma aggregate market observations for mainnet or testnet.",
      inputSchema: {
        network: z.enum(["mainnet", "testnet"]).describe("Doma network: mainnet or testnet"),
        limit: z.number().int().min(1).max(100).optional().describe("Page size (1-100, default 20)"),
        cursor: z.string().min(1).optional().describe("Opaque pagination cursor from a previous response")
      },
      outputSchema: z.object({}).passthrough().describe('Paginated historical Doma aggregate market observations for the selected network, including timestamps and pagination cursor.'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    handlers.intel_get_market_history
  );

  server.registerTool(
    "intel_get_market_changes",
    {
      description: "Retrieve paginated Doma aggregate market change events for mainnet or testnet.",
      inputSchema: {
        network: z.enum(["mainnet", "testnet"]).describe("Doma network: mainnet or testnet"),
        limit: z.number().int().min(1).max(100).optional().describe("Page size (1-100, default 20)"),
        cursor: z.string().min(1).optional().describe("Opaque pagination cursor from a previous response")
      },
      outputSchema: z.object({}).passthrough().describe('Paginated Doma aggregate market change events for the selected network, including changed facets, values, timestamps and pagination cursor.'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
    },
    handlers.intel_get_market_changes
  );

  return server;
}
