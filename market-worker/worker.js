const LEGACY_WORKER = "https://domacatcher-preview.aleksandrovich-nft.workers.dev";
const DOMA_MCP = "https://mcp.doma.xyz/mcp";
const PROTOCOL_VERSION = "2025-03-26";
const NETWORK_ID = "eip155:97477";
const DEFAULT_TAKE = 50;
const MAX_TAKE = 100;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID",
  "Access-Control-Expose-Headers": "MCP-Protocol-Version, MCP-Session-Id",
  "Vary": "Origin"
};

const TOOLS = [
  {
    name: "search_doma_domains",
    description: "Read-only search of Doma's tokenized-domain registry. Supports partial name and TLD filters with pagination.",
    inputSchema: { type: "object", properties: {
      name: { type: "string", description: "Case-insensitive partial domain-name filter." },
      tlds: { type: "array", items: { type: "string" }, description: "TLD filters such as com, ai or xyz." },
      skip: { type: "integer", minimum: 0 }, take: { type: "integer", minimum: 1, maximum: 100 }
    }, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true }
  },
  {
    name: "lookup_doma_domain",
    description: "Read-only lookup of one tokenized Doma domain, including expiry, registrar, nameservers, ownership token, fractionalization state and active offer count.",
    inputSchema: { type: "object", properties: {
      name: { type: "string", description: "Full domain name, for example example.com." },
      includeDetokenized: { type: "boolean", default: false }
    }, required: ["name"], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true }
  },
  {
    name: "list_doma_fractional_tokens",
    description: "Read-only discovery of Doma fractional domain tokens with live USD price, volume, TVL, FDV, holders, launch state and pagination.",
    inputSchema: { type: "object", properties: {
      name: { type: "string" },
      tlds: { type: "array", items: { type: "string" } },
      networkIds: { type: "array", items: { type: "string" } },
      statuses: { type: "array", items: { type: "string", enum: ["FRACTIONALIZED", "GRADUATION_SUCCESSFUL", "GRADUATION_FAILED", "BOUGHT_OUT"] } },
      launchStatus: { type: "string", enum: ["BONDING", "UPCOMING"] },
      collections: { type: "array", items: { type: "string", enum: ["AI", "BRANDABLES", "COMMERCE", "CRYPTO", "DEFI", "GAMING", "GEO", "MEMES", "NUMERICS", "ONE_WORD", "PREMIUM"] }, minItems: 1, maxItems: 11 },
      fdvMinUsd: { type: "number", minimum: 0 }, fdvMaxUsd: { type: "number", minimum: 0 },
      potentialUpsideMin: { type: "number" }, potentialUpsideMax: { type: "number" },
      sortBy: { type: "string", enum: ["CREATED_AT", "PRICE", "PRICE_CHANGE_24H", "VOLUME_24H", "VOLUME", "FDV", "HOLDER_COUNT", "POTENTIAL_UPSIDE", "GRADUATED_AT"] },
      sortOrder: { type: "string", enum: ["ASC", "DESC"] },
      skip: { type: "integer", minimum: 0 }, take: { type: "integer", minimum: 1, maximum: 100 }
    }, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true }
  },
  {
    name: "list_doma_marketplace_listings",
    description: "Read-only list of active Doma marketplace listings, filterable by SLD, TLD and network, with pagination.",
    inputSchema: { type: "object", properties: {
      sld: { type: "string" }, tlds: { type: "array", items: { type: "string" } },
      networkIds: { type: "array", items: { type: "string" } },
      skip: { type: "integer", minimum: 0 }, take: { type: "integer", minimum: 1, maximum: 100 }
    }, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true }
  },
  {
    name: "list_doma_marketplace_offers",
    description: "Read-only list of active offers on a tokenized Doma domain.",
    inputSchema: { type: "object", properties: {
      tokenId: { type: "string", minLength: 1 }, offeredBy: { type: "array", items: { type: "string" } },
      skip: { type: "integer", minimum: 0 }, take: { type: "integer", minimum: 1, maximum: 100 }
    }, required: ["tokenId"], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true }
  },
  {
    name: "get_doma_market_context",
    description: "Read-only current market context for one fractional token: price, 24-hour change, TVL, FDV, lifecycle status and market metrics.",
    inputSchema: { type: "object", properties: {
      token: { type: "string", description: "Fractional token contract address, optionally CAIP-10 qualified." }
    }, required: ["token"], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true }
  },
  {
    name: "get_doma_market_overview",
    description: "Read-only live overview counts for tokenized domains, fractional tokens, active listings, upcoming launches, bonding tokens and graduated tokens.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true }
  }
];

const TOOL_MAP = {
  search_doma_domains: "domains.search.v1",
  lookup_doma_domain: "domains.lookup.v1",
  list_doma_fractional_tokens: "tokens.fractional.v1",
  list_doma_marketplace_listings: "marketplace.listings.v1",
  list_doma_marketplace_offers: "marketplace.offers.v1",
  get_doma_market_context: "market.context.v1"
};

function json(data, status, extraHeaders) {
  const headers = new Headers(CORS_HEADERS);
  headers.set("Content-Type", "application/json; charset=utf-8");
  if (extraHeaders) for (const [key, value] of Object.entries(extraHeaders)) headers.set(key, value);
  return new Response(JSON.stringify(data), { status: status || 200, headers });
}

function boundedInt(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function normalizeTlds(values) {
  return values.flatMap((value) => String(value || "").split(","))
    .map((value) => value.trim().replace(/^\./, "").toLowerCase())
    .filter((value) => /^[a-z0-9-]{1,63}$/.test(value)).slice(0, 20);
}

function pageArgs(url) {
  const page = boundedInt(url.searchParams.get("page"), 1, 1, 1000000);
  const take = boundedInt(url.searchParams.get("limit"), DEFAULT_TAKE, 1, MAX_TAKE);
  return { page, take, skip: (page - 1) * take };
}

async function callDomaTool(name, args) {
  const response = await fetch(DOMA_MCP, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json, text/event-stream", "MCP-Protocol-Version": PROTOCOL_VERSION },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args || {} } })
  });
  if (!response.ok) throw new Error("Doma MCP returned HTTP " + response.status);
  const payload = await response.json();
  if (payload.error) throw new Error(payload.error.message || "Doma MCP request failed");
  const result = payload.result || {};
  if (result.isError) {
    const message = (result.content || []).find((item) => item.type === "text")?.text;
    throw new Error(message || "Doma MCP tool returned an error");
  }
  if (result.structuredContent) return result.structuredContent;
  const textPart = (result.content || []).find((item) => item.type === "text")?.text;
  if (textPart) {
    try { return JSON.parse(textPart); } catch {}
  }
  throw new Error("Doma MCP returned no structured data");
}

async function buildOverview() {
  const requests = await Promise.allSettled([
    callDomaTool("domains.search.v1", { skip: 0, take: 1 }),
    callDomaTool("tokens.fractional.v1", { skip: 0, take: 1, networkIds: [NETWORK_ID] }),
    callDomaTool("marketplace.listings.v1", { skip: 0, take: 1, networkIds: [NETWORK_ID] }),
    callDomaTool("tokens.fractional.v1", { skip: 0, take: 1, networkIds: [NETWORK_ID], statuses: ["FRACTIONALIZED"], launchStatus: "UPCOMING" }),
    callDomaTool("tokens.fractional.v1", { skip: 0, take: 1, networkIds: [NETWORK_ID], statuses: ["FRACTIONALIZED"], launchStatus: "BONDING" }),
    callDomaTool("tokens.fractional.v1", { skip: 0, take: 1, networkIds: [NETWORK_ID], statuses: ["GRADUATION_SUCCESSFUL"] })
  ]);
  const value = (index) => requests[index].status === "fulfilled" ? requests[index].value : null;
  const count = (index) => {
    const data = value(index);
    return data && Number.isFinite(Number(data.totalCount)) ? Number(data.totalCount) : null;
  };
  return {
    ok: !!value(0) && !!value(1) && !!value(2),
    source: "Doma official MCP read-only tools",
    networkId: NETWORK_ID,
    updatedAt: new Date().toISOString(),
    counts: {
      tokenizedDomains: count(0), fractionalTokens: count(1), activeListings: count(2),
      upcomingLaunches: count(3), bondingTokens: count(4), graduatedTokens: count(5)
    },
    networkScopes: { domainRegistry: "all indexed networks", fractionalTokens: NETWORK_ID, activeListings: NETWORK_ID },
    catalogNote: "The Doma MCP tokenized-domain registry spans all indexed networks. Fractional-token and listing market data are filtered to Doma Mainnet. The registry and Doma Explore Domains interface are separate catalog views; their totals can differ."
  };
}

async function cachedOverview() {
  const key = new Request("https://market-cache.crytoedge.xyz/api/market/overview");
  try {
    const cached = await caches.default.match(key);
    if (cached) return await cached.json();
  } catch {}
  const data = await buildOverview();
  try {
    await caches.default.put(key, new Response(JSON.stringify(data), {
      headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=45" }
    }));
  } catch {}
  return data;
}

async function cachedJson(request, callback, ttl) {
  const url = new URL(request.url);
  const keyUrl = new URL(url.pathname + url.search, "https://market-cache.crytoedge.xyz");
  const key = new Request(keyUrl.toString());
  try {
    const cached = await caches.default.match(key);
    if (cached) return new Response(cached.body, { status: cached.status, headers: cached.headers });
  } catch {}
  const data = await callback();
  const response = json(data, 200, { "Cache-Control": "public, max-age=" + (ttl || 30) + ", stale-while-revalidate=120" });
  try { await caches.default.put(key, response.clone()); } catch {}
  return response;
}

async function handleApi(request) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (request.method !== "GET") return json({ ok: false, error: "Use GET for the read-only market API." }, 405, { Allow: "GET, OPTIONS" });
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/api/market/health") {
    return json({
      ok: true, service: "crytoedge-doma-market", source: "Doma official MCP",
      networkId: NETWORK_ID, readOnly: true, authenticationRequired: false, transactionsSupported: false
    }, 200, { "Cache-Control": "public, max-age=15" });
  }
  if (path === "/api/market/overview") return cachedJson(request, cachedOverview, 45);

  const page = pageArgs(url);
  const query = String(url.searchParams.get("q") || "").trim().slice(0, 100);
  const tlds = normalizeTlds(url.searchParams.getAll("tld"));

  if (path === "/api/market/domains") {
    return cachedJson(request, async () => {
      const args = { skip: page.skip, take: page.take };
      if (query) args.name = query;
      if (tlds.length) args.tlds = tlds;
      const data = await callDomaTool("domains.search.v1", args);
      return { ...data, source: "Doma official MCP", networkScope: "all indexed networks", pageSize: page.take };
    }, 30);
  }

  if (path === "/api/market/tokens") {
    return cachedJson(request, async () => {
      const view = String(url.searchParams.get("view") || "trending").toLowerCase();
      const allowedSorts = ["CREATED_AT", "PRICE", "PRICE_CHANGE_24H", "VOLUME_24H", "VOLUME", "FDV", "HOLDER_COUNT", "POTENTIAL_UPSIDE", "GRADUATED_AT"];
      const requestedSort = String(url.searchParams.get("sortBy") || "").toUpperCase();
      const args = {
        skip: page.skip, take: page.take, networkIds: [NETWORK_ID],
        sortBy: allowedSorts.includes(requestedSort) ? requestedSort : (view === "graduated" ? "GRADUATED_AT" : "VOLUME_24H"),
        sortOrder: String(url.searchParams.get("sortOrder") || "DESC").toUpperCase() === "ASC" ? "ASC" : "DESC"
      };
      if (query) args.name = query;
      if (tlds.length) args.tlds = tlds;
      if (view === "upcoming") {
        args.statuses = ["FRACTIONALIZED"]; args.launchStatus = "UPCOMING";
      } else if (view === "bonding") {
        args.statuses = ["FRACTIONALIZED"]; args.launchStatus = "BONDING";
      } else if (view === "graduated") {
        args.statuses = ["GRADUATION_SUCCESSFUL"];
      } else if (view === "failed") {
        args.statuses = ["GRADUATION_FAILED"];
      } else if (view === "bought-out") {
        args.statuses = ["BOUGHT_OUT"];
      }
      const data = await callDomaTool("tokens.fractional.v1", args);
      return { ...data, source: "Doma official MCP", networkId: NETWORK_ID, view, pageSize: page.take };
    }, 30);
  }

  if (path === "/api/market/listings") {
    return cachedJson(request, async () => {
      const args = { skip: page.skip, take: page.take, networkIds: [NETWORK_ID] };
      if (query) {
        const dot = query.indexOf(".");
        if (dot > 0) {
          args.sld = query.slice(0, dot);
          if (!tlds.length) args.tlds = [query.slice(dot + 1).toLowerCase()];
        } else args.sld = query;
      }
      if (tlds.length) args.tlds = tlds;
      const data = await callDomaTool("marketplace.listings.v1", args);
      return { ...data, source: "Doma official MCP", networkId: NETWORK_ID, pageSize: page.take };
    }, 30);
  }

  return json({ ok: false, error: "Unknown market API endpoint." }, 404);
}

async function handleMcp(request) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (request.method === "GET") {
    return json({
      ok: true, name: "crytoedge-doma-market", transport: "Streamable HTTP",
      protocolVersion: PROTOCOL_VERSION, readOnly: true, tools: TOOLS.map((tool) => tool.name)
    }, 200, { "Cache-Control": "no-store" });
  }
  if (request.method !== "POST") return json({ error: "MCP endpoint accepts POST requests." }, 405, { Allow: "GET, POST, OPTIONS" });

  let body;
  try { body = await request.json(); } catch { return json({ error: "Request body must be valid JSON-RPC." }, 400); }

  const handleMessage = async (message) => {
    if (!message || typeof message.method !== "string") {
      return { jsonrpc: "2.0", id: message?.id ?? null, error: { code: -32600, message: "Invalid JSON-RPC request." } };
    }
    if (message.method === "notifications/initialized" || message.method === "notifications/cancelled") return null;
    if (message.method === "initialize") {
      const requested = message.params?.protocolVersion;
      const supported = ["2025-03-26", "2025-06-18", "2025-11-25"];
      return {
        jsonrpc: "2.0", id: message.id,
        result: {
          protocolVersion: supported.includes(requested) ? requested : PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "crytoedge-doma-market", version: "1.0.0" },
          instructions: "Read-only Doma indexed domain registry and Doma mainnet fractional-token market data and active marketplace listings. No wallet, signing, payment, purchase, swap, bridge or transaction tools are exposed."
        }
      };
    }
    if (message.method === "ping") return { jsonrpc: "2.0", id: message.id, result: {} };
    if (message.method === "tools/list") return { jsonrpc: "2.0", id: message.id, result: { tools: TOOLS } };
    if (message.method === "tools/call") {
      const name = message.params?.name;
      const args = message.params?.arguments || {};
      try {
        let data;
        if (name === "get_doma_market_overview") data = await cachedOverview();
        else {
          const upstreamName = TOOL_MAP[name];
          if (!upstreamName) return { jsonrpc: "2.0", id: message.id, error: { code: -32602, message: "Unknown read-only market tool." } };
          data = await callDomaTool(upstreamName, args);
        }
        return {
          jsonrpc: "2.0", id: message.id,
          result: { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data, isError: false }
        };
      } catch (error) {
        return {
          jsonrpc: "2.0", id: message.id,
          result: { content: [{ type: "text", text: "Doma market data is temporarily unavailable: " + String(error?.message || error) }], isError: true }
        };
      }
    }
    return { jsonrpc: "2.0", id: message.id ?? null, error: { code: -32601, message: "Method not found." } };
  };

  try {
    const result = Array.isArray(body)
      ? (await Promise.all(body.map(handleMessage))).filter(Boolean)
      : await handleMessage(body);
    const headers = new Headers(CORS_HEADERS);
    headers.set("Content-Type", "application/json; charset=utf-8");
    headers.set("Cache-Control", "no-store");
    headers.set("MCP-Protocol-Version", PROTOCOL_VERSION);
    return new Response(JSON.stringify(result), { status: 200, headers });
  } catch (error) {
    return json({ error: "MCP request failed.", message: String(error?.message || error) }, 500, { "Cache-Control": "no-store" });
  }
}

function legacyUrl(request) {
  const incoming = new URL(request.url);
  return new URL(incoming.pathname + incoming.search, LEGACY_WORKER);
}

async function proxyLegacy(request) {
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("cookie");
  headers.delete("authorization");
  const init = { method: request.method, headers, redirect: "follow" };
  if (request.method !== "GET" && request.method !== "HEAD") init.body = request.body;
  return fetch(new Request(legacyUrl(request), init));
}

async function transformLegacy(request, transform) {
  const upstream = await proxyLegacy(request);
  const body = await upstream.text();
  const headers = new Headers(upstream.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.delete("etag");
  headers.delete("last-modified");
  headers.set("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
  headers.set("X-CrytoEdge-Market-Discovery", "active");
  return new Response(transform(body), { status: upstream.status, statusText: upstream.statusText, headers });
}

function addMarketToHomepage(html) {
  if (html.includes("ce-market-discovery-link")) return html;
  const marker = "AI AGENTS · EXPLORE MISSIONS";
  const index = html.indexOf(marker);
  if (index < 0) return html;
  const close = html.indexOf("</a>", index);
  if (close < 0) return html;
  const link = '\n<a class="agent-discovery-link ce-market-discovery-link" href="/market" aria-label="Open the Doma tokenized domain market">DOMA MARKET · LIVE CATALOG</a>\n';
  return html.slice(0, close + 4) + link + html.slice(close + 4);
}

function addMarketToSitemap(xml) {
  if (xml.includes("https://www.crytoedge.xyz/market")) return xml;
  const entry = '<url><loc>https://www.crytoedge.xyz/market</loc><priority>0.85</priority></url>';
  return xml.includes("</urlset>") ? xml.replace("</urlset>", entry + "</urlset>") : xml;
}

function addMarketToAgentSitemap(xml) {
  const urls = [
    "https://www.crytoedge.xyz/market",
    "https://www.crytoedge.xyz/market-agent.json",
    "https://www.crytoedge.xyz/market-server.json",
    "https://www.crytoedge.xyz/market-skill.md",
    "https://www.crytoedge.xyz/api/market-mcp"
  ];
  let output = xml;
  for (const url of urls) {
    if (!output.includes("<loc>" + url + "</loc>")) {
      const entry = "<url><loc>" + url + "</loc><priority>0.8</priority></url>";
      output = output.includes("</urlset>") ? output.replace("</urlset>", entry + "</urlset>") : output;
    }
  }
  return output;
}

function addMarketToLlms(text) {
  if (text.includes("## Doma Market")) return text;
  return text + "\n\n## Doma Market\n\nCrytoEdge exposes a separate, read-only Doma tokenized-domain marketplace at https://www.crytoedge.xyz/market.\n\n- Live tokenized-domain registry: https://www.crytoedge.xyz/api/market/domains\n- Fractional-token market data: https://www.crytoedge.xyz/api/market/tokens\n- Active marketplace listings: https://www.crytoedge.xyz/api/market/listings\n- Live market overview: https://www.crytoedge.xyz/api/market/overview\n- Streamable HTTP MCP: https://www.crytoedge.xyz/api/market-mcp\n- Machine-readable market agent: https://www.crytoedge.xyz/market-agent.json\n- MCP server manifest: https://www.crytoedge.xyz/market-server.json\n- Agent Skill: https://www.crytoedge.xyz/market-skill.md\n\nThe market uses Doma's official read-only MCP tools. It does not expose wallet, purchase, swap, bridge, signing or transaction actions. Domain registry totals and the Doma Explore Domains interface can differ because they are separate catalog views.\n";
}

async function fetchAsset(env, request, path) {
  if (!env.ASSETS) return json({ ok: false, error: "Market assets are not configured." }, 503);
  const target = new URL(path, "https://assets.local");
  const assetRequest = new Request(target.toString(), { method: "GET", headers: request.headers });
  const response = await env.ASSETS.fetch(assetRequest);
  const headers = new Headers(response.headers);
  headers.set("X-CrytoEdge-Market", "active");
  return new Response(response.body, { status: response.status, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });

    if (path === "/market" || path === "/market/") {
      if (path.endsWith("/")) return Response.redirect(new URL("/market", request.url), 308);
      return fetchAsset(env, request, "/market");
    }
    if (path === "/market.css" || path === "/market.js" ||
        path === "/market-agent.json" || path === "/market-server.json" ||
        path === "/market-skill.md") return fetchAsset(env, request, path);

    if (path === "/api/market-mcp") return handleMcp(request);
    if (path.startsWith("/api/market/")) return handleApi(request);

    if (path === "/") {
      if (request.method !== "GET") return proxyLegacy(request);
      return transformLegacy(request, addMarketToHomepage);
    }
    if (path === "/sitemap.xml") return transformLegacy(request, addMarketToSitemap);
    if (path === "/agent-sitemap.xml") return transformLegacy(request, addMarketToAgentSitemap);
    if (path === "/llms.txt") return transformLegacy(request, addMarketToLlms);

    if (path.startsWith("/market") || path.startsWith("/api/market")) return proxyLegacy(request);
    return new Response("Not found", { status: 404 });
  }
};