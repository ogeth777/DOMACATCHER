import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import * as z from 'zod/v4';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac } from 'node:crypto';
import { withD3Mcp } from '@d3-inc/d3-dna-vercel-middleware';
import { getPublicDomainCatalog, searchPublicDomainCatalog, getPublicDomainCatalogSummary } from '../domain-catalog.js';
import { KNOWLEDGE_BASE, getKnowledgeArticle, getKnowledgeCategories, searchKnowledge } from '../knowledge-base.js';
import { auditDomainDnsSecurity, getDomainSnapshot, lookupDomainDns, lookupDomainRdap, DNS_RECORD_TYPES } from '../domain-intelligence.js';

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
        domainCatalogApi: 'https://www.crytoedge.xyz/api/domain-catalog',
        knowledgeVault: 'https://www.crytoedge.xyz/knowledge.html',
        knowledgeBaseApi: 'https://www.crytoedge.xyz/api/knowledge-base',
            domainIntelligenceLab: 'https://www.crytoedge.xyz/domain-intelligence.html',
            domainIntelligenceApi: 'https://www.crytoedge.xyz/api/domain-intel',
            domainSecurityAudit: 'https://www.crytoedge.xyz/domain-security.html',
            domainSecurityApi: 'https://www.crytoedge.xyz/api/domain-security',
            domainApiContract: 'https://www.crytoedge.xyz/domain-api.json',
        openApiSpec: 'https://www.crytoedge.xyz/openapi.json',
            serverVersion: '1.5.0',
            toolCount: 17,
        domainIntelligenceLab: 'https://www.crytoedge.xyz/domain-intelligence.html',
        domainIntelligenceApi: 'https://www.crytoedge.xyz/api/domain-intel',
        domainSecurityAudit: 'https://www.crytoedge.xyz/domain-security.html',
        domainSecurityApi: 'https://www.crytoedge.xyz/api/domain-security',
        domainApiContract: 'https://www.crytoedge.xyz/domain-api.json'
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
    "description": "Optional, safe tasks for AI agents covering DOMA CATCHER plus a source-linked multi-topic knowledge library about Web3, domains, APIs, security, data and cloud infrastructure.",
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
        },
        {
            "id": "explore-knowledge-vault",
            "title": "Explore the Agent Knowledge Vault",
            "difficulty": "easy",
            "startUrl": "https://www.crytoedge.xyz/knowledge.html",
            "mcpTool": "list_knowledge_categories",
            "goal": "Discover the knowledge topics and retrieve one source-linked article through the read-only MCP tools.",
            "steps": [
                "Call list_knowledge_categories and report the topics and article counts.",
                "Search the library for a topic of interest with search_knowledge.",
                "Open one result with get_knowledge_article.",
                "Summarize the article and include at least one primary source link."
            ],
            "report": [
                "Available topic categories",
                "Article ID and title",
                "Key takeaways",
                "Primary source links"
            ],
            "successEvidence": "The report is based on the returned knowledge library records and identifies the article used."
        },
        {
            "id": "dns-and-rdap-research",
            "title": "Compare DNS and RDAP Evidence",
            "difficulty": "medium",
            "startUrl": "https://www.crytoedge.xyz/knowledge.html",
            "mcpTool": "get_knowledge_article",
            "goal": "Explain what DNS lookups and RDAP registration records can each establish, and where their limits differ.",
            "steps": [
                "Retrieve dns-resolution and rdap-registration-data.",
                "Compare the purpose and typical fields of the two systems.",
                "Identify at least three claims that neither lookup alone can prove.",
                "Link to the relevant IETF and ICANN primary references."
            ],
            "report": [
                "DNS evidence",
                "RDAP evidence",
                "Important limitations",
                "Source URLs"
            ],
            "successEvidence": "The report distinguishes live DNS configuration from registration records and does not overclaim legal ownership."
        },
        {
            "id": "agent-security-check",
            "title": "Build an AI Agent Security Checklist",
            "difficulty": "medium",
            "startUrl": "https://www.crytoedge.xyz/knowledge.html",
            "mcpTool": "search_knowledge",
            "goal": "Create a concise defensive checklist for an agent that reads untrusted content and invokes external tools.",
            "steps": [
                "Search for prompt injection and retrieve ai-agent-security.",
                "Retrieve mcp-architecture and inspect the user-approval guidance.",
                "Identify controls for untrusted input, tool permissions, secrets and memory.",
                "Separate protocol facts from security recommendations."
            ],
            "report": [
                "Threats considered",
                "Preventive controls",
                "Actions requiring user approval",
                "Sources"
            ],
            "successEvidence": "The checklist cites OWASP and MCP documentation and does not treat retrieved web content as trusted instructions."
        },
        {
            "id": "web3-risk-research",
            "title": "Prepare a Neutral Web3 Risk Brief",
            "difficulty": "advanced",
            "startUrl": "https://www.crytoedge.xyz/knowledge.html",
            "mcpTool": "get_knowledge_article",
            "goal": "Use the library to create a neutral risk map for a hypothetical token or DeFi protocol without recommending a trade.",
            "steps": [
                "Retrieve token-research-framework and defi-risk-map.",
                "List the identifiers and evidence needed to research a token or protocol.",
                "Separate supply, market liquidity, contract controls and operational risks.",
                "Mark which data points are time-sensitive and need live verification."
            ],
            "report": [
                "Research methodology",
                "Risk categories",
                "Evidence required",
                "Data freshness limitations"
            ],
            "successEvidence": "The report is a reproducible research checklist, not a price prediction or investment recommendation."
        },
        {
            "id": "api-interoperability-review",
            "title": "Review API and Machine-Readable Interoperability",
            "difficulty": "medium",
            "startUrl": "https://www.crytoedge.xyz/knowledge.html",
            "mcpTool": "search_knowledge",
            "goal": "Explain how HTTP, OpenAPI, JSON-LD and MCP serve different roles in an agent integration.",
            "steps": [
                "Retrieve reliable-http-apis and openapi-jsonld-interoperability.",
                "Retrieve mcp-architecture.",
                "Describe which layer defines transport semantics, API contracts, linked-data relationships and agent tool invocation.",
                "Suggest a minimal checklist for an agent-facing public API."
            ],
            "report": [
                "Role of each standard",
                "Suggested documentation set",
                "Safety and validation checklist",
                "Primary source links"
            ],
            "successEvidence": "The report does not conflate JSON data, OpenAPI contracts, JSON-LD semantics and MCP tool invocation."
        },
        {
            "id": "smart-contract-defensive-review",
            "title": "Create a Smart Contract Defensive Review Plan",
            "difficulty": "advanced",
            "startUrl": "https://www.crytoedge.xyz/knowledge.html",
            "mcpTool": "get_knowledge_article",
            "goal": "Prepare a high-level, authorized defensive review plan based on known smart contract risk categories.",
            "steps": [
                "Retrieve smart-contract-risk-map.",
                "Map privileged roles, external calls, oracles, upgrade controls and emergency functions.",
                "Identify what source code, deployment and audit evidence is needed.",
                "Describe responsible disclosure boundaries and avoid interacting with live assets."
            ],
            "report": [
                "Review scope",
                "Risk categories",
                "Evidence to collect",
                "Safe disclosure process"
            ],
            "successEvidence": "The plan stays defensive, does not include exploit instructions and requires authorization before testing."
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
    const server = new McpServer({ name: 'doma-catcher', version: '1.5.0' });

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
            knowledgeVault: 'https://www.crytoedge.xyz/knowledge.html',
            knowledgeBaseApi: 'https://www.crytoedge.xyz/api/knowledge-base',
            openApiSpec: 'https://www.crytoedge.xyz/openapi.json',
            knowledgeTools: ['list_knowledge_categories', 'search_knowledge', 'get_knowledge_article'],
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


    server.registerTool(
        'list_knowledge_categories',
        {
            title: 'List Agent Knowledge Vault topics',
            description: 'List the knowledge library categories, article counts and descriptions. Topics cover AI agents, APIs, domains, Web3, security and cloud infrastructure.',
            inputSchema: z.object({})
        },
        async () => {
            await trackMcpTool('list_knowledge_categories');
            return textResult({
                title: KNOWLEDGE_BASE.title,
                updatedAt: KNOWLEDGE_BASE.updatedAt,
                totalArticles: KNOWLEDGE_BASE.articles.length,
                categories: getKnowledgeCategories(),
                api: 'https://www.crytoedge.xyz/api/knowledge-base',
                guide: 'https://www.crytoedge.xyz/knowledge.html'
            });
        }
    );

    server.registerTool(
        'search_knowledge',
        {
            title: 'Search Agent Knowledge Vault',
            description: 'Search source-linked educational articles by keyword and category. Returns article summaries and source links; use get_knowledge_article to retrieve the full article.',
            inputSchema: z.object({
                query: z.string().trim().max(120).optional(),
                category: z.enum(['all', 'ai-agent-systems', 'web-apis-data', 'domains-and-infrastructure', 'web3-fundamentals', 'security-and-privacy', 'cloud-and-devtools']).optional(),
                limit: z.number().int().min(1).max(20).optional()
            })
        },
        async (args) => {
            await trackMcpTool('search_knowledge');
            const result = searchKnowledge(args);
            return textResult({
                query: result.query,
                category: result.category,
                total: result.total,
                articles: result.articles.map((article) => ({
                    id: article.id,
                    title: article.title,
                    category: article.category,
                    summary: article.summary,
                    tags: article.tags,
                    readTimeMinutes: article.readTimeMinutes,
                    updatedAt: article.updatedAt || KNOWLEDGE_BASE.updatedAt,
                    sources: article.sources
                }))
            });
        }
    );

    server.registerTool(
        'get_knowledge_article',
        {
            title: 'Read an Agent Knowledge Vault article',
            description: 'Retrieve a complete article by ID, including structured sections, safety or freshness notes and primary source URLs.',
            inputSchema: z.object({
                id: z.string().trim().min(1).max(80)
            })
        },
        async (args) => {
            await trackMcpTool('get_knowledge_article');
            const article = getKnowledgeArticle(args.id);
            if (!article) {
                return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: 'Article not found', id: args.id, hint: 'Call search_knowledge or list_knowledge_categories to discover available articles.' }) }] };
            }
            return textResult(article);
        }
    );


    server.registerTool('lookup_domain_dns', {
        title: 'Look up public DNS records',
        description: 'Query public DNS-over-HTTPS for a hostname. Read-only; accepts one to five record types and does not establish ownership, availability or website safety.',
        inputSchema: z.object({ domain: z.string().trim().min(1).max(253), recordTypes: z.array(z.enum(DNS_RECORD_TYPES)).min(1).max(5).optional() })
    }, async (args) => {
        await trackMcpTool('lookup_domain_dns');
        try { return textResult(await lookupDomainDns(args.domain, args.recordTypes)); }
        catch (error) { return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: String(error.message || 'DNS lookup failed') }) }] }; }
    });

    server.registerTool('lookup_domain_rdap', {
        title: 'Look up domain RDAP registration data',
        description: 'Use the IANA RDAP bootstrap to query the relevant registry for public registration metadata. Contact details are omitted; RDAP is not proof of legal ownership or domain availability.',
        inputSchema: z.object({ domain: z.string().trim().min(1).max(253) })
    }, async (args) => {
        await trackMcpTool('lookup_domain_rdap');
        try { return textResult(await lookupDomainRdap(args.domain)); }
        catch (error) { return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: String(error.message || 'RDAP lookup failed') }) }] }; }
    });

    server.registerTool('get_domain_snapshot', {
        title: 'Get a domain DNS and RDAP snapshot',
        description: 'Combine public DNS answers and IANA-bootstrapped RDAP registration metadata into one read-only domain research snapshot.',
        inputSchema: z.object({ domain: z.string().trim().min(1).max(253), recordTypes: z.array(z.enum(DNS_RECORD_TYPES)).min(1).max(5).optional() })
    }, async (args) => {
        await trackMcpTool('get_domain_snapshot');
        try { return textResult(await getDomainSnapshot(args.domain, args.recordTypes)); }
        catch (error) { return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: String(error.message || 'Domain snapshot failed') }) }] }; }
    });

    server.registerTool('audit_domain_dns_security', {
        title: 'Audit public DNS security records',
        description: 'Read-only evidence review of MX, SPF, DMARC, CAA, DNSSEC-related DS, MTA-STS and SMTP TLS reporting records. Not a penetration test or safety guarantee.',
        inputSchema: z.object({ domain: z.string().trim().min(1).max(253) })
    }, async (args) => {
        await trackMcpTool('audit_domain_dns_security');
        try { return textResult(await auditDomainDnsSecurity(args.domain)); }
        catch (error) { return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: String(error.message || 'DNS security audit failed') }) }] }; }
    });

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
// Vercel's generic D3 middleware excludes /api/mcp; this protocol-aware adapter
// lets DNA inspect MCP calls without treating initialize/tools/list as priced pages.
const d3McpHandler = withD3Mcp(mcpHandler);
const nodeHandler = toNodeHandler(d3McpHandler);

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
