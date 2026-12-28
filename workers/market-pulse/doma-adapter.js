import { validateIsoTimestamp } from "./ledger.js";

const VALID_NETWORKS = new Set(["mainnet", "testnet"]);

export function normalizeDomaNetwork(network) {
  const value = String(network ?? "").trim().toLowerCase();
  return VALID_NETWORKS.has(value) ? value : "unknown";
}

function parseValidMetric(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return value;
}

export function normalizeDomaMarketSummary(raw, options = {}) {
  const network = normalizeDomaNetwork(options.network || raw?.network);
  const observedAt = validateIsoTimestamp(options.observedAt)
    || validateIsoTimestamp(raw?.capturedAt)
    || new Date().toISOString();
  const sourceUpdatedAt = validateIsoTimestamp(raw?.sourceUpdatedAt);

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      source: "doma_market",
      status: "unavailable",
      network,
      observed_at: observedAt,
      source_updated_at: null,
      metrics: null,
      raw: raw ?? null,
      sources_independent: false,
      caveats: ["Doma market summary payload is missing or not an object."]
    };
  }

  const domainsTotal = parseValidMetric(raw?.domains?.totalCount);
  const tokensTotal = parseValidMetric(raw?.tokens?.totalCount);
  const listingsTotal = parseValidMetric(raw?.listings?.totalCount);

  const available = domainsTotal !== null && tokensTotal !== null && listingsTotal !== null;
  const partial = !available && (domainsTotal !== null || tokensTotal !== null || listingsTotal !== null);

  return {
    source: "doma_market",
    status: available ? "ok" : partial ? "partial" : "insufficient_data",
    network,
    observed_at: observedAt,
    source_updated_at: sourceUpdatedAt,
    metrics: {
      domains_total: domainsTotal,
      fractional_tokens_total: tokensTotal,
      active_listings_total: listingsTotal
    },
    raw,
    sources_independent: false,
    caveats: [
      "Doma aggregate counts are captured as market summaries, not per-domain listing or sales history.",
      "Doma and RDAP are not assumed to be independent sources."
    ]
  };
}

export function adaptDomaDomainObservation(raw, options = {}) {
  const network = normalizeDomaNetwork(options.network || raw?.network);
  return {
    source: "doma_domain",
    status: "unavailable",
    network,
    observed_at: validateIsoTimestamp(options.observedAt) || null,
    source_updated_at: null,
    normalized: null,
    raw: raw ?? null,
    sources_independent: false,
    reason: "unverified_doma_contract",
    caveats: [
      "Per-domain Doma MCP tool schemas and field names are not invented by CrytoEdge.",
      "Token holder changes are not proof of legal domain ownership transfer.",
      "Verifiable Doma MCP response fixtures are required to enable field-level normalization."
    ]
  };
}
