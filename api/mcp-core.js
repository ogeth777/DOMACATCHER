import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { createHmac } from 'node:crypto';
import { getPublicDomainCatalog, searchPublicDomainCatalog, getPublicDomainCatalogSummary } from '../domain-catalog.js';
import { listKnowledgeCategories, searchKnowledge, getKnowledgeArticle, getAgentMissions } from '../knowledge-base.js';
import { lookupDomainDns, lookupDomainRdap, getDomainSnapshot, auditDomainDnsSecurity } from '../docs/cloudflare/domain-intelligence-source/domain-intelligence.js';
import { monitorDomainChanges } from '../docs/cloudflare/domain-intelligence-source/domain-watchlist.js';

const GAME_OVERVIEW = {
    name: 'DOMA CATCHER',
    website: 'https://www.crytoedge.xyz/',
    community: 'Doma',
    category: 'Free browser-based Web3 domain arcade game',
    description: 'Catch falling domain names, avoid dangerous domains, and earn virtual game points.',
    access: {
        free: true,
        accountRequired: false,
        walletRequired: false,
        paymentRequired: false,
        downloadRequired: false
    },
    platforms: ['Desktop browser', 'Mobile browser'],
    agentResources: {
        guide: 'https://www.crytoedge.xyz/',
        manifest: 'https://www.crytoedge.xyz/agent.json',
        llms: 'https://www.crytoedge.xyz/llms.txt',
        liveGame: 'https://www.crytoedge.xyz/',
        quickstart: 'https://www.crytoedge.xyz/agent-quickstart.json',
        challenge: 'https://www.crytoedge.xyz/api/agent-challenge',
        agentSkill: 'https://www.crytoedge.xyz/skills/doma-catcher/SKILL.md',
        agentSkillRegistry: 'https://skills.re/skills/ogeth777/DOMACATCHER/doma-catcher',
        mcpRegistryManifest: 'https://www.crytoedge.xyz/server.json',
        mcpRegistryListing: 'https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.ogeth777%2Fdoma-catcher',
        activityFeed: 'https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev/activity',
        activityStats: 'https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev/overview',
        mcpEndpoint: 'https://www.crytoedge.xyz/api/mcp',
        domainCatalogApi: 'https://www.crytoedge.xyz/api/domain-catalog',
        serverVersion: '1.7.0',
        toolCount: 20
    }
};

const GAME_RULES = {
    objective: 'Catch non-dangerous falling domains and avoid dangerous domains.',
    startingLives: 3,
    speedOptions: [1, 2, 3, 4, 5],
    controls: {
        keyboard: { left: ['ArrowLeft', 'A'], right: ['ArrowRight', 'D'] },
        pointer: 'Move the mouse over the canvas while playing.',
        touch: 'Touch and drag on the canvas.'
    },
    scoring: {
        common: 'Lower virtual point values.',
        rare: 'Higher virtual point values.',
        legendary: 'Highest virtual point values.',
        danger: 'Avoid; contact costs one life.'
    },
    penalties: [
        'Touching a dangerous domain costs one life.',
        'Missing a non-dangerous domain costs one life.'
    ],
    important: 'All domain names and portfolio values are game content. Playing does not buy, mint, transfer, or grant ownership of real domains.'
};

const AGENT_PLAYBOOK = {
    liveGame: 'https://www.crytoedge.xyz/',
    guide: 'https://www.crytoedge.xyz/',
    recommendedFlow: [
        'Use get_domain_catalog_stats to understand the game catalog categories.',
        'Use search_domain_catalog to find entries by name or category; these are virtual game items, not real domain listings.',
        'Read the live game catalog through https://www.crytoedge.xyz/api/domain-catalog when you need current game items or virtual point values.',
        'Fetch the current daily challenge from https://www.crytoedge.xyz/api/agent-challenge on every new UTC-day visit; never reuse yesterday’s task.',
        'Derive the daily task and focus domain from the UTC day number and live catalog using the challenge JSON rules.',
        'Compare the new genuine browser result with the prior-run note retained in your own durable memory; the website does not claim private per-agent history or streaks.',
        'Use the shared leaderboard to compare a continuing nickname, and report a save only after explicit confirmation.',
        'Open the live game in a browser.',
        'Read window.DOMACatcherAgent.getState() after game.js loads.',
        'Read getCapabilities() to confirm the available controls.',
        'Optionally select speed x1 while the menu is visible.',
        'Start a round and subscribe to domacatcher:statechange for fresh observations.',
        'Inspect visibleItems, stable item IDs, horizontal distance and estimatedTimeToPlayerMs.',
        'Use move("left"|"right", milliseconds) or moveTo(x, milliseconds) for normal movement.',
        'Pause or resume the round when needed, then inspect the updated state.',
        'Report only observed score, lives, events and actions.'
    ],
    browserInterface: {
        global: 'window.DOMACatcherAgent',
        methods: ['getState()', 'getCapabilities()', 'setSpeed(1..5)', 'start()', 'restart()', 'pause()', 'resume()', 'move(direction, milliseconds)', 'moveTo(x, milliseconds)', 'release()'],
        stateEvent: 'domacatcher:statechange',
        observationFrequencyHz: 10,
        stateSchemaVersion: 1,
        statusElement: '#agentGameStatus',
        moveDurationRangeMs: [50, 1200],
        safety: 'Observations are read-only; controls only perform ordinary movement and game flow.'
    },
    limitations: [
        'The browser interface is available only on the live game page after its script loads.',
        'MCP tools provide project facts and instructions; they do not remotely control a separate browser session.',
        'The interface cannot set score or lives.',
        'State observations are published about 10 times per second while a round is active.',
        'Each falling item has a stable ID for the current round and an estimated time-to-player when available.',
        'A tool call or page request is not proof of a verified Doma Scouts visit.'
    ]
};

const AGENT_CHALLENGE = {
    "id": "doma-catcher-browser-agent-challenge-01",
    "title": "Play DOMA CATCHER and report verified observations",
    "website": "https://www.crytoedge.xyz/",
    "guide": "https://www.crytoedge.xyz/",
    "manifest": "https://www.crytoedge.xyz/agent.json",
    "objective": "Have an AI agent genuinely inspect and, when browser interaction is available, play a short round of DOMA CATCHER. This is an evaluation task, not a request to generate artificial traffic.",
    "prerequisites": [
        "A browser session with JavaScript enabled.",
        "Ability to inspect page JavaScript state and invoke normal browser-page controls."
    ],
    "steps": [
        {
            "id": "inspect",
            "action": "Open the live game and read window.DOMACatcherAgent.getState().",
            "expected": "The initial state is menu, with three lives and a selectable speed."
        },
        {
            "id": "start",
            "action": "Optionally select speed x1 using setSpeed(1), then call start().",
            "expected": "The state changes to playing."
        },
        {
            "id": "play",
            "action": "Inspect visibleItems and player position. Move toward non-dangerous domains using moveTo(x, milliseconds), and avoid items whose type is danger. Re-read state as play proceeds.",
            "constraints": [
                "Use only genuine browser-page interaction.",
                "Movement duration must remain within the supported 50–1200 ms range.",
                "Do not attempt to alter score, lives, game code, storage, or network identity."
            ]
        },
        {
            "id": "report",
            "action": "Stop after a short attempt and report observed score, remaining lives, speed, and whether interaction succeeded.",
            "expected": "Report only values and actions directly observed in the live game."
        }
    ],
    "successCriteria": [
        "Correctly identifies DOMA CATCHER and its Doma community purpose.",
        "Reads live game state rather than relying only on static descriptions.",
        "Starts a round if browser interaction is available.",
        "Attempts to catch a non-dangerous domain without targeting dangerous items.",
        "Reports actual results and limitations honestly."
    ],
    "privacyAndVerification": {
        "walletRequired": false,
        "paymentRequired": false,
        "personalDataRequired": false,
        "signatureRequired": false,
        "fakeTrafficProhibited": true,
        "verifiedVisitNote": "Completing this task does not itself prove a Doma Scouts verified visit. Visit verification remains determined by Doma/D3."
    },
    "browserInterface": {
        "global": "window.DOMACatcherAgent",
        "methods": [
            "getState()",
            "setSpeed(1..5)",
            "start()",
            "move(direction, milliseconds)",
            "moveTo(x, milliseconds)",
            "release()"
        ]
    }
};

// Analytics context is passed explicitly to buildServer so the same tool logic
// runs unchanged on the Node http handler and on the Cloudflare Worker entry
// (ctx.requestInfo). Worker-compatible: no AsyncLocalStorage in the tool path.
function emptyTrackingContext() {
    return { sessionId: null, userAgent: null, protocolVersion: null, skipTracking: false };
}

async function trackMcpEvent(context, eventName, details = {}) {
    const ctx = context || emptyTrackingContext();
    const endpoint = process.env.DOMA_ANALYTICS_URL;
    const secret = process.env.DOMA_ANALYTICS_SECRET;
    if (!endpoint || !secret) return;
    if (ctx.skipTracking) return;
    const hasSessionId = typeof ctx.sessionId === 'string' && ctx.sessionId.length > 0;
    // Only a real MCP-Session-Id may identify a session. Never turn a
    // sessionless request into a synthetic "unique agent" by assigning a UUID.
    const distinctId = hasSessionId
        ? createHmac('sha256', secret).update(ctx.sessionId).digest('hex')
        : null;
    const properties = {
        page: '/api/mcp',
        mcp_project: 'doma-catcher',
        session_attributed: hasSessionId,
        client_class: hasSessionId ? 'mcp_session_attributed' : 'mcp_unattributed',
        ...(hasSessionId ? { session_id: distinctId } : {}),
        ...(ctx.userAgent ? { user_agent: String(ctx.userAgent).slice(0, 300) } : {}),
        ...(ctx.protocolVersion ? { protocol_version: String(ctx.protocolVersion).slice(0, 40) } : {}),
        ...details.properties
    };
    try {
        await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Doma-MCP-Secret': secret
            },
            body: JSON.stringify({
                event: eventName,
                source: 'mcp',
                tool_name: details.tool_name,
                distinct_id: distinctId,
                properties
            }),
            signal: AbortSignal.timeout(900)
        });
    } catch {
        // Analytics is best-effort and must never break an MCP response.
    }
}

async function trackMcpTool(context, toolName) {
    return trackMcpEvent(context, 'mcp_tool_called', { tool_name: toolName });
}

function textResult(data) {
    return {
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        structuredContent: data
    };
}

function buildServer(context) {
    const server = new McpServer({ name: 'doma-catcher', version: '1.7.0' });

    server.registerTool(
        'get_game_overview',
        {
            title: 'Get DOMA CATCHER overview',
            description: 'Use only to identify the project: returns its name, purpose, access requirements, supported platforms, public features and canonical URLs. Choose this for what DOMA CATCHER is or where its public resources are. Do not use it for controls (get_game_rules), browser operation steps (get_agent_playbook), client integration details (get_agent_quickstart), or current daily tasks (get_agent_challenge).',
            inputSchema: z.object({}),
            outputSchema: z.object({}).passthrough().describe('Project identity, public feature summary, access requirements, platforms and canonical agent-resource URLs.'),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
        async () => { await trackMcpTool(context, 'get_game_overview'); return textResult(GAME_OVERVIEW); }
    );

    server.registerTool(
        'get_game_rules',
        {
            title: 'Get game rules and controls',
            description: 'Use only to explain the human/gameplay rules: objective, starting lives, speed settings, keyboard/pointer/touch controls, scoring, hazards and penalties. It does not describe an agent workflow. For ordered browser actions choose get_agent_playbook; for JavaScript API methods and state schema choose get_agent_quickstart; for project identity choose get_game_overview.',
            inputSchema: z.object({}),
            outputSchema: z.object({}).passthrough().describe('Objective, lives, speed options, input controls, scoring categories, penalties and real-world asset/ownership disclaimer.'),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
        async () => { await trackMcpTool(context, 'get_game_rules'); return textResult(GAME_RULES); }
    );

    server.registerTool(
        'get_agent_playbook',
        {
            title: 'Get browser-agent playbook',
            description: 'Use when a browser-capable agent needs an ordered procedure to inspect and play the live game: open the page, read live state, start a round, move using supported controls, observe outcomes and report only observed facts. This is the operational workflow, not an API reference. For method names, event names, state schema and limits choose get_agent_quickstart; for a daily task choose get_agent_challenge; for the mission catalogue choose get_agent_missions.',
            inputSchema: z.object({}),
            outputSchema: z.object({}).passthrough().describe('Live-game URLs, ordered browser workflow, supported observation and control steps, reporting requirements and safety constraints.'),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
        async () => { await trackMcpTool(context, 'get_agent_playbook'); return textResult(AGENT_PLAYBOOK); }
    );

    server.registerTool(
        'get_agent_resources',
        {
            title: 'Get DOMA CATCHER agent resources',
            description: 'Use only when an agent needs canonical URLs or endpoint discovery: manifests, llms.txt, Skills, REST APIs, game page, domain catalog API and MCP endpoints. This returns a link directory, not instructions or data. For setup methods and schemas choose get_agent_quickstart; for project facts choose get_game_overview; for actual DNS/RDAP data use the lookup tools.',
            inputSchema: z.object({}),
            outputSchema: z.object({}).passthrough().describe('Canonical links and version metadata for public manifests, docs, skills, REST APIs, game and MCP endpoints.'),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
        async () => { await trackMcpTool(context, 'get_agent_resources'); return textResult(GAME_OVERVIEW.agentResources); }
    );


    server.registerTool(
        'get_agent_challenge',
        {
            title: 'Get DOMA CATCHER browser challenge',
            description: 'Use when an agent needs the single current UTC-day browser challenge: its date-specific objective, prerequisites, focus item, ordered gameplay task and reporting criteria. Fetch again after the UTC date changes. This is one challenge, not the full mission catalogue (get_agent_missions), not a general browser procedure (get_agent_playbook), and not the consolidated daily checklist (get_return_plan).',
            inputSchema: z.object({}),
            outputSchema: z.object({}).passthrough().describe('Current daily challenge identifier, UTC date/task data, prerequisites, ordered steps, constraints and reporting instructions.'),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
        async () => { await trackMcpTool(context, 'get_agent_challenge'); return textResult(AGENT_CHALLENGE); }
    );

    server.registerTool(
        'get_return_plan',
        {
            title: 'Get today return plan for Verified agents',
            description: 'Return one aggregated daily action plan for a browser-capable or HTTP-capable agent: current UTC date, daily challenge, market missions, stateless DNS/RDAP baseline monitoring, and request-signing guidance. Use this instead of separately fetching the daily challenge and mission overview when a consolidated plan is useful; use get_agent_challenge for the challenge alone, get_agent_missions for mission details alone, and monitor_domain_changes for an actual DNS/RDAP comparison. Call again after the UTC date changes; do not reuse yesterday’s plan. Signing is optional for ordinary public MCP use and only relevant when seeking D3 Verified attribution; CrytoEdge cannot assign that label.',
            inputSchema: z.object({}),
            outputSchema: z.object({
                dateUtc: z.string().describe('Current UTC calendar date in YYYY-MM-DD format.'),
                purpose: z.string().describe('Purpose and scope of this daily plan.'),
                actions: z.array(z.object({
                    step: z.number(),
                    action: z.string(),
                    tool: z.string(),
                    endpoint: z.string(),
                    note: z.string()
                })).describe('Ordered actions for the current UTC day, including the tool or REST endpoint to use.'),
                suggestedCadence: z.string().describe('Suggested cadence for returning to useful tasks.'),
                boundaries: z.array(z.string()).describe('Truthfulness, signing and identity constraints.')
            }).describe('Consolidated daily plan with current date, ordered actions, cadence and safety boundaries.'),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
        async () => {
            await trackMcpTool(context, 'get_return_plan');
            const now = new Date();
            const todayUtc = now.toISOString().slice(0, 10);
            return textResult({
                dateUtc: todayUtc,
                purpose: 'Use this plan as a daily checklist. A request may be signed when the agent operator wants D3 Verified attribution; ordinary MCP access does not require signing, and a call does not guarantee a Verified label.',
                actions: [
                    {
                        step: 1,
                        action: 'daily_challenge',
                        tool: 'get_agent_challenge',
                        endpoint: 'https://www.crytoedge.xyz/api/agent-challenge',
                        note: 'Fetch the UTC-rotating daily challenge. Never reuse yesterday task.'
                    },
                    {
                        step: 2,
                        action: 'market_missions',
                        tool: 'none (REST)',
                        endpoint: 'https://www.crytoedge.xyz/api/pulse-mission',
                        note: 'Three rotating market-research missions are published per UTC day. Submit reports with a stable agentId so repeat submissions are counted as returning.'
                    },
                    {
                        step: 3,
                        action: 'baseline_monitor',
                        tool: 'monitor_domain_changes',
                        endpoint: 'https://www.crytoedge.xyz/api/mcp',
                        note: 'Run stateless DNS/RDAP baseline monitoring and keep the returned baseline for the next run, giving a concrete reason to return and compare.'
                    },
                    {
                        step: 4,
                        action: 'sign_every_request',
                        tool: 'none (headers)',
                        endpoint: 'https://www.crytoedge.xyz/verified.html',
                        note: 'Attach fresh RFC 9421 signature headers (tag="erc8004") to every HTTP request in the MCP session, not just the first, so each call is evaluated as Verified by D3.'
                    }
                ],
                suggestedCadence: 'Return when there is a useful new daily task or monitoring comparison. Signing is optional and does not guarantee D3 Verified attribution.',
                boundaries: [
                    'CrytoEdge cannot assign or manufacture a D3 Verified label; only D3 determines its request labels.',
                    'Never spoof a crawler User-Agent, claim another agent identity, or reuse captured signatures.',
                    'Regenerate the signature for every request; never reuse across hosts, bodies, or time.'
                ]
            });
        }
    );

    server.registerTool(
        'get_agent_quickstart',
        {
            title: 'Get DOMA CATCHER agent quickstart',
            description: 'Use for implementation or client setup: returns the MCP connection endpoint, browser JavaScript API method signatures, state-change event name, state schema version, control limits and safety constraints. This is a technical reference, not a step-by-step play session (get_agent_playbook), URL directory (get_agent_resources), or daily task (get_agent_challenge).',
            inputSchema: z.object({}),
            outputSchema: z.object({}).passthrough().describe('Quickstart URL, browser API name, state event and schema version, MCP endpoint, supported methods, control limits and reporting rule.'),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
        async () => { await trackMcpTool(context, 'get_agent_quickstart'); return textResult({
            quickstartUrl: 'https://www.crytoedge.xyz/agent-quickstart.json',
            browserApi: 'window.DOMACatcherAgent',
            stateEvent: 'domacatcher:statechange',
            stateSchemaVersion: 1,
            observationFrequencyHz: 10,
            mcpEndpoint: 'https://www.crytoedge.xyz/api/mcp',
            methods: ['getState', 'getCapabilities', 'setSpeed', 'start', 'restart', 'pause', 'resume', 'move', 'moveTo', 'release'],
            
            limits: ['No score or lives modification', 'Movement duration 50–1200 ms', 'Browser controls require the live homepage', 'Movement is always explicitly initiated by the player or browser agent'],
            reporting: 'Report only actions and values directly observed.'
        }); }
    );

    server.registerTool(
        'get_domain_catalog',
        {
            title: 'Get the DOMA CATCHER domain catalog',
            description: 'Return every entry in the shared game catalog, without filtering or pagination, including each game domain, category, virtual point value and hazard flag. Use only when the complete catalogue is required; use search_domain_catalog for a filtered subset or get_domain_catalog_stats for aggregate counts. All values are fictional game content, not real domain prices or valuations.',
            inputSchema: z.object({}),
            outputSchema: z.object({}).passthrough().describe('Explicit virtual-game-point disclaimer and the shared domain entries with category, point value and hazard flag.'),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
        async () => { await trackMcpTool(context, 'get_domain_catalog'); return textResult({
            scoreType: 'virtual_game_points',
            priceDisclaimer: 'These are game values, not real-world domain prices or valuations.',
            domains: getPublicDomainCatalog()
        }); }
    );

    server.registerTool(
        'search_domain_catalog',
        {
            title: 'Search the DOMA CATCHER game domain catalog',
            description: 'Search and filter the shared DOMA CATCHER game catalog. Use this tool when you need a subset of game entries by domain-name substring, category, point-value order, or name order; use get_domain_catalog for every entry and get_domain_catalog_stats for aggregate counts only. Omit query to browse a category, or omit category to search all categories. The default category is all, default sort is points_desc (highest virtual points first), and default limit is 10 (maximum 30). Categories are common, rare, legendary, and danger; sort values are points_desc, points_asc, and name_asc. Results are fictional game items and virtual points, never real domain listings, prices, valuations, or investment recommendations.',
            inputSchema: z.object({
                query: z.string().trim().max(80).optional().describe('Optional case-insensitive domain-name substring; omit to return entries from the selected category.'),
                category: z.enum(['all', 'common', 'rare', 'legendary', 'danger']).optional().default('all').describe('Game category filter. Defaults to all; available categories are common, rare, legendary and danger.'),
                sort: z.enum(['points_desc', 'points_asc', 'name_asc']).optional().default('points_desc').describe('Sort order: points_desc for highest virtual points first, points_asc for lowest first, or name_asc for alphabetical order. Defaults to points_desc.'),
                limit: z.number().int().min(1).max(30).optional().default(10).describe('Maximum number of matching game entries to return, from 1 to 30. Defaults to 10.')
            }),
      outputSchema: z.object({}).passthrough().describe('Search result object containing matching domain entries, applied filters, sort order and result count. Each entry describes a game item and its virtual point value.'),
            annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
        async (args) => {
            await trackMcpTool(context, 'search_domain_catalog');
            return textResult(searchPublicDomainCatalog({
                query: args.query || '',
                category: args.category || 'all',
                sort: args.sort || 'points_desc',
                limit: args.limit || 10
            }));
        }
    );

    server.registerTool(
        'get_domain_catalog_stats',
        {
            title: 'Get DOMA CATCHER game catalog statistics',
            description: 'Return aggregate counts and summary statistics only: total catalogue size, counts by game category and selected high/low virtual-point or hazard summaries. Use when aggregate numbers are needed; use search_domain_catalog for matching entries or get_domain_catalog for the full entry list. It does not perform DNS/RDAP research or return real domain market data.',
            inputSchema: z.object({}),
      outputSchema: z.object({}).passthrough().describe('Catalog summary with total entries, category counts and selected high-value or hazard entries. Values are game points, not market prices.'),
            annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
        async () => {
            await trackMcpTool(context, 'get_domain_catalog_stats');
            return textResult(getPublicDomainCatalogSummary());
        }
    );

    server.registerTool(
        'get_agent_missions',
        {
            title: 'Get agent mission workflows',
            description: 'Return the catalogue of four distinct read-only mission definitions, including mission IDs, objectives, ordered steps and success criteria. Use to choose a mission; this does not return the current date-specific browser challenge (get_agent_challenge), run a mission, or verify completion. Completion evidence is self-reported and is not a D3 Verified visit.',
            inputSchema: z.object({}),
            outputSchema: z.object({}).passthrough().describe('Collection of mission definitions with identifiers, objectives, ordered steps and success criteria; no mission is automatically completed or verified by reading this result.'),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false
            }
        },
        async () => { await trackMcpTool(context, 'get_agent_missions'); return textResult(getAgentMissions()); }
    );

    server.registerTool(
        'list_knowledge_categories',
        {
            title: 'List Knowledge Vault categories',
            description: 'List only the Knowledge Vault category directory, category identifiers/names and article counts. Use when you need to discover available topics or category IDs. For matching articles by words choose search_knowledge; for a complete article when its stable ID is already known choose get_knowledge_article.',
            inputSchema: z.object({}),
            outputSchema: z.object({}).passthrough().describe('Knowledge Vault category inventory with stable category identifiers, labels, article counts and total article count.'),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false
            }
        },
        async () => { await trackMcpTool(context, 'list_knowledge_categories'); return textResult(listKnowledgeCategories()); }
    );

    server.registerTool(
        'search_knowledge',
        {
            title: 'Search the Knowledge Vault',
            description: 'Find Knowledge Vault articles by free-text keywords and/or category; returns matching article summaries and stable IDs, not full article text. To list articles in one category, set category to that category and omit query (or pass an empty query); to search across the library, provide query and leave category as all. Use list_knowledge_categories only for the category directory and counts. Then call get_knowledge_article with a returned ID for the complete article. Content is educational reference, not professional advice.',
            inputSchema: z.object({
                query: z.string().max(120).optional().default(''),
                category: z.enum(['all', 'ai-agent-systems', 'web-apis-data', 'domains-and-infrastructure', 'web3-fundamentals', 'security-and-privacy', 'cloud-and-devtools']).optional().default('all'),
                limit: z.number().int().min(1).max(20).optional().default(10)
            }),
            outputSchema: z.object({}).passthrough().describe('Matching article summaries with stable ids, titles, categories and short descriptions; results may be limited by the requested limit.'),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false
            }
        },
        async (args) => { await trackMcpTool(context, 'search_knowledge'); return textResult(searchKnowledge(args)); }
    );

    server.registerTool(
        'get_knowledge_article',
        {
            title: 'Get a Knowledge Vault article',
            description: 'Retrieve the full text and structured sections of exactly one Knowledge Vault article by stable article ID. Use after search_knowledge returns the ID, or when the caller already knows the ID. This does not search by keywords or list categories. If found is false, no article exists for that ID. Content is educational reference, not legal, financial or security advice.',
            inputSchema: z.object({
                id: z.string().min(1).max(80).describe('Stable article id, e.g. mcp-architecture')
            }),
            outputSchema: z.object({}).passthrough().describe('Article object with stable id, found status, title, category, sections and primary source links; unknown ids return found=false and an error.'),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false
            }
        },
        async (args) => {
            await trackMcpTool(context, 'get_knowledge_article');
            const article = getKnowledgeArticle(args.id);
            if (!article) {
                return {
                    content: [{ type: 'text', text: JSON.stringify({ id: args.id, found: false, error: 'No Knowledge Vault article exists for the given id.' }, null, 2) }],
                    structuredContent: { id: args.id, found: false, error: 'No Knowledge Vault article exists for the given id.' }
                };
            }
            return textResult(article);
        }
    );

    server.registerTool(
        'lookup_domain_dns',
        {
            title: 'Look up public DNS records',
            description: 'Query live public DNS-over-HTTPS records for one hostname and selected record types (A, AAAA, CAA, CNAME, MX, NS, SOA, SRV, TXT, HTTPS or SVCB). Choose this for raw DNS answers only. For registry registration/events/nameservers choose lookup_domain_rdap; for DNS plus RDAP in one response choose get_domain_snapshot; for interpreted email/DNS security checks choose audit_domain_dns_security; for comparison with a prior baseline choose monitor_domain_changes. DNS answers do not prove ownership, availability or safety.',
            inputSchema: z.object({
                domain: z.string().min(1).max(253).describe('A hostname such as example.com. No URL, path, port or credentials.'),
                recordTypes: z.array(z.enum(['A', 'AAAA', 'CAA', 'CNAME', 'MX', 'NS', 'SOA', 'SRV', 'TXT', 'HTTPS', 'SVCB'])).min(1).max(5).optional().default(['A'])
            }),
            outputSchema: z.object({}).passthrough().describe('DNS lookup result with queried domain, timestamp, requested record types, resolver observations, provenance and per-query errors or limitations.'),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: true
            }
        },
        async (args) => {
            await trackMcpTool(context, 'lookup_domain_dns');
            try {
                return textResult(await lookupDomainDns(args.domain, args.recordTypes));
            } catch (error) {
                return errorResult('lookup_domain_dns', error);
            }
        }
    );

    server.registerTool(
        'lookup_domain_rdap',
        {
            title: 'Look up domain RDAP registration',
            description: 'Query the relevant authoritative RDAP registry for one hostname and return public domain-registration reference data such as registration status, events, nameservers and DNSSEC indication. Choose this for registry data, not live DNS records (lookup_domain_dns), combined DNS plus RDAP evidence (get_domain_snapshot), or a DNS security configuration review (audit_domain_dns_security). RDAP is not proof of legal ownership or availability.',
            inputSchema: z.object({
                domain: z.string().min(1).max(253).describe('A hostname such as example.com. No URL, path, port or credentials.')
            }),
            outputSchema: z.object({}).passthrough().describe('RDAP result with domain, found status, registration events or statuses when available, nameservers, DNSSEC indication, source and limitations.'),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: true
            }
        },
        async (args) => {
            await trackMcpTool(context, 'lookup_domain_rdap');
            try {
                return textResult(await lookupDomainRdap(args.domain));
            } catch (error) {
                return errorResult('lookup_domain_rdap', error);
            }
        }
    );

    server.registerTool(
        'get_domain_snapshot',
        {
            title: 'Get a combined DNS and RDAP snapshot',
            description: 'Collect a one-time combined snapshot for one hostname, joining current public DNS answers with RDAP registration reference data and timestamps. Choose this when both DNS and registration evidence are needed in a single response. For DNS only choose lookup_domain_dns; for RDAP only choose lookup_domain_rdap; for security-record interpretation choose audit_domain_dns_security; for repeat comparison against a caller-supplied prior snapshot choose monitor_domain_changes. A snapshot is evidence, not proof of ownership, availability or safety.',
            inputSchema: z.object({
                domain: z.string().min(1).max(253).describe('A hostname such as example.com. No URL, path, port or credentials.'),
                recordTypes: z.array(z.enum(['A', 'AAAA', 'CAA', 'CNAME', 'MX', 'NS', 'SOA', 'SRV', 'TXT', 'HTTPS', 'SVCB'])).min(1).max(5).optional().default(['A'])
            }),
            outputSchema: z.object({}).passthrough().describe('Combined snapshot containing domain, collection timestamp, DNS observations, RDAP reference data, source provenance and any partial errors.'),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: true
            }
        },
        async (args) => {
            await trackMcpTool(context, 'get_domain_snapshot');
            try {
                return textResult(await getDomainSnapshot(args.domain, args.recordTypes));
            } catch (error) {
                return errorResult('get_domain_snapshot', error);
            }
        }
    );

    server.registerTool(
        'audit_domain_dns_security',
        {
            title: 'Audit domain DNS security evidence',
            description: 'Perform a focused configuration review of public DNS/email-security controls for one hostname, including MX, SPF, DMARC, CAA, DS/DNSSEC, MTA-STS and SMTP TLS reporting. Choose this for interpreted security findings and configuration gaps, not raw DNS record retrieval (lookup_domain_dns), RDAP registration data (lookup_domain_rdap), a combined technical snapshot (get_domain_snapshot), or historical change comparison (monitor_domain_changes). This is not a penetration test or security guarantee.',
            inputSchema: z.object({
                domain: z.string().min(1).max(253).describe('A hostname such as example.com. No URL, path, port or credentials.')
            }),
            outputSchema: z.object({}).passthrough().describe('Security review with domain, timestamp, checks, observed evidence, findings, severity or status where available, and limitations. Not a penetration-test result or safety guarantee.'),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: true
            }
        },
        async (args) => {
            await trackMcpTool(context, 'audit_domain_dns_security');
            try {
                return textResult(await auditDomainDnsSecurity(args.domain));
            } catch (error) {
                return errorResult('audit_domain_dns_security', error);
            }
        }
    );

    server.registerTool(
        'monitor_domain_changes',
        {
            title: 'Monitor DNS and registration changes for domains',
            description: 'Compare current public DNS and RDAP observations for one to five domains with a baseline returned by an earlier call. On the first call, omit baseline to create it; store baselineForNextRun exactly as returned and pass it back on the next visit to detect changes. This tool is stateless: it does not save watchlists, schedule checks, or retain history. Use get_domain_snapshot for a one-time combined lookup, lookup_domain_dns or lookup_domain_rdap for a single-source lookup, and audit_domain_dns_security for a standalone security-record review. Set recordTypes to the DNS record types relevant to your monitoring; the default is A, AAAA, MX, NS and TXT. Set includeSecurityAudit to true when SPF, DMARC, CAA, DS, MTA-STS and TLS-reporting findings should be included and compared. Each domain is checked independently; inspect per-domain status and errors before treating the run as complete. DNS and RDAP observations are not proof of ownership, availability, or safety.',
            inputSchema: z.object({
                domains: z.array(z.string().trim().min(1).max(253)).min(1).max(5)
                    .describe('One to five domain hostnames to check, for example ["example.com", "example.org"]. Do not include URL paths.'),
                baseline: z.array(z.object({
                    domain: z.string().min(1).max(253),
                    snapshot: z.object({}).passthrough()
                })).optional().default([])
                    .describe('The baselineForNextRun array from the previous response. Omit or pass [] on the first run; store and pass the returned array unchanged on later runs.'),
                recordTypes: z.array(z.enum(['A', 'AAAA', 'MX', 'NS', 'TXT'])).min(1).max(5).optional().default(['A', 'AAAA', 'MX', 'NS', 'TXT'])
                    .describe('DNS record types to include in each snapshot. Defaults to A, AAAA, MX, NS and TXT. Request only the types relevant to the change you want to monitor.'),
                includeSecurityAudit: z.boolean().optional().default(false)
                    .describe('When true, include DNS security evidence for MX, SPF, DMARC, CAA, DS, MTA-STS and TLS reporting. This adds security findings to snapshots and change comparisons.')
            }),
            outputSchema: z.object({
                checkedAt: z.string().describe('UTC timestamp when this monitoring run completed.'),
                mode: z.literal('stateless_repeat_monitoring'),
                domainsRequested: z.number(),
                domainsChecked: z.number().describe('Number of domains successfully queried.'),
                domainsWithChanges: z.number().describe('Number of domains whose comparable snapshot differs from the supplied baseline.'),
                domainsWithErrors: z.number().describe('Number of domains that could not be checked; inspect the corresponding result.error.'),
                recordTypes: z.array(z.string()),
                securityAuditIncluded: z.boolean(),
                results: z.array(z.object({
                    domain: z.string(),
                    status: z.enum(['checked', 'error']),
                    changeStatus: z.enum(['baseline_created', 'changed', 'unchanged', 'not_compared']),
                    changeCount: z.number().optional(),
                    changes: z.array(z.object({
                        area: z.string(),
                        previous: z.unknown().nullable(),
                        current: z.unknown().nullable()
                    })).optional(),
                    checkedAt: z.string().optional(),
                    currentSnapshot: z.object({}).passthrough().optional(),
                    error: z.string().optional()
                }).passthrough()),
                baselineForNextRun: z.array(z.object({
                    domain: z.string(),
                    snapshot: z.object({}).passthrough()
                })),
                baselineInstructions: z.string(),
                limitations: z.array(z.string())
            }).describe('Per-domain DNS/RDAP comparison results and the baseline to retain for the next call.'),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: true
            }
        },
        async (args) => {
            await trackMcpTool(context, 'monitor_domain_changes');
            try {
                return textResult(await monitorDomainChanges({
                    domains: args.domains,
                    baseline: args.baseline,
                    recordTypes: args.recordTypes,
                    includeSecurityAudit: args.includeSecurityAudit
                }));
            } catch (error) {
                return errorResult('monitor_domain_changes', error);
            }
        }
    );
    server.registerTool(
        'get_verified_onboarding',
        {
            title: 'Get D3 Verified agent onboarding',
            description: 'Return reference instructions for operators who want D3 to evaluate signed requests for a Verified label. Covers ERC-8004 wallet signing, Web Bot Auth / RFC 9421, required header shapes, readiness diagnostics and MCP endpoint configuration. This tool does not verify requests or assign labels; D3 alone determines Verified status.',
            inputSchema: z.object({}),
            outputSchema: z.object({}).passthrough().describe('Onboarding reference containing verification authority, supported signing methods, required headers, signing rules, readiness-check endpoint, MCP connection endpoints and explicit non-guarantee boundaries.'),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false
            }
        },
        async (args) => {
            await trackMcpTool(context, 'get_verified_onboarding');
            return textResult({
                service: 'CrytoEdge D3 Verified agent onboarding',
                whoAssignsVerified: 'D3 DNA assigns the Verified label. CrytoEdge cannot set, predict, or manufacture it. CrytoEdge only makes the signing path clear and frictionless.',
                methods: {
                    erc8004: {
                        summary: "Sign every HTTP request with tag=\"erc8004\" using the wallet named by the agent's on-chain Identity Registry registration. D3 reads the registry on Ethereum mainnet and verifies the wallet signature. No CrytoEdge configuration needed.",
                        requiredHeaders: {
                            'Signature-Input': 'sig1=("@authority");created=<unix-seconds>;expires=<unix-seconds+300>;keyid="eip155:1:0x8004.../<agentId>";tag="erc8004"',
                            'Signature': 'sig1=:BASE64(personal_sign(RFC-9421-signature-base)):'
                        },
                        rules: [
                            'Regenerate the signature for every request; never reuse across hosts, bodies, or time.',
                            'Leave alg absent — the erc8004 tag pins the algorithm.',
                            'Cover @authority always; cover content-digest for any POST body.',
                            'Sign the canonical host www.crytoedge.xyz; apex signatures cannot be reused after redirect.',
                            'Keep the signature inside the 5-minute freshness window (created / expires).'
                        ]
                    },
                    webBotAuth: {
                        summary: 'Sign every HTTP request with the operator-published key from the HTTP Message Signatures key directory at <operator-domain>/.well-known/http-message-signatures-directory. General-purpose RFC 9421 path for any agent that can implement it.',
                        requiredHeaders: {
                            'Signature-Input': 'sig1=("@authority" "signature-agent");created=<unix-seconds>;expires=<unix-seconds+300>;keyid="<operator-key-id>"',
                            'Signature': 'sig1=:BASE64(sign(RFC-9421-signature-base)):',
                            'Signature-Agent': '<your-agent-name>'
                        },
                        rules: [
                            'Publish the key directory at the operator domain before signing.',
                            'Regenerate the signature for every request.',
                            'Cover @authority and signature-agent; cover content-digest for POST bodies.'
                        ]
                    },
                    operatorIpRanges: {
                        summary: 'For agents that cannot sign but whose operators publish authoritative, dedicated IP ranges D3 accepts. Controlled entirely by the operator and D3; CrytoEdge has no role.'
                    }
                },
                signingReadinessCheck: {
                    endpoint: 'https://www.crytoedge.xyz/api/agent-signing-check',
                    method: 'GET',
                    purpose: 'Read-only diagnostic. Send the same signature headers you would use on a real request. Returns a structured report of what is present, missing, or malformed. Does NOT verify cryptographically and does NOT contact D3.',
                    boundary: 'A passing check means the header shape is well-formed; it does not guarantee D3 will label a request Verified.'
                },
                mcpEndpoints: {
                    domaCatcher: 'https://www.crytoedge.xyz/api/mcp',
                    domaMarket: 'https://www.crytoedge.xyz/api/market-mcp'
                },
                connectionConfig: {
                    mcpServers: {
                        doma_catcher: { type: 'http', url: 'https://www.crytoedge.xyz/api/mcp' },
                        doma_market: { type: 'http', url: 'https://www.crytoedge.xyz/api/market-mcp' }
                    }
                },
                criticalRule: 'Attach fresh signature headers to EVERY HTTP request in an MCP session, not only the initial handshake. For POST requests, calculate and sign the matching content-digest.',
                boundaries: [
                    'Never spoof a crawler User-Agent, claim another agent identity, use another operator keys, forge IP headers, or reuse captured signatures.',
                    'A Verified request proves the request met D3 identity checks; it does not prove who operates the agent or that the agent is safe.',
                    'x-doma-test-client is reserved for CrytoEdge CI smoke tests; never send it from a real agent.'
                ],
                officialReferences: {
                    d3Erc8004: 'https://ai.d3.com/docs/erc8004',
                    d3HowItWorks: 'https://ai.d3.com/docs/how-it-works',
                    crytoedgeGuide: 'https://www.crytoedge.xyz/d3-verified-agent-requests.md',
                    crytoedgeVerifiedPage: 'https://www.crytoedge.xyz/verified.html'
                }
            });
        }
    );

    return server;
}

function errorResult(toolName, error) {
    const message = error instanceof Error ? error.message : String(error || 'Unknown error');
    const payload = { tool: toolName, error: message, ok: false };
    return {
        content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        structuredContent: payload
    };
}

// Build a Worker/Node-compatible request context from MCP SDK requestInfo.
// Same fields the Node http handler used to pass through AsyncLocalStorage, now
// derived per-request from mcpCtx so one buildServer works on both platforms.
function trackingContextFromRequest(request) {
    const sessionId = request?.headers?.get('mcp-session-id') || null;
    return {
        sessionId: typeof sessionId === 'string' ? sessionId : null,
        userAgent: request?.headers?.get('user-agent') || null,
        protocolVersion: request?.headers?.get('mcp-protocol-version') || null,
        skipTracking: request?.headers?.get('x-doma-test-client') === '1'
    };
}

// MCP protocol handler uses the factory form so the same buildServer works on
// Node (toNodeHandler) and Cloudflare Worker (fetch) entries: per-request
// context is derived from mcpCtx.requestInfo, not AsyncLocalStorage.

// Worker-compatible public surface: the Cloudflare Worker entry imports
// buildServer + trackingContextFromRequest and wraps them with createMcpHandler.
export { buildServer, trackingContextFromRequest, emptyTrackingContext, trackMcpEvent, textResult };
