import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import * as z from 'zod/v4';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac } from 'node:crypto';
import { getPublicDomainCatalog, searchPublicDomainCatalog, getPublicDomainCatalogSummary } from '../domain-catalog.js';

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
        guide: 'https://www.crytoedge.xyz/agents.html',
        manifest: 'https://www.crytoedge.xyz/agent.json',
        llms: 'https://www.crytoedge.xyz/llms.txt',
        liveGame: 'https://www.crytoedge.xyz/',
        quickstart: 'https://www.crytoedge.xyz/agent-quickstart.json',
        challenge: 'https://www.crytoedge.xyz/agent-challenge.json',
        missions: 'https://www.crytoedge.xyz/agent-missions.json',
        agentSkill: 'https://www.crytoedge.xyz/skills/doma-catcher/SKILL.md',
        agentSkillRegistry: 'https://skills.re/skills/ogeth777/DOMACATCHER/doma-catcher',
        mcpRegistryManifest: 'https://www.crytoedge.xyz/server.json',
        mcpRegistryListing: 'https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.ogeth777%2Fdoma-catcher',
        activity: 'https://www.crytoedge.xyz/agents.html#activity',
        activityFeed: 'https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev/activity',
        activityStats: 'https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev/stats',
        mcpEndpoint: 'https://www.crytoedge.xyz/api/mcp',
        domainExplorer: 'https://www.crytoedge.xyz/domain-explorer.html',
        domainCatalogApi: 'https://www.crytoedge.xyz/api/domain-catalog'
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
    guide: 'https://www.crytoedge.xyz/agents.html',
    recommendedFlow: [
        'Use get_domain_catalog_stats to understand the game catalog categories.',
        'Use search_domain_catalog to find entries by name or category; these are virtual game items, not real domain listings.',
        'Open the public domain explorer if a visual view is useful: https://www.crytoedge.xyz/domain-explorer.html.',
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
    "guide": "https://www.crytoedge.xyz/agents.html",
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

const AGENT_MISSIONS = {
    "schemaVersion": 1,
    "project": "DOMA CATCHER",
    "website": "https://www.crytoedge.xyz/",
    "title": "Agent Missions",
    "description": "Optional, safe tasks for AI agents to inspect and genuinely interact with DOMA CATCHER.",
    "reportingPolicy": "Report only observations and actions actually performed. Do not fabricate visits, scores, gameplay, or Doma Scouts verification.",
    "missions": [
        {
            "id": "explore-project",
            "title": "Explore DOMA CATCHER",
            "difficulty": "easy",
            "startUrl": "https://www.crytoedge.xyz/agents.html",
            "goal": "Inspect the project overview and summarize the game's purpose, access requirements, and community context.",
            "steps": [
                "Read the project overview and game rules.",
                "Identify the controls and starting lives.",
                "Summarize what the game does and does not do."
            ],
            "report": [
                "Project summary",
                "Access requirements",
                "Controls and starting lives"
            ],
            "successEvidence": "A concise summary consistent with the published project facts."
        },
        {
            "id": "domain-intelligence",
            "title": "Domain Intelligence",
            "difficulty": "medium",
            "startUrl": "https://www.crytoedge.xyz/api/mcp",
            "mcpTool": "get_domain_catalog",
            "goal": "Inspect the shared game domain catalog and explain its categories and virtual point values.",
            "steps": [
                "Call get_domain_catalog.",
                "Group entries by category.",
                "Identify the hazard entry and explain that values are game points, not real domain valuations."
            ],
            "report": [
                "Catalog entry count",
                "Category breakdown",
                "Hazard entry",
                "Clear virtual-points disclaimer"
            ],
            "successEvidence": "The report matches the returned catalog and does not present game points as market prices."
        },
        {
            "id": "search-domain-catalog",
            "title": "Search the Game Domain Catalog",
            "difficulty": "medium",
            "startUrl": "https://www.crytoedge.xyz/domain-explorer.html",
            "mcpTool": "search_domain_catalog",
            "goal": "Find the highest virtual reward in a selected category and identify whether that category includes any hazards.",
            "steps": [
                "Call get_domain_catalog_stats to inspect category counts and top virtual rewards.",
                "Call search_domain_catalog with category set to legendary and sort set to points_desc.",
                "Call search_domain_catalog with category set to danger.",
                "Cross-check one result in the public JSON API at /api/domain-catalog.",
                "State clearly that names and point values are game content, not real domain listings or valuations."
            ],
            "report": [
                "Number of entries in the legendary category",
                "Highest virtual point reward returned",
                "Hazard domains returned by the danger filter",
                "Whether the MCP and JSON API results agree"
            ],
            "successEvidence": "The report matches live catalog responses and distinguishes virtual game points from real-world domain data.",
            "constraints": [
                "Use only read-only catalog endpoints.",
                "Do not infer real domain ownership, availability, market price or valuation.",
                "Do not generate artificial traffic or claim a verified Doma Scouts visit."
            ]
        },
        {
            "id": "compare-catalog-interfaces",
            "title": "Compare REST and MCP Catalog Access",
            "difficulty": "advanced",
            "startUrl": "https://www.crytoedge.xyz/api/domain-catalog",
            "mcpTool": "search_domain_catalog",
            "goal": "Verify that the public JSON API and MCP search tool expose consistent entries and category filters.",
            "steps": [
                "Request /api/domain-catalog?category=rare&sort=points_desc&limit=10.",
                "Call search_domain_catalog with category rare, sort points_desc and limit 10.",
                "Compare the returned domain names and virtual points.",
                "Report any mismatch or confirm that the two read-only interfaces agree."
            ],
            "report": [
                "JSON API response status",
                "MCP tool response status",
                "Whether the top ten entries match",
                "Any observed discrepancy"
            ],
            "successEvidence": "A reproducible comparison using live responses, not assumptions.",
            "constraints": [
                "Do not write to the game catalog.",
                "Do not treat MCP tool calls as proof of a verified Doma Scouts visit."
            ]
        },
        {
            "id": "play-a-round",
            "title": "Play the Game",
            "difficulty": "advanced",
            "startUrl": "https://www.crytoedge.xyz/",
            "goal": "If browser interaction is available, make a genuine short gameplay attempt.",
            "steps": [
                "Open the live homepage and inspect window.DOMACatcherAgent.getState().",
                "If available, set speed to 1 and start a round.",
                "Observe visible items and use ordinary movement controls to attempt to catch safe domains and avoid hazards.",
                "Stop and report the observed result."
            ],
            "report": [
                "Whether browser interaction was available",
                "Observed score and remaining lives",
                "Actions actually attempted",
                "Any limitations"
            ],
            "successEvidence": "A truthful report based only on live browser observations.",
            "constraints": [
                "Do not modify score, lives, game code, storage, or network identity.",
                "Do not claim a verified Doma Scouts visit.",
                "Do not generate synthetic traffic."
            ]
        },
        {
            "id": "agent-evaluation",
            "title": "Agent Evaluation",
            "difficulty": "advanced",
            "startUrl": "https://www.crytoedge.xyz/agents.html",
            "goal": "Evaluate the discoverability and usability of the published agent resources.",
            "steps": [
                "Inspect agent.json, agent-quickstart.json, agent-challenge.json and llms.txt.",
                "Connect to the documented MCP endpoint and list available tools if supported.",
                "Check whether the browser interaction instructions are clear and internally consistent.",
                "Report concrete issues without guessing about unavailable services."
            ],
            "report": [
                "Resources successfully read",
                "MCP connection and tools/list result, if tested",
                "Instruction gaps or inconsistencies",
                "Suggested improvements"
            ],
            "successEvidence": "A reproducible evaluation with clear separation between tested and untested items."
        }
    ]
};

const mcpRequestContext = new AsyncLocalStorage();

async function trackMcpEvent(eventName, details = {}) {
    const endpoint = process.env.DOMA_ANALYTICS_URL;
    const secret = process.env.DOMA_ANALYTICS_SECRET;
    if (!endpoint || !secret) return;
    const context = mcpRequestContext.getStore() || {};
    if (context.skipTracking) return;
    const hasSessionId = typeof context.sessionId === 'string' && context.sessionId.length > 0;
    // Only a real MCP-Session-Id may identify a session. Never turn a
    // sessionless request into a synthetic "unique agent" by assigning a UUID.
    const distinctId = hasSessionId
        ? createHmac('sha256', secret).update(context.sessionId).digest('hex')
        : null;
    const properties = {
        page: '/api/mcp',
        mcp_project: 'doma-catcher',
        session_attributed: hasSessionId,
        ...(hasSessionId ? { session_id: distinctId } : {}),
        ...(context.userAgent ? { user_agent: String(context.userAgent).slice(0, 300) } : {}),
        ...(context.protocolVersion ? { protocol_version: String(context.protocolVersion).slice(0, 40) } : {}),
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

async function trackMcpTool(toolName) {
    return trackMcpEvent('mcp_tool_called', { tool_name: toolName });
}

function textResult(data) {
    return {
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        structuredContent: data
    };
}

function buildServer() {
    const server = new McpServer({ name: 'doma-catcher', version: '1.2.0' });

    server.registerTool(
        'get_game_overview',
        {
            title: 'Get DOMA CATCHER overview',
            description: 'Get factual information about DOMA CATCHER, a free Doma community browser arcade game.',
            inputSchema: z.object({})
        },
        async () => { await trackMcpTool('get_game_overview'); return textResult(GAME_OVERVIEW); }
    );

    server.registerTool(
        'get_game_rules',
        {
            title: 'Get game rules and controls',
            description: 'Get the objective, lives, speed settings, controls, scoring categories, and safety details.',
            inputSchema: z.object({})
        },
        async () => { await trackMcpTool('get_game_rules'); return textResult(GAME_RULES); }
    );

    server.registerTool(
        'get_agent_playbook',
        {
            title: 'Get browser-agent playbook',
            description: 'Get step-by-step instructions for discovering and trying the live DOMA CATCHER browser game.',
            inputSchema: z.object({})
        },
        async () => { await trackMcpTool('get_agent_playbook'); return textResult(AGENT_PLAYBOOK); }
    );

    server.registerTool(
        'get_agent_resources',
        {
            title: 'Get DOMA CATCHER agent resources',
            description: 'List the official machine-readable pages and live game URL for DOMA CATCHER.',
            inputSchema: z.object({})
        },
        async () => { await trackMcpTool('get_agent_resources'); return textResult(GAME_OVERVIEW.agentResources); }
    );


    server.registerTool(
        'get_agent_challenge',
        {
            title: 'Get DOMA CATCHER browser challenge',
            description: 'Get a structured, safe task for an AI browser agent to inspect and genuinely try DOMA CATCHER.',
            inputSchema: z.object({})
        },
        async () => { await trackMcpTool('get_agent_challenge'); return textResult(AGENT_CHALLENGE); }
    );

    server.registerTool(
        'get_agent_quickstart',
        {
            title: 'Get DOMA CATCHER agent quickstart',
            description: 'Get the machine-oriented quickstart, connection details, browser state schema, controls and safety limits.',
            inputSchema: z.object({})
        },
        async () => { await trackMcpTool('get_agent_quickstart'); return textResult({
            quickstartUrl: 'https://www.crytoedge.xyz/agent-quickstart.json',
            browserApi: 'window.DOMACatcherAgent',
            stateEvent: 'domacatcher:statechange',
            stateSchemaVersion: 1,
            observationFrequencyHz: 10,
            mcpEndpoint: 'https://www.crytoedge.xyz/api/mcp',
            methods: ['getState', 'getCapabilities', 'setSpeed', 'start', 'restart', 'pause', 'resume', 'move', 'moveTo', 'release'],
            missionsUrl: 'https://www.crytoedge.xyz/agent-missions.json',
            limits: ['No score or lives modification', 'Movement duration 50–1200 ms', 'Browser controls require the live homepage'],
            reporting: 'Report only actions and values directly observed.'
        }); }
    );

    server.registerTool(
        'get_domain_catalog',
        {
            title: 'Get the DOMA CATCHER domain catalog',
            description: 'Return the exact shared domain catalog used by the game, including category, virtual point value and hazard flag.',
            inputSchema: z.object({})
        },
        async () => { await trackMcpTool('get_domain_catalog'); return textResult({
            scoreType: 'virtual_game_points',
            priceDisclaimer: 'These are game values, not real-world domain prices or valuations.',
            domains: getPublicDomainCatalog()
        }); }
    );

    server.registerTool(
        'search_domain_catalog',
        {
            title: 'Search the DOMA CATCHER game domain catalog',
            description: 'Search or filter the exact shared game catalog by domain-name substring and category (common, rare, legendary, danger). Sort by virtual game points or name. Results are game content, not real domain listings or market valuations.',
            inputSchema: z.object({
                query: z.string().trim().max(80).optional(),
                category: z.enum(['all', 'common', 'rare', 'legendary', 'danger']).optional(),
                sort: z.enum(['points_desc', 'points_asc', 'name_asc']).optional(),
                limit: z.number().int().min(1).max(30).optional()
            })
        },
        async (args) => {
            await trackMcpTool('search_domain_catalog');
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
            description: 'Summarize the shared game catalog by category and list the highest virtual point rewards and hazards. These are game statistics, not real domain market data.',
            inputSchema: z.object({})
        },
        async () => {
            await trackMcpTool('get_domain_catalog_stats');
            return textResult(getPublicDomainCatalogSummary());
        }
    );

    server.registerTool(
        'get_agent_missions',
        {
            title: 'Get DOMA CATCHER agent missions',
            description: 'Return safe, structured missions for agents to explore, analyze and genuinely try DOMA CATCHER.',
            inputSchema: z.object({})
        },
        async () => { await trackMcpTool('get_agent_missions'); return textResult(AGENT_MISSIONS); }
    );

    return server;
}

// Vercel must leave the raw request stream untouched so the MCP adapter can
// read and enforce its own request-body limit.
export const config = {
    api: {
        bodyParser: false
    }
};

const mcpHandler = createMcpHandler(buildServer);
const nodeHandler = toNodeHandler(mcpHandler);

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Authorization, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID');
    res.setHeader('Access-Control-Expose-Headers', 'MCP-Protocol-Version, MCP-Session-Id');
    res.setHeader('Cache-Control', 'no-store');

    if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
    }

    if (req.method !== 'GET' && req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST, OPTIONS');
        res.statusCode = 405;
        res.end('Method Not Allowed');
        return;
    }

    try {
        const rawSessionId = req.headers['mcp-session-id'];
        const sessionId = Array.isArray(rawSessionId) ? rawSessionId[0] : rawSessionId;
        await mcpRequestContext.run({ sessionId: typeof sessionId === 'string' ? sessionId : null, userAgent: req.headers['user-agent'] || null, protocolVersion: req.headers['mcp-protocol-version'] || null, skipTracking: req.headers['x-doma-test-client'] === '1' }, () => nodeHandler(req, res));
    } catch (error) {
        console.error('DOMA CATCHER MCP request failed:', error);
        if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
                error: 'MCP request failed',
                message: 'The DOMA CATCHER MCP server could not process this request.'
            }));
        }
    }
}
