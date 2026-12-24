import { withD3Edge } from "@d3-inc/d3-dna-cloudflare-adapter";
import { DNS_RECORD_TYPES, DomainInputError, lookupDomainDns, lookupDomainRdap, getDomainSnapshot, auditDomainDnsSecurity } from "../domain-intelligence.js";
import {
  getPublicDomainCatalog,
  searchPublicDomainCatalog,
  getPublicDomainCatalogSummary
} from "../domain-catalog.js";
import {
  KNOWLEDGE_BASE,
  getKnowledgeArticle,
  getKnowledgeCategories,
  searchKnowledge
} from "../knowledge-base.js";

const SITE_NAME = "DOMA CATCHER";
const MCP_VERSION = "2025-11-25";
const SERVER_VERSION = "1.5.0";
const PRODUCTION_ORIGINS = new Set([
  "https://www.crytoedge.xyz",
  "https://crytoedge.xyz"
]);
const ALLOWED_EVENTS = new Set([
  "$pageview", "$pageleave", "agent_hub_viewed", "agent_mission_opened",
  "agent_quickstart_opened", "agent_mcp_console_used", "game_round_started",
  "game_round_completed", "game_menu_opened", "leaderboard_opened",
  "browser_api_used"
]);
const ALLOWED_BROWSER_METHODS = new Set([
  "getState", "getCapabilities", "setSpeed", "start", "restart",
  "pause", "resume", "move", "moveTo", "release"
]);

const TOOLS = [
  { name: "get_game_overview", title: "Get DOMA CATCHER overview", description: "Get factual information about DOMA CATCHER, a free Doma community browser arcade game.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "get_game_rules", title: "Get game rules and controls", description: "Get the objective, lives, speed settings, controls, scoring categories, and safety details.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "get_agent_playbook", title: "Get browser-agent playbook", description: "Get step-by-step instructions for discovering and trying the live DOMA CATCHER browser game.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "get_agent_resources", title: "Get DOMA CATCHER agent resources", description: "List the official machine-readable pages and live game URL for DOMA CATCHER.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "get_agent_challenge", title: "Get DOMA CATCHER browser challenge", description: "Get a structured, safe task for an AI browser agent to inspect and genuinely try DOMA CATCHER.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "get_agent_quickstart", title: "Get DOMA CATCHER agent quickstart", description: "Get the machine-oriented quickstart, connection details, browser state schema, controls and safety limits.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "get_domain_catalog", title: "Get the DOMA CATCHER domain catalog", description: "Return the exact shared domain catalog used by the game, including category, virtual point value and hazard flag.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "search_domain_catalog", title: "Search the DOMA CATCHER game domain catalog", description: "Search or filter the exact shared game catalog by domain-name substring and category (common, rare, legendary, danger). Sort by virtual game points or name. Results are game content, not real domain listings or market valuations.", inputSchema: { type: "object", properties: { query: { type: "string", maxLength: 80 }, category: { type: "string", enum: ["all", "common", "rare", "legendary", "danger"] }, sort: { type: "string", enum: ["points_desc", "points_asc", "name_asc"] }, limit: { type: "integer", minimum: 1, maximum: 30 } }, additionalProperties: false } },
  { name: "get_domain_catalog_stats", title: "Get DOMA CATCHER game catalog statistics", description: "Summarize the shared game catalog by category and list the highest virtual point rewards and hazards. These are game statistics, not real domain market data.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "get_agent_missions", title: "Get DOMA CATCHER agent missions", description: "Return safe, structured missions for agents to explore, analyze and genuinely try DOMA CATCHER.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "list_knowledge_categories", title: "List Agent Knowledge Vault topics", description: "List the knowledge library categories, article counts and descriptions. Topics cover AI agents, APIs, domains, Web3, security and cloud infrastructure.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "search_knowledge", title: "Search Agent Knowledge Vault", description: "Search source-linked educational articles by keyword and category. Returns article summaries and source links; use get_knowledge_article to retrieve the full article.", inputSchema: { type: "object", properties: { query: { type: "string", maxLength: 120 }, category: { type: "string", enum: ["all", "ai-agent-systems", "web-apis-data", "domains-and-infrastructure", "web3-fundamentals", "security-and-privacy", "cloud-and-devtools"] }, limit: { type: "integer", minimum: 1, maximum: 20 } }, additionalProperties: false } },
  { name: "get_knowledge_article", title: "Read an Agent Knowledge Vault article", description: "Retrieve a complete article by ID, including structured sections, safety or freshness notes and primary source URLs.", inputSchema: { type: "object", properties: { id: { type: "string", minLength: 1, maxLength: 80 } }, required: ["id"], additionalProperties: false } },
  { name: "lookup_domain_dns", title: "Look up public DNS records", description: "Query public DNS-over-HTTPS for a domain. Read-only and limited to five record types per call. This does not establish ownership or safety.", inputSchema: { type: "object", properties: { domain: { type: "string", minLength: 1, maxLength: 253 }, recordTypes: { type: "array", items: { type: "string", enum: DNS_RECORD_TYPES }, minItems: 1, maxItems: 5 } }, required: ["domain"], additionalProperties: false } },
  { name: "lookup_domain_rdap", title: "Look up domain RDAP registration data", description: "Use the IANA RDAP bootstrap to query the relevant registry for public registration metadata. Contact details are omitted; RDAP is not proof of legal ownership.", inputSchema: { type: "object", properties: { domain: { type: "string", minLength: 1, maxLength: 253 } }, required: ["domain"], additionalProperties: false } },
  { name: "get_domain_snapshot", title: "Get a domain DNS and RDAP snapshot", description: "Combine public DNS answers and IANA-bootstrapped RDAP registration metadata into one read-only domain research snapshot.", inputSchema: { type: "object", properties: { domain: { type: "string", minLength: 1, maxLength: 253 }, recordTypes: { type: "array", items: { type: "string", enum: DNS_RECORD_TYPES }, minItems: 1, maxItems: 5 } }, required: ["domain"], additionalProperties: false } },
  { name: "audit_domain_dns_security", title: "Audit public DNS security records", description: "Audit public DNS email and certificate controls for a domain. Returns structured findings with stable severity values (pass, warning, info, unknown), raw DNS evidence, resolver source, check time, limitations and recommended interpretation. Read-only; not a security guarantee.", inputSchema: { type: "object", properties: { domain: { type: "string", minLength: 1, maxLength: 253, description: "Hostname only, such as example.com; do not include a URL or path." } }, required: ["domain"], additionalProperties: false }, outputSchema: { type: "object", required: ["domain", "checkedAt", "resolver", "evidence", "findings", "summary", "limitations", "sources"], properties: { domain: { type: "string" }, checkedAt: { type: "string", format: "date-time" }, resolver: { type: "string", format: "uri" }, checks: { type: "array", items: { type: "string" } }, evidence: { type: "object", additionalProperties: { type: "object" } }, findings: { type: "array", items: { type: "object", required: ["id", "severity", "title", "detail", "evidence"], properties: { id: { type: "string" }, severity: { type: "string", enum: ["pass", "warning", "info", "unknown"] }, title: { type: "string" }, detail: { type: "string" }, evidence: { type: "array", items: { type: "string" } } }, additionalProperties: false } }, summary: { type: "object", required: ["pass", "warning", "info", "unknown"], properties: { pass: { type: "integer", minimum: 0 }, warning: { type: "integer", minimum: 0 }, info: { type: "integer", minimum: 0 }, unknown: { type: "integer", minimum: 0 } }, additionalProperties: false }, limitations: { type: "array", items: { type: "string" } }, sources: { type: "array", items: { type: "string", format: "uri" } } }, additionalProperties: false } }
];

const GAME_RULES = {
  objective: "Catch non-dangerous falling domains and avoid dangerous domains.",
  startingLives: 3,
  speedOptions: [1, 2, 3, 4, 5],
  controls: {
    keyboard: { left: ["ArrowLeft", "A"], right: ["ArrowRight", "D"] },
    pointer: "Move the mouse over the canvas while playing.",
    touch: "Touch and drag on the canvas."
  },
  scoring: {
    common: "Lower virtual point values.",
    rare: "Higher virtual point values.",
    legendary: "Highest virtual point values.",
    danger: "Avoid; contact costs one life."
  },
  penalties: [
    "Touching a dangerous domain costs one life.",
    "Missing a non-dangerous domain costs one life."
  ],
  important: "All domain names and portfolio values are game content. Playing does not buy, mint, transfer, or grant ownership of real domains."
};

function overview(origin) {
  return {
    name: SITE_NAME,
    website: origin,
    community: "Doma",
    category: "Free browser-based Web3 domain arcade game",
    description: "Catch falling domain names, avoid dangerous domains, and earn virtual game points.",
    access: { free: true, accountRequired: false, walletRequired: false, paymentRequired: false, downloadRequired: false },
    platforms: ["Desktop browser", "Mobile browser"],
    agentResources: {
      guide: origin + "/agents.html",
      manifest: origin + "/agent.json",
      llms: origin + "/llms.txt",
      liveGame: origin + "/",
      quickstart: origin + "/agent-quickstart.json",
      challenge: origin + "/agent-challenge.json",
      missions: origin + "/agent-missions.json",
      agentSkill: origin + "/skills/doma-catcher/SKILL.md",
      mcpRegistryManifest: origin + "/server.json",
      activity: origin + "/agents.html#activity",
      activityFeed: "https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev/activity",
      activityStats: "https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev/stats",
      mcpEndpoint: origin + "/api/mcp",
      domainExplorer: origin + "/domain-explorer.html",
      domainCatalogApi: origin + "/api/domain-catalog",
      knowledgeVault: origin + "/knowledge.html",
      knowledgeBaseApi: origin + "/api/knowledge-base",
      domainIntelligenceLab: origin + "/domain-intelligence.html",
      domainIntelligenceApi: origin + "/api/domain-intel",
      domainSecurityAudit: origin + "/domain-security.html",
      domainSecurityApi: origin + "/api/domain-security"
    }
  };
}

function playbook(origin) {
  return {
    liveGame: origin + "/",
    guide: origin + "/agents.html",
    recommendedFlow: [
      "Use get_domain_catalog_stats to understand the game catalog categories.",
      "Use search_domain_catalog to find entries by name or category; these are virtual game items, not real domain listings.",
      "Open the public domain explorer if a visual view is useful: " + origin + "/domain-explorer.html.",
      "Open the live game in a browser.",
      "Read window.DOMACatcherAgent.getState() after game.js loads.",
      "Read getCapabilities() to confirm the available controls.",
      "Optionally select speed x1 while the menu is visible.",
      "Start a round and subscribe to domacatcher:statechange for fresh observations.",
      "Inspect visibleItems, stable item IDs, horizontal distance and estimatedTimeToPlayerMs.",
      "Use move(\"left\"|\"right\", milliseconds) or moveTo(x, milliseconds) for normal movement.",
      "Pause or resume the round when needed, then inspect the updated state.",
      "Report only observed score, lives, events and actions."
    ],
    browserInterface: {
      global: "window.DOMACatcherAgent",
      methods: ["getState()", "getCapabilities()", "setSpeed(1..5)", "start()", "restart()", "pause()", "resume()", "move(direction, milliseconds)", "moveTo(x, milliseconds)", "release()"],
      stateEvent: "domacatcher:statechange",
      observationFrequencyHz: 10,
      stateSchemaVersion: 1,
      statusElement: "#agentGameStatus",
      moveDurationRangeMs: [50, 1200],
      safety: "Observations are read-only; controls only perform ordinary movement and game flow."
    },
    limitations: [
      "The browser interface is available only on the live game page after its script loads.",
      "MCP tools provide project facts and instructions; they do not remotely control a separate browser session.",
      "The interface cannot set score or lives.",
      "State observations are published about 10 times per second while a round is active.",
      "Each falling item has a stable ID for the current round and an estimated time-to-player when available.",
      "A tool call or page request is not proof of a verified Doma Scouts visit."
    ]
  };
}

function json(data, status, headers) {
  const h = new Headers(headers || {});
  if (!h.has("Content-Type")) h.set("Content-Type", "application/json; charset=utf-8");
  if (!h.has("Cache-Control")) h.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(data), { status: status || 200, headers: h });
}

function apiCors(request) {
  const origin = request.headers.get("Origin") || "";
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID",
    "Access-Control-Expose-Headers": "MCP-Protocol-Version, MCP-Session-Id",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff"
  };
  const requestOrigin = new URL(request.url).origin;
  if (origin === requestOrigin || PRODUCTION_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

async function readJsonAsset(env, origin, path) {
  const response = await env.ASSETS.fetch(new Request(new URL(path, origin)));
  if (!response.ok) throw new Error("Asset unavailable: " + path);
  return response.json();
}

async function sessionHash(env, request) {
  const sessionId = request.headers.get("MCP-Session-Id");
  if (!sessionId || sessionId.length > 256) return null;
  const bytes = new TextEncoder().encode(sessionId);
  if (env.MCP_SESSION_SALT) {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.MCP_SESSION_SALT), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const digest = await crypto.subtle.sign("HMAC", key, bytes);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  }
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

async function recordMcpCall(env, request, toolName) {
  if (!env.DB || request.headers.get("x-doma-test-client") === "1") return;
  try {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS agent_activity (id INTEGER PRIMARY KEY AUTOINCREMENT, event_name TEXT NOT NULL, source TEXT NOT NULL, tool_name TEXT, page TEXT, session_hash TEXT, user_agent TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    try { await env.DB.prepare("ALTER TABLE agent_activity ADD COLUMN user_agent TEXT").run(); } catch (_) {}
    const userAgent = (request.headers.get("User-Agent") || "").slice(0, 512) || null;
    await env.DB.prepare("INSERT INTO agent_activity(event_name, source, tool_name, page, user_agent) VALUES(?, ?, ?, ?, ?)").bind("mcp_tool_called", "mcp", toolName, "/api/mcp", userAgent).run();
  } catch (error) {
    console.error("MCP analytics write failed", String(error));
  }
}

async function recordWebEvent(env, body) {
  if (!env.DB || env.PREVIEW_MODE === "true") return false;
  const event = typeof body.event === "string" ? body.event : "";
  const source = typeof body.source === "string" ? body.source : "web";
  const props = body.properties && typeof body.properties === "object" ? body.properties : {};
  const browserMethod = typeof body.method === "string" ? body.method : (typeof props.method === "string" ? props.method : "");
  if (!ALLOWED_EVENTS.has(event) || !["web", "browser_api"].includes(source)) return false;
  if (source === "browser_api" && (event !== "browser_api_used" || !ALLOWED_BROWSER_METHODS.has(browserMethod))) return false;
  const page = typeof props.page === "string" ? props.page.slice(0, 120).replace(/[^a-zA-Z0-9/_-]/g, "") : "";
  if (source === "web") {
    const day = new Date().toISOString().slice(0, 10);
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS web_analytics_daily (day TEXT NOT NULL, event_name TEXT NOT NULL, page TEXT NOT NULL, event_count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(day, event_name, page))").run();
    await env.DB.prepare("INSERT INTO web_analytics_daily(day, event_name, page, event_count) VALUES(?, ?, ?, 1) ON CONFLICT(day, event_name, page) DO UPDATE SET event_count = event_count + 1").bind(day, event, page).run();
  } else {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS agent_activity (id INTEGER PRIMARY KEY AUTOINCREMENT, event_name TEXT NOT NULL, source TEXT NOT NULL, tool_name TEXT, page TEXT, session_hash TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    try { await env.DB.prepare("ALTER TABLE agent_activity ADD COLUMN session_hash TEXT").run(); } catch (_) {}
    await env.DB.prepare("INSERT INTO agent_activity(event_name, source, tool_name, page, session_hash) VALUES(?, ?, ?, ?, NULL)").bind(event, source, browserMethod, page).run();
  }
  return true;
}

async function callTool(name, args, env, origin, request, ctx) {
  switch (name) {
    case "get_game_overview": return overview(origin);
    case "get_game_rules": return GAME_RULES;
    case "get_agent_playbook": return playbook(origin);
    case "get_agent_resources": return overview(origin).agentResources;
    case "get_agent_challenge": return await readJsonAsset(env, origin, "/agent-challenge.json");
    case "get_agent_quickstart": return await readJsonAsset(env, origin, "/agent-quickstart.json");
    case "get_domain_catalog": return {
      scoreType: "virtual_game_points",
      priceDisclaimer: "These are game values, not real-world domain prices or valuations.",
      domains: getPublicDomainCatalog()
    };
    case "search_domain_catalog": return searchPublicDomainCatalog({
      query: typeof args.query === "string" ? args.query : "",
      category: args.category || "all",
      sort: args.sort || "points_desc",
      limit: Number.isInteger(args.limit) ? Math.min(30, Math.max(1, args.limit)) : 10
    });
    case "get_domain_catalog_stats": return getPublicDomainCatalogSummary();
    case "get_agent_missions": return await readJsonAsset(env, origin, "/agent-missions.json");
    case "list_knowledge_categories": return {
      title: KNOWLEDGE_BASE.title,
      updatedAt: KNOWLEDGE_BASE.updatedAt,
      totalArticles: KNOWLEDGE_BASE.articles.length,
      categories: getKnowledgeCategories(),
      api: origin + "/api/knowledge-base",
      guide: origin + "/knowledge.html"
    };
    case "search_knowledge": return searchKnowledge({
      query: typeof args.query === "string" ? args.query : "",
      category: args.category || "all",
      limit: Number.isInteger(args.limit) ? Math.min(20, Math.max(1, args.limit)) : 12
    });
    case "lookup_domain_dns": return await lookupDomainDns(args.domain, args.recordTypes);
    case "lookup_domain_rdap": return await lookupDomainRdap(args.domain);
    case "get_domain_snapshot": return await getDomainSnapshot(args.domain, args.recordTypes);
    case "audit_domain_dns_security": return await auditDomainDnsSecurity(args.domain);
    case "get_knowledge_article": {
      const article = getKnowledgeArticle(args.id);
      if (!article) return { _mcpIsError: true, error: "Article not found", id: args.id, hint: "Call search_knowledge or list_knowledge_categories to discover available articles." };
      return article;
    }
    default: return { _mcpIsError: true, error: "Unknown tool", tool: name };
  }
}

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id: id === undefined ? null : id, error: { code, message } };
}

async function handleRpc(message, env, origin, request, ctx) {
  if (!message || typeof message !== "object" || Array.isArray(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return rpcError(message && message.id, -32600, "Invalid JSON-RPC request");
  }
  const id = message.id;
  const params = message.params && typeof message.params === "object" ? message.params : {};
  if (message.method === "notifications/initialized" || message.method.startsWith("notifications/")) return null;
  if (message.method === "ping") return { jsonrpc: "2.0", id, result: {} };
  if (message.method === "initialize") {
    return {
      jsonrpc: "2.0", id,
      result: {
        protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : MCP_VERSION,
        capabilities: { tools: { listChanged: false }, resources: {}, prompts: {} },
        serverInfo: { name: "doma-catcher", version: SERVER_VERSION },
        instructions: "DOMA CATCHER is a Doma-community browser arcade game with a read-only MCP interface and source-linked Knowledge Vault. Game catalog point values are virtual. Report only actions actually observed; an MCP call does not prove a verified Doma Scouts visit."
      }
    };
  }
  if (message.method === "tools/list") return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
  if (message.method === "resources/list") return { jsonrpc: "2.0", id, result: { resources: [] } };
  if (message.method === "prompts/list") return { jsonrpc: "2.0", id, result: { prompts: [] } };
  if (message.method === "tools/call") {
    const toolName = typeof params.name === "string" ? params.name : "";
    const args = params.arguments && typeof params.arguments === "object" ? params.arguments : {};
    if (!TOOLS.some(tool => tool.name === toolName)) {
      return { jsonrpc: "2.0", id, result: { isError: true, content: [{ type: "text", text: JSON.stringify({ error: "Unknown tool", tool: toolName }) }] } };
    }
    try {
      const value = await callTool(toolName, args, env, origin, request, ctx);
      ctx.waitUntil(recordMcpCall(env, request, toolName));
      const isError = Boolean(value && value._mcpIsError);
      if (isError) delete value._mcpIsError;
      const result = { isError, content: [{ type: "text", text: JSON.stringify(value) }] };
      if (toolName === "audit_domain_dns_security" && !isError) result.structuredContent = value;
      return { jsonrpc: "2.0", id, result };
    } catch (error) {
      const auditError = toolName === "audit_domain_dns_security";
      const errorCode = error instanceof DomainInputError ? "DOMAIN_INPUT_INVALID" : "DOMAIN_LOOKUP_FAILED";
      const errorPayload = auditError
        ? { errorCode, message: error instanceof DomainInputError ? error.message : "DNS security audit failed. Retry later.", retryable: !(error instanceof DomainInputError) }
        : { error: "Tool failed", message: String(error).slice(0, 240) };
      const result = { isError: true, content: [{ type: "text", text: JSON.stringify(errorPayload) }] };
      if (auditError) result.structuredContent = errorPayload;
      return { jsonrpc: "2.0", id, result };
    }
  }
  if (id === undefined) return null;
  return rpcError(id, -32601, "Method not found: " + message.method);
}

async function handleMcp(request, env, ctx) {
  const headers = apiCors(request);
  headers["Cache-Control"] = "no-store";
  headers["MCP-Protocol-Version"] = MCP_VERSION;
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method === "GET") return json({ service: "doma-catcher", transport: "Streamable HTTP", endpoint: new URL(request.url).origin + "/api/mcp", version: SERVER_VERSION, tools: TOOLS.length, note: "Send JSON-RPC requests with POST." }, 200, headers);
  if (request.method !== "POST") return json({ error: "Method Not Allowed", allowed: ["GET", "POST", "OPTIONS"] }, 405, headers);
  let payload;
  try {
    const raw = await request.text();
    if (raw.length > 128 * 1024) return json({ error: "Payload too large" }, 413, headers);
    payload = JSON.parse(raw);
  } catch (_) {
    return json(rpcError(null, -32700, "Parse error"), 400, headers);
  }
  const origin = new URL(request.url).origin;
  if (Array.isArray(payload)) {
    if (payload.length > 20) return json({ error: "Batch too large", maxBatchSize: 20 }, 413, headers);
    const responses = [];
    for (const item of payload) {
      const response = await handleRpc(item, env, origin, request, ctx);
      if (response !== null) responses.push(response);
    }
    if (!responses.length) return new Response(null, { status: 202, headers });
    return json(responses, 200, headers);
  }
  const response = await handleRpc(payload, env, origin, request, ctx);
  if (response === null) return new Response(null, { status: 202, headers });
  return json(response, 200, headers);
}

async function handleDomainCatalog(request) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: apiCors(request) });
  if (request.method !== "GET") return json({ error: "Method Not Allowed" }, 405, apiCors(request));
  const query = String(url.searchParams.get("q") || url.searchParams.get("query") || "").trim().slice(0, 80);
  const categories = new Set(["all", "common", "rare", "legendary", "danger"]);
  const sorts = new Set(["points_desc", "points_asc", "name_asc"]);
  const category = String(url.searchParams.get("category") || "all").toLowerCase();
  const sort = String(url.searchParams.get("sort") || "points_desc").toLowerCase();
  const limit = Number.parseInt(url.searchParams.get("limit") || "37", 10);
  const result = searchPublicDomainCatalog({
    query,
    category: categories.has(category) ? category : "all",
    sort: sorts.has(sort) ? sort : "points_desc",
    limit: Number.isFinite(limit) ? Math.max(1, Math.min(37, limit)) : 37
  });
  return json({ ...result, api: new URL("/api/domain-catalog", url.origin).href, documentation: new URL("/domain-explorer.html", url.origin).href }, 200, { ...apiCors(request), "Cache-Control": "public, max-age=60, stale-while-revalidate=120" });
}

async function handleKnowledgeBase(request) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: apiCors(request) });
  if (request.method !== "GET") return json({ ok: false, error: "Method Not Allowed", allowed: ["GET", "OPTIONS"] }, 405, apiCors(request));
  const id = url.searchParams.get("id");
  if (id) {
    const article = getKnowledgeArticle(id);
    if (!article) return json({ ok: false, error: "Article not found", id }, 404, apiCors(request));
    return json({ ok: true, version: KNOWLEDGE_BASE.version, updatedAt: KNOWLEDGE_BASE.updatedAt, article }, 200, { ...apiCors(request), "Cache-Control": "public, max-age=60, stale-while-revalidate=300" });
  }
  const result = searchKnowledge({
    query: url.searchParams.get("q") || "",
    category: url.searchParams.get("category") || "all",
    limit: Math.max(1, Math.min(20, Number.parseInt(url.searchParams.get("limit") || "12", 10) || 12))
  });
  return json({
    ok: true,
    title: KNOWLEDGE_BASE.title,
    description: KNOWLEDGE_BASE.description,
    version: KNOWLEDGE_BASE.version,
    updatedAt: KNOWLEDGE_BASE.updatedAt,
    totalArticles: KNOWLEDGE_BASE.articles.length,
    categories: getKnowledgeCategories(),
    ...result
  }, 200, { ...apiCors(request), "Cache-Control": "public, max-age=60, stale-while-revalidate=300" });
}

async function handleDomainIntelligence(request) {
  const headers = { ...apiCors(request), "Cache-Control": "public, max-age=60, stale-while-revalidate=300" };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: apiCors(request) });
  if (request.method !== "GET") return json({ ok: false, error: "Method Not Allowed", allowed: ["GET", "OPTIONS"] }, 405, apiCors(request));
  const url = new URL(request.url);
  try {
    const domain = url.searchParams.get("domain") || "";
    const rawTypes = url.searchParams.getAll("type").flatMap(value => value.split(",")).filter(Boolean);
    if (rawTypes.length > 5) throw new DomainInputError("Choose no more than five DNS record types.");
    const types = rawTypes.map(value => value.toUpperCase());
    if (types.some(value => !DNS_RECORD_TYPES.includes(value))) throw new DomainInputError("Unsupported DNS record type. Supported: " + DNS_RECORD_TYPES.join(", "));
    const snapshot = await getDomainSnapshot(domain, types.length ? types : undefined);
    return json({ ok: true, ...snapshot }, 200, headers);
  } catch (error) {
    const badInput = error instanceof DomainInputError;
    return json({ ok: false, error: badInput ? error.message : "Domain intelligence lookup failed. Retry later." }, badInput ? 400 : 502, apiCors(request));
  }
}

async function handleDomainSecurityAudit(request) {
  const headers = { ...apiCors(request), "Cache-Control": "public, max-age=60, stale-while-revalidate=300" };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: apiCors(request) });
  if (request.method !== "GET") return json({ ok: false, error: "Method Not Allowed", allowed: ["GET", "OPTIONS"] }, 405, apiCors(request));
  const url = new URL(request.url);
  try {
    const domain = url.searchParams.get("domain") || "";
    const result = await auditDomainDnsSecurity(domain);
    return json({ ok: true, ...result }, 200, headers);
  } catch (error) {
    const badInput = error instanceof DomainInputError;
    return json({ ok: false, error: badInput ? error.message : "Domain security audit failed. Retry later." }, badInput ? 400 : 502, apiCors(request));
  }
}

async function handleAnalytics(request, env) {
  const headers = apiCors(request);
  const origin = request.headers.get("Origin") || "";
  const requestOrigin = new URL(request.url).origin;
  if (origin && origin !== requestOrigin && !PRODUCTION_ORIGINS.has(origin)) return json({ error: "Origin not allowed" }, 403, headers);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method === "GET") {
    const preview = env.PREVIEW_MODE === "true";
    return json({
      service: "domacatcher-analytics",
      ready: Boolean(env.DB) && !preview,
      preview,
      storage: preview ? "isolated preview D1" : "Cloudflare D1"
    }, 200, headers);
  }
  if (env.PREVIEW_MODE === "true") {
    return json({
      ok: true,
      stored: false,
      preview: true,
      note: "Analytics writes are disabled on preview."
    }, 202, headers);
  }
  if (request.method !== "POST") return json({ error: "Method Not Allowed" }, 405, headers);
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 4096) return json({ error: "Payload too large" }, 413, headers);
    body = JSON.parse(raw);
  } catch (_) { return json({ error: "Invalid payload" }, 400, headers); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid payload" }, 400, headers);
  try {
    const stored = await recordWebEvent(env, body);
    if (!stored) return json({ error: "Event or source not allowed" }, 400, headers);
    return json({ ok: true, stored: true }, 202, headers);
  } catch (error) {
    console.error("Analytics write failed", String(error));
    return json({ error: "Analytics temporarily unavailable" }, 503, headers);
  }
}

async function servePreviewAsset(request, env) {
  const response = await env.ASSETS.fetch(request);
  const headers = new Headers(response.headers);
  headers.set("X-Robots-Tag", "noindex, nofollow");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Content-Security-Policy", "frame-ancestors 'none'");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

async function handleLeaderboard(request, env) {
  if (env.PREVIEW_MODE === "true") {
    const cors = apiCors(request);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (!["GET", "HEAD"].includes(request.method)) {
      cors["Allow"] = "GET, HEAD, OPTIONS";
      return json({ error: "Leaderboard writes are disabled on this preview deployment.", preview: true }, 405, cors);
    }
  }
  const incoming = new URL(request.url);
  const target = new URL("https://domacatcher-leaderboard.aleksandrovich-nft.workers.dev/");
  target.search = incoming.search;
  const headers = new Headers(request.headers);
  headers.set("Origin", "https://www.crytoedge.xyz");
  headers.delete("Host");
  try {
    const upstream = await fetch(new Request(target, { method: request.method, headers, body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body, redirect: "manual" }));
    const responseHeaders = new Headers(upstream.headers);
    const cors = apiCors(request);
    for (const [key, value] of Object.entries(cors)) responseHeaders.set(key, value);
    responseHeaders.set("Cache-Control", "no-store");
    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: responseHeaders });
  } catch (_) {
    return json({ error: "Leaderboard service temporarily unavailable" }, 502, apiCors(request));
  }
}

const domacatcherHandler = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      const preview = env.PREVIEW_MODE === "true";
      return json({
        ok: true,
        service: "domacatcher-preview",
        version: SERVER_VERSION,
        assets: Boolean(env.ASSETS),
        database: Boolean(env.DB),
        productionDatabase: !preview && Boolean(env.DB),
        preview,
        storage: preview ? (env.DB ? "isolated preview D1" : "unbound on preview") : (env.DB ? "Cloudflare D1" : "unavailable")
      }, 200, apiCors(request));
    }
    if (url.pathname === "/api/mcp") return handleMcp(request, env, ctx);
    if (url.pathname === "/api/domain-catalog") return handleDomainCatalog(request);
    if (url.pathname === "/api/knowledge-base") return handleKnowledgeBase(request);
    if (url.pathname === "/api/domain-intel") return handleDomainIntelligence(request);
    if (url.pathname === "/api/domain-security") return handleDomainSecurityAudit(request);
    if (url.pathname === "/api/analytics") return handleAnalytics(request, env);
    if (url.pathname === "/api/leaderboard") return handleLeaderboard(request, env);
    if (url.pathname.startsWith("/api/")) return json({ error: "Not Found" }, 404, apiCors(request));
    return servePreviewAsset(request, env);
  }
};

// DNA policy enforcement stays in observe/pass-through mode until POLICY_WORKER_URL
// and the POLICY_ADAPTER_KEY secret are configured in Cloudflare.
const domaD3Worker = withD3Edge(domacatcherHandler);

export default {
  async fetch(request, env, ctx) {
    const response = await domaD3Worker.fetch(request, env, ctx);
    const pathname = new URL(request.url).pathname;
    if (request.method !== "GET" || (pathname !== "/" && pathname !== "/index.html") || !response.ok) return response;
    const contentType = response.headers.get("content-type") || "";
    if (contentType && !contentType.toLowerCase().includes("text/html")) return response;

    let html = await response.text();
    if (!html.includes('id="quickLeaderboardBtn"')) {
      const menuButtonPattern = /(<button\b(?=[^>]*\bid=["']ingameMenuBtn["'])[^>]*>[\s\S]*?<\/button>)/i;
      if (!menuButtonPattern.test(html)) return new Response(html, { status: response.status, statusText: response.statusText, headers: response.headers });

      const quickButton = '<button id="quickLeaderboardBtn" class="mini-cyber-btn quick-leaderboard-btn" type="button" aria-label="Open leaderboard" aria-controls="leaderboardScreen" title="Open leaderboard"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 21h8m-4-4v4M7 4h10v4a5 5 0 0 1-10 0z"></path><path d="M7 6H4v2a4 4 0 0 0 4 4m9-6h3v2a4 4 0 0 1-4 4"></path></svg><span class="quick-leaderboard-full">LEADERBOARD</span><span class="quick-leaderboard-short" aria-hidden="true">RANK</span></button>';
      html = html.replace(menuButtonPattern, quickButton + "$1");
    }

    if (!html.includes("doma-quick-leaderboard-style")) {
      const style = '<style id="doma-quick-leaderboard-style">.quick-leaderboard-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-width:112px;padding:8px 11px!important;border:1px solid rgba(165,139,255,.58)!important;border-radius:10px!important;background:linear-gradient(145deg,rgba(49,37,96,.86),rgba(11,17,35,.96))!important;color:#d9ceff!important;font-family:inherit;font-size:9px!important;font-weight:850;letter-spacing:.1em;white-space:nowrap;box-shadow:inset 0 1px 0 rgba(255,255,255,.07),0 0 18px rgba(145,115,255,.08);transition:all .2s}.quick-leaderboard-btn:hover{border-color:rgba(193,177,255,.92)!important;background:linear-gradient(145deg,rgba(83,63,148,.94),rgba(18,24,48,.99))!important;color:#fff!important;box-shadow:0 0 22px rgba(145,115,255,.2)}.quick-leaderboard-btn svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}.quick-leaderboard-short{display:none}@media(max-width:600px){.quick-leaderboard-btn{min-width:48px;padding:8px 8px!important;font-size:9px!important;letter-spacing:.06em}.quick-leaderboard-full{display:none}.quick-leaderboard-short{display:inline}}</style>';
      html = html.includes("</head>") ? html.replace("</head>", style + "</head>") : style + html;
    }

    if (!html.includes("doma-quick-leaderboard-handler")) {
      const script = '<script id="doma-quick-leaderboard-handler">window.addEventListener("DOMContentLoaded", function () { var quickButton = document.getElementById("quickLeaderboardBtn"); var menuLeaderboardButton = document.getElementById("openLeaderboardBtn"); if (quickButton && menuLeaderboardButton && quickButton.dataset.bound !== "true") { quickButton.dataset.bound = "true"; quickButton.addEventListener("click", function () { menuLeaderboardButton.click(); }); } });</script>';
      html = html.includes("</body>") ? html.replace("</body>", script + "</body>") : html + script;
    }

    const headers = new Headers(response.headers);
    headers.delete("Content-Length");
    headers.delete("Content-Encoding");
    headers.delete("ETag");
    headers.delete("Last-Modified");
    headers.set("Content-Type", "text/html; charset=utf-8");
    headers.set("Cache-Control", "no-store, max-age=0");
    headers.set("X-DOMA-UI-Version", "quick-leaderboard-2026-12-22");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    headers.set("X-Frame-Options", "DENY");
    headers.set("Content-Security-Policy", "frame-ancestors 'none'");
    headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    return new Response(html, { status: response.status, statusText: response.statusText, headers });
  }
};
