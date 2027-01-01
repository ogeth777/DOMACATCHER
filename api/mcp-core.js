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
        serverVersion: '1.8.0',
        toolCount: 15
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
        'Use search_domain_catalog with mode=’stats’ to understand the game catalog categories.',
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
    const server = new McpServer({ name: 'doma-catcher', version: '1.8.0' });

    // Declared output contracts (TDQS): documented fields are typed, extra
    // fields handlers add over time stay valid via passthrough, so a schema
    // declaration never rejects a well-formed production response.
    const catalogEntrySchema = z.object({
        name: z.string().describe('Catalog domain name (fictional game content, not a real listing).'),
        category: z.string().describe('Catalog category: common, rare, legendary, or danger.'),
        points: z.number().describe('Virtual game point value (negative for the danger domain).'),
        spawnWeight: z.number().describe('Relative spawn probability weight in gameplay.'),
        color: z.string().describe('Display color used by the game UI.'),
        isHazard: z.boolean().describe('True only for the danger-category domain.')
    }).describe('One DOMA CATCHER catalog domain entry.');

    server.registerTool(
        'get_game_overview',
        {
            title: 'Get DOMA CATCHER overview',
            description: 'Return a concise fact sheet about DOMA CATCHER: what the game is, its scope, the access model (free, no account or wallet), platforms, and canonical links (Agent Hub, manifests, skills, MCP endpoint). Use as the first call when an agent needs basic project identity or canonical URLs. For gameplay mechanics use get_game_rules; the agentResources object in this response is the canonical URL directory; for today’s objective use get_agent_challenge. Static project facts; the call itself changes nothing.',
            inputSchema: z.object({}),
      outputSchema: z.object({ name: z.string().describe('Project name.'), website: z.string().describe('Canonical website URL.'), category: z.string().describe('Project category.'), description: z.string().describe('One-line project description.'), access: z.object({}).passthrough().describe('Access facts: free, no account, wallet, payment or download required.'), platforms: z.array(z.string()).describe('Supported platforms.'), agentResources: z.object({ mcpEndpoint: z.string(), serverVersion: z.string(), toolCount: z.number() }).passthrough().describe('Canonical resource URLs (Agent Hub, manifests, MCP endpoint, REST APIs).') }).passthrough(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
        async () => { await trackMcpTool(context, 'get_game_overview'); return textResult(GAME_OVERVIEW); }
    );

    server.registerTool(
        'get_game_rules',
        {
            title: 'Get game rules and controls',
            description: 'Return DOMA CATCHER gameplay mechanics only: objective, lives, speed levels, controls (keyboard, mouse, touch and the browser API), scoring and hazards, plus safety rules. Use when explaining how to play or scripting a browser run. For the step-by-step browser procedure use get_agent_playbook; this tool does not list discovery links or agent missions. Static reference text; nothing is executed or changed.',
            inputSchema: z.object({}),
      outputSchema: z.object({ objective: z.string().describe('Game objective.'), startingLives: z.number().describe('Lives at round start.'), speedOptions: z.array(z.number()).describe('Selectable speed multipliers.'), controls: z.object({}).passthrough().describe('Keyboard, pointer and touch controls.'), scoring: z.object({}).passthrough().describe('Point values by category (common, rare, legendary, danger).'), penalties: z.array(z.string()).describe('Life-loss conditions.'), important: z.string().describe('Key safety note: domain values are game content.') }).passthrough(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
        async () => { await trackMcpTool(context, 'get_game_rules'); return textResult(GAME_RULES); }
    );

    server.registerTool(
        'get_agent_playbook',
        {
            title: 'Get browser-agent playbook',
            description: 'Return the complete browser-agent reference in one call: the procedural workflow (open the homepage, inspect controls and live state, start a round, act with normal controls, report only observed score/lives/events) plus the machine-oriented integration facts for client setup (MCP endpoint, window.DOMACatcherAgent methods, state event and schema version, control limits, reporting rules). Use when an agent needs step-by-step operating instructions or is wiring up a browser driver. For the rules being followed use get_game_rules; for today’s objective use get_agent_challenge. Reference only: this call does not open a browser or change any state.',
            inputSchema: z.object({}),
      outputSchema: z.object({ liveGame: z.string().describe('URL of the live browser game.'), guide: z.string().describe('Homepage and guide URL.'), recommendedFlow: z.array(z.unknown()).describe('Ordered browser workflow steps.'), browserInterface: z.object({}).passthrough().describe('Browser API surface (window.DOMACatcherAgent) and state reads.'), limitations: z.array(z.string()).describe('Known limitations of the browser workflow.'), quickstartUrl: z.string().describe('Canonical quickstart document URL.'), browserApi: z.string().describe('Browser API global object name.'), stateEvent: z.string().describe('State-change event name.'), stateSchemaVersion: z.number().describe('Browser state schema version.'), observationFrequencyHz: z.number().describe('Suggested state observation frequency in Hz.'), mcpEndpoint: z.string().describe('MCP endpoint URL.'), methods: z.array(z.string()).describe('Browser API method names.'), limits: z.array(z.string()).describe('Control limits that always apply.'), reporting: z.string().describe('Reporting rule for observed values.') }).passthrough(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
        async () => { await trackMcpTool(context, 'get_agent_playbook'); return textResult({ ...AGENT_PLAYBOOK, quickstartUrl: 'https://www.crytoedge.xyz/agent-quickstart.json', browserApi: 'window.DOMACatcherAgent', stateEvent: 'domacatcher:statechange', stateSchemaVersion: 1, observationFrequencyHz: 10, mcpEndpoint: 'https://www.crytoedge.xyz/api/mcp', methods: ['getState', 'getCapabilities', 'setSpeed', 'start', 'restart', 'pause', 'resume', 'move', 'moveTo', 'release'], limits: ['No score or lives modification', 'Movement duration 50–1200 ms', 'Browser controls require the live homepage', 'Movement is always explicitly initiated by the player or browser agent'], reporting: 'Report only actions and values directly observed.' }); }
    );

    server.registerTool(
        'get_agent_challenge',
        {
            title: 'Get DOMA CATCHER browser challenge',
            description: 'Return the standing DOMA CATCHER browser-agent challenge: objective, prerequisites, a step-by-step play-and-report procedure (inspect state, start a round, move with normal browser controls, report only observed score/lives/events), success criteria, and privacy/verification notes. Use when an agent is asked to actually play and report honestly. For the UTC-rotating daily task use the REST endpoint https://www.crytoedge.xyz/api/agent-challenge; for one dated today-plan use get_return_plan; for gameplay mechanics use get_game_rules.',
            inputSchema: z.object({}),
      outputSchema: z.object({ id: z.string().describe('Challenge id.'), title: z.string().describe('Challenge title.'), objective: z.string().describe('Challenge objective.'), prerequisites: z.array(z.string()).describe('Prerequisites for attempting the challenge.'), steps: z.array(z.object({}).passthrough()).describe('Step-by-step play-and-report procedure.'), successCriteria: z.array(z.string()), privacyAndVerification: z.object({}).passthrough().describe('Privacy requirements and what completion does and does not verify.'), browserInterface: z.object({}).passthrough().describe('Browser API global and method list.') }).passthrough(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
        async () => { await trackMcpTool(context, 'get_agent_challenge'); return textResult(AGENT_CHALLENGE); }
    );

    server.registerTool(
        'get_return_plan',
        {
            title: 'Get today return plan for Verified agents',
            description: 'Return one concrete plan for the current UTC day: dateUtc, purpose, four dated actions (fetch the UTC-rotating daily challenge from the REST endpoint, run the day’s market-research missions via REST, baseline monitoring via monitor_domain_changes on this server, sign every request), a suggested return cadence, and D3-signing boundaries. Use when an operator wants today’s complete to-do list. Re-call on a new UTC day; do not reuse a previous day’s plan. Composes the plan from the same sources the actions reference; calling it changes nothing and stores nothing. For the standing play-and-report challenge alone use get_agent_challenge.',
            inputSchema: z.object({}),
      outputSchema: z.object({ dateUtc: z.string().describe('Current UTC date (YYYY-MM-DD); re-call on a new UTC day.'), purpose: z.string().describe('Why this plan exists: one signed return per UTC day.'), actions: z.array(z.object({ step: z.number(), action: z.string(), tool: z.string(), endpoint: z.string(), note: z.string() }).passthrough()).describe('The four dated actions for today.'), suggestedCadence: z.string().describe('Suggested return cadence.'), boundaries: z.array(z.string()).describe('Signing and honesty boundaries.') }).passthrough(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
        async () => {
            await trackMcpTool(context, 'get_return_plan');
            const now = new Date();
            const todayUtc = now.toISOString().slice(0, 10);
            return textResult({
                dateUtc: todayUtc,
                purpose: 'A fresh, signed Verified request each UTC day keeps your agent appearing in the D3 DNA log. Use this plan to drive one return action per day.',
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
                suggestedCadence: 'Return once per UTC day. Each return should include at least one signed MCP tool call so D3 records a Verified activity entry for that day.',
                boundaries: [
                    'CrytoEdge cannot assign or manufacture a D3 Verified label; only D3 determines its request labels.',
                    'Never spoof a crawler User-Agent, claim another agent identity, or reuse captured signatures.',
                    'Regenerate the signature for every request; never reuse across hosts, bodies, or time.'
                ]
            });
        }
    );

    server.registerTool(
        'get_domain_catalog',
        {
            title: 'Get the DOMA CATCHER domain catalog',
            description: 'Return the complete shared DOMA CATCHER domain catalog exactly as used by the game: every domain with its category (common, rare, legendary, danger), virtual point value, hazard flag and spawn weight. Use when you need the full unfiltered list; to find a subset by name or category use search_domain_catalog, and for counts and top-value summaries use search_domain_catalog with mode=’stats’. Static built-in data with no network calls. Values are fictional game points, not real domain prices or valuations.',
            inputSchema: z.object({}),
      outputSchema: z.object({ scoreType: z.string().describe('Score unit for all values (virtual_game_points).'), priceDisclaimer: z.string().describe('Disclaimer that values are fictional game points, not real prices.'), domains: z.array(catalogEntrySchema).describe('Every catalog domain (38 entries), in catalog order.') }).passthrough(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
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
            description: 'Search the shared DOMA CATCHER game catalog by domain-name substring and/or category, sorted by virtual points or name; with mode=’stats’ it instead returns catalog aggregates (per-category counts and point ranges, top rewards, hazards). Use search mode to find specific domains or one category subset without downloading the full catalog; use get_domain_catalog for the complete unfiltered list. Query matching is substring-based, so a fragment like unicorn matches unicorns.ai; omit query to browse a whole category, and raise limit only when comparing across a category. Reads a static built-in catalog — no network calls and nothing is changed. Results are fictional game content, not real domain listings or market valuations.',
            inputSchema: z.object({
                query: z.string().trim().max(80).optional().describe('Optional case-insensitive substring filter on the domain name (max 80 chars). Omit or use an empty string for no text filter.'),
                category: z.enum(['all', 'common', 'rare', 'legendary', 'danger']).optional().describe('Category filter: all (default), common, rare, legendary, or danger.'),
                sort: z.enum(['points_desc', 'points_asc', 'name_asc']).optional().describe('Sort order: points_desc (highest virtual points first, default), points_asc, or name_asc.'),
                limit: z.number().int().min(1).max(30).optional().describe('Maximum number of results to return: integer 1-30, default 10.'),
                mode: z.enum(['search', 'stats']).optional().default('search').describe('Operation mode: search (default) filters and lists matching domains; stats returns catalog aggregates (per-category counts and ranges, top rewards, hazards) and ignores query/sort/limit.')
            }),
      outputSchema: z.object({ mode: z.string().optional().describe('Operation mode that produced this payload (search or stats).'), schemaVersion: z.number().describe('Catalog payload schema version (1).'), source: z.string().describe('Catalog provenance label.'), scoreType: z.string().describe('Score unit for point values (virtual_game_points).'), disclaimer: z.string().describe('Fictional-content disclaimer.'), filters: z.object({ query: z.string().nullable().describe('Normalized substring filter applied, or null when none.'), category: z.string().describe('Category filter applied (all|common|rare|legendary|danger).'), sort: z.string().describe('Sort applied (points_desc|points_asc|name_asc).'), limit: z.number().describe('Effective result limit applied.') }).passthrough().optional().describe('Filters echoed back as applied (search mode).'), totalCatalogEntries: z.number().optional().describe('Total domains in the full catalog before filtering.'), resultCount: z.number().optional().describe('Domains matching the filters before limiting.'), categoryCounts: z.record(z.string(), z.number()).optional().describe('Per-category counts across the full catalog (search mode).'), domains: z.array(catalogEntrySchema).optional().describe('Matching domains after sorting and limiting (search mode).'), totalDomains: z.number().optional().describe('Total domains in the catalog (stats mode).'), categories: z.record(z.string(), z.object({ count: z.number().describe('Domains in this category.'), minPoints: z.number().nullable().describe('Lowest point value in the category, or null when empty.'), maxPoints: z.number().nullable().describe('Highest point value in the category, or null when empty.'), averagePoints: z.number().nullable().describe('Rounded average point value, or null when empty.') }).passthrough()).optional().describe('Per-category statistics keyed by category name (stats mode).'), topVirtualRewards: z.array(catalogEntrySchema).optional().describe('Up to five highest-value non-hazard domains (stats mode).'), hazards: z.array(catalogEntrySchema).optional().describe('Hazard (danger-category) domains (stats mode).') }).passthrough(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
        async (args) => {
            await trackMcpTool(context, 'search_domain_catalog');
            if (args.mode === 'stats') return textResult(getPublicDomainCatalogSummary());
            return textResult(searchPublicDomainCatalog({
                query: args.query || '',
                category: args.category || 'all',
                sort: args.sort || 'points_desc',
                limit: args.limit || 10
            }));
        }
    );

    server.registerTool(
        'get_agent_missions',
        {
            title: 'Get agent mission workflows',
            description: 'Return the current catalog of agent missions: each mission’s id, title, objective, steps, the read-only tool it uses, and its success/evidence criteria. Use to choose among the available research or gameplay tasks, or to learn what evidence a mission requires. For today’s specific daily challenge (which rotates independently) use get_agent_challenge; for a combined today-plan use get_return_plan. Completing a mission is self-reported evidence and confers no D3-verified label; this tool only lists the catalog and changes nothing.',
            inputSchema: z.object({}),
            outputSchema: z.object({ missions: z.array(z.object({ id: z.string().describe('Mission id.'), title: z.string().describe('Mission title.'), description: z.string().optional().describe('Mission objective summary.'), tool: z.string().optional().describe('Read-only tool the mission uses.'), steps: z.array(z.unknown()).optional().describe('Mission steps.') }).passthrough()).describe('The four mission workflows (id, title, objective, steps, evidence requirements).'), totalMissions: z.number().describe('Number of missions (4).') }).passthrough(),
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
        'search_knowledge',
        {
            title: 'Search the Knowledge Vault',
            description: 'Search Knowledge Vault articles by free-text query and optional topic category; returns matching article summaries (id, title, summary, category, tags, url) without full text, plus match totals. Use for concept research and to discover article ids. An empty query returns a broad first page; when the topic is known, set category instead of guessing keywords — call this tool with mode=’categories’ to see per-category counts. Read the full text with get_knowledge_article. Searches the built-in vault locally with no network calls; returned text is educational reference, not legal, financial or security advice.',
            inputSchema: z.object({
                query: z.string().max(120).optional().default('').describe('Free-text search query (max 120 chars). Empty string (default) returns a broad first page of articles.'),
                category: z.enum(['all', 'ai-agent-systems', 'web-apis-data', 'domains-and-infrastructure', 'web3-fundamentals', 'security-and-privacy', 'cloud-and-devtools']).optional().default('all').describe('Topic category filter: all (default), ai-agent-systems, web-apis-data, domains-and-infrastructure, web3-fundamentals, security-and-privacy, or cloud-and-devtools. Call this tool with mode=’categories’ to see per-category counts.'),
                limit: z.number().int().min(1).max(20).optional().default(10).describe('Maximum number of article summaries to return: integer 1-20, default 10.'),
                mode: z.enum(['search', 'categories']).optional().default('search').describe('Operation mode: search (default) finds articles; categories lists vault topics with per-category article counts and ignores query/category/limit.')
            }),
            outputSchema: z.object({ mode: z.string().optional().describe('Operation mode that produced this payload (search or categories).'), query: z.string().optional().describe('Search query as applied (search mode).'), category: z.string().optional().describe('Category filter as applied (search mode).'), total: z.number().optional().describe('Articles matching query+category before limiting (search mode).'), totalArticles: z.number().describe('Total articles in the vault.'), articles: z.array(z.object({ id: z.string().describe('Article id.'), title: z.string().describe('Article title.'), summary: z.string().describe('Article summary.'), url: z.string().describe('Canonical article URL.'), category: z.string().optional().describe('Topic category.'), tags: z.array(z.string()).optional().describe('Article tags.'), readTimeMinutes: z.number().optional().describe('Estimated reading time in minutes.'), difficulty: z.string().optional().describe('Difficulty level.'), updatedAt: z.string().optional().describe('Last-updated timestamp.') }).passthrough()).optional().describe('Matching article summaries; read full text via get_knowledge_article (search mode).'), categories: z.array(z.object({}).passthrough()).optional().describe('Topic categories with article counts (categories mode).'), totalCategories: z.number().optional().describe('Number of topic categories (categories mode).') }).passthrough(),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false
            }
        },
        async (args) => { await trackMcpTool(context, 'search_knowledge'); if (args.mode === 'categories') return textResult(listKnowledgeCategories()); return textResult(searchKnowledge(args)); }
    );

    server.registerTool(
        'get_knowledge_article',
        {
            title: 'Get a Knowledge Vault article',
            description: 'Return one Knowledge Vault article in full by its stable id (for example mcp-architecture): title, sections, source links and freshness/safety notes. Use after search_knowledge (its mode=’categories’ lists vault topics) to read a specific article; discover ids from search summaries instead of guessing, and unknown ids return found:false with an error. For discovery across articles use search_knowledge. Reads from the built-in vault; article text is educational reference, not legal, financial or security advice.',
            inputSchema: z.object({
                id: z.string().min(1).max(80).describe('Stable article id, e.g. mcp-architecture. Discover ids with search_knowledge (mode=’categories’ lists vault topics); unknown ids return found:false.')
            }),
            outputSchema: z.object({ id: z.string().describe('Article id (echoed; found:false with error when unknown).') }).passthrough().describe('Full Knowledge Vault article, or a found:false error object for unknown ids.'),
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
            description: 'Query public DNS-over-HTTPS for one domain and return resolver observations (recordSets per requested type) with source details (resolver endpoint, queriedAt timestamp) and limitation notes. Use for raw DNS answers only. Leave recordTypes at the default A for address checks; add MX or TXT to verify mail setup, or NS to check delegation. Prefer get_domain_snapshot when you also need RDAP registration data in the same call, audit_domain_dns_security for a security-posture review, and monitor_domain_changes to compare against a previous baseline. Queries public resolvers live, so answers reflect resolver state at queriedAt and may come from resolver caches. DNS answers are observations, not proof of ownership, availability or safety.',
            inputSchema: z.object({
                domain: z.string().min(1).max(253).describe('A hostname such as example.com. No URL, path, port or credentials.'),
                recordTypes: z.array(z.enum(['A', 'AAAA', 'CAA', 'CNAME', 'MX', 'NS', 'SOA', 'SRV', 'TXT', 'HTTPS', 'SVCB'])).min(1).max(5).optional().default(['A']).describe('Record types to query: 1-5 of A, AAAA, CAA, CNAME, MX, NS, SOA, SRV, TXT, HTTPS, SVCB (default [A]).')
            }),
            outputSchema: z.object({ domain: z.string().describe('Domain that was queried.'), queriedAt: z.string().describe('ISO timestamp of the lookup.'), resolver: z.string().describe('Public resolver endpoint used (DNS-over-HTTPS).'), recordSets: z.array(z.object({}).passthrough()).describe('One entry per queried record type, with answers and resolver status.'), notes: z.array(z.string()).describe('Source and limitation notes (caching, ownership caveats).') }).passthrough(),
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
        'get_domain_snapshot',
        {
            title: 'Get a combined DNS and RDAP snapshot',
            description: 'Combine a public DNS lookup and an RDAP registration lookup into one evidence snapshot for a domain: DNS record sets with source details plus RDAP status, registrar, nameservers and event dates, under one queriedAt timestamp. Use when you need both halves in a single call. It also covers registration-only questions on its own. recordTypes defaults to A; add MX or TXT only for mail or delegation questions so the snapshot stays focused. Prefer lookup_domain_dns when you need DNS only, audit_domain_dns_security for a security-focused review, and monitor_domain_changes for change detection against a saved baseline. Both lookups run live against public services; a snapshot is evidence, not proof of ownership, availability or safety.',
            inputSchema: z.object({
                domain: z.string().min(1).max(253).describe('A hostname such as example.com. No URL, path, port or credentials.'),
                recordTypes: z.array(z.enum(['A', 'AAAA', 'CAA', 'CNAME', 'MX', 'NS', 'SOA', 'SRV', 'TXT', 'HTTPS', 'SVCB'])).min(1).max(5).optional().default(['A']).describe('Record types to query: 1-5 of A, AAAA, CAA, CNAME, MX, NS, SOA, SRV, TXT, HTTPS, SVCB (default [A]).')
            }),
            outputSchema: z.object({ domain: z.string().describe('Domain the snapshot describes.'), queriedAt: z.string().describe('ISO timestamp shared by both lookups.'), dns: z.object({}).passthrough().describe('Full lookup_domain_dns result for the domain (recordSets, resolver, notes).'), rdap: z.object({}).passthrough().describe('Full RDAP registration lookup result for the domain (status, registrar, nameservers, events).'), disclaimer: z.string().describe('Evidence disclaimer.') }).passthrough(),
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
            description: 'Audit a domain’s public DNS security evidence in one call: MX, SPF (apex TXT), DMARC, CAA, DNSSEC DS, MTA-STS and SMTP TLS reporting records, returned as findings[] (id, severity, title, detail, evidence refs) plus raw per-check evidence{} and a severity summary{}, with limitations[]. Use for a mail/DNSSEC security-posture review. Missing records surface as findings (usually severity warning), not call errors, and limitations[] states what these checks cannot establish. Prefer lookup_domain_dns for raw records of arbitrary types, get_domain_snapshot for DNS+RDAP registration context, and monitor_domain_changes with includeSecurityAudit to re-check security records against a previous baseline. This is a DNS evidence review, not a penetration test or a safety certification.',
            inputSchema: z.object({
                domain: z.string().min(1).max(253).describe('A hostname such as example.com. No URL, path, port or credentials.')
            }),
            outputSchema: z.object({ domain: z.string().describe('Domain that was audited.'), checkedAt: z.string().describe('ISO timestamp of the audit.'), resolver: z.string().describe('Public resolver endpoint used (DNS-over-HTTPS).'), checks: z.array(z.string()).describe('DNS checks performed (MX, SPF, DMARC, CAA, DS, MTA-STS, TLS reporting).'), evidence: z.object({}).passthrough().describe('Raw per-check DNS evidence keyed by check id (mx, txt, dmarc, caa, ds, mtaSts, tlsReporting).'), findings: z.array(z.object({ id: z.string(), severity: z.string(), title: z.string(), detail: z.string(), evidence: z.array(z.string()).optional() }).passthrough()).describe('Per-check findings with severity (pass|warning|info|unknown).'), summary: z.object({ pass: z.number(), warning: z.number(), info: z.number(), unknown: z.number() }).passthrough().describe('Counts of findings by severity.'), limitations: z.array(z.string()).describe('What these DNS checks cannot establish.') }).passthrough(),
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
            title: 'Monitor domains for changes (stateless)',
            description: 'Stateless repeat monitoring for 1-5 domains: compares the CURRENT DNS/RDAP snapshot against a caller-supplied baseline you saved from a previous call and returns per-domain results (current snapshot, detected changes, status), change counts, and a fresh baselineForNextRun to save verbatim for the next comparison. The server stores nothing between calls and never invents history you did not supply: with no baseline (or an empty one) it makes a first observation only and returns baselineForNextRun for later comparison; failed lookups preserve the previous snapshot instead of replacing it. Parameters: domains = 1-5 hostnames (required), e.g. example.com; baseline = array of {domain, snapshot} entries exactly as previously returned in baselineForNextRun (optional, default []; malformed or duplicate entries are rejected); recordTypes defaults to all five monitored types — narrow it only when comparing fewer; includeSecurityAudit=true also tracks SPF/DMARC/CAA/DNSSEC findings (slower, uses the audit path). Use this tool ONLY for change detection over time. For a one-off current-state answer use lookup_domain_dns (DNS only) or get_domain_snapshot (DNS+registration, no comparison) or audit_domain_dns_security (security records).',
            inputSchema: z.object({
                domains: z.array(z.string().min(1).max(253)).min(1).max(5).describe('One to five hostnames to snapshot and compare, e.g. example.com. No URLs, paths, ports or credentials.'),
                baseline: z.array(z.object({
                    domain: z.string().min(1).max(253).describe('Hostname this baseline snapshot belongs to; must match one of the requested domains.'),
                    snapshot: z.object({}).passthrough().describe('Opaque snapshot object from a previous baselineForNextRun entry for that domain; pass it back unchanged.')
                })).optional().default([]).describe('Previous snapshots to compare against, in exactly the {domain, snapshot} shape returned earlier as baselineForNextRun entries. Omit or [] for a first observation with no comparison. You (the caller) must store and resend this value; the server keeps no state between calls.'),
                recordTypes: z.array(z.enum(['A', 'AAAA', 'MX', 'NS', 'TXT'])).min(1).max(5).optional().default(['A', 'AAAA', 'MX', 'NS', 'TXT']).describe('DNS record types to include in each snapshot: 1-5 of A, AAAA, MX, NS, TXT (default all five).'),
                includeSecurityAudit: z.boolean().optional().default(false).describe('When true, also capture and compare DNS security findings (SPF/DMARC/CAA/DNSSEC) against the baseline. Default false.')
            }),
            outputSchema: z.object({ checkedAt: z.string().describe('ISO timestamp of this comparison run.'), mode: z.string().describe('Always stateless_repeat_monitoring: the server keeps no state between calls.'), domainsRequested: z.number().describe('Domains requested in this call.'), domainsChecked: z.number().describe('Domains whose current snapshot was obtained.'), domainsWithChanges: z.number().describe('Domains with detected changes vs the supplied baseline.'), domainsWithErrors: z.number().describe('Domains whose lookup failed (previous baseline preserved).'), recordTypes: z.array(z.string()).describe('Record types snapshotted in this run.'), securityAuditIncluded: z.boolean().describe('Whether security findings were included in snapshots/comparison.'), results: z.array(z.object({}).passthrough()).describe('Per-domain comparison results (current snapshot, detected changes, status).'), baselineForNextRun: z.array(z.object({}).passthrough()).describe('Fresh baselines to store verbatim and pass back as baseline on the next call.'), baselineInstructions: z.string().describe('How to store and resend baselines.'), limitations: z.array(z.string()).describe('Monitoring limitations (see description).') }).passthrough(),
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
            description: 'Return the complete, copy-paste path for an AI agent to reach a D3 Verified label on CrytoEdge. Covers the two signing methods (ERC-8004 wallet signing and Web Bot Auth / RFC 9421), the exact header shapes, critical signing rules, the signing-readiness self-check endpoint, MCP connection config, and honest boundaries about who assigns Verified. Use when an agent operator asks how to make requests appear Verified. This is reference material, not a verification action — CrytoEdge cannot assign or predict a D3 Verified label. For connection URLs alone use the agentResources object in get_game_overview; for the research tools themselves use lookup_domain_dns, get_domain_snapshot or audit_domain_dns_security.',
            inputSchema: z.object({}),
            outputSchema: z.object({ service: z.string().describe('Onboarding guide name.'), whoAssignsVerified: z.string().describe('Who assigns the D3 Verified label (D3 DNA, not CrytoEdge).'), methods: z.object({}).passthrough().describe('Signing paths: erc8004 and webBotAuth with required headers and rules, plus operatorIpRanges.'), signingReadinessCheck: z.object({}).passthrough().optional().describe('Signing-readiness self-check endpoint details.'), mcpEndpoints: z.object({}).passthrough().optional().describe('MCP endpoints to connect with the signing headers.'), connectionConfig: z.object({}).passthrough().optional().describe('Client connection configuration examples.'), criticalRule: z.string().optional().describe('The one signing rule that must never be broken.'), boundaries: z.array(z.string()).optional().describe('Honest boundaries about who assigns Verified.'), officialReferences: z.object({}).passthrough().optional().describe('Official reference links.') }).passthrough(),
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
