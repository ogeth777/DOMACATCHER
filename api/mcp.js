import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import * as z from 'zod/v4';
import { AsyncLocalStorage } from 'node:async_hooks';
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
        toolCount: 18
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
        client_class: hasSessionId ? 'mcp_session_attributed' : 'mcp_unattributed',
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
    const server = new McpServer({ name: 'doma-catcher', version: '1.7.0' });

    server.registerTool(
        'get_game_overview',
        {
            title: 'Get DOMA CATCHER overview',
            description: 'Return a concise project fact sheet: what DOMA CATCHER is, its scope, public features and canonical links. Use for basic project identity; use get_game_rules for gameplay mechanics.',
            inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
        async () => { await trackMcpTool('get_game_overview'); return textResult(GAME_OVERVIEW); }
    );

    server.registerTool(
        'get_game_rules',
        {
            title: 'Get game rules and controls',
            description: 'Return gameplay mechanics only: objective, lives, speed, controls, scoring, hazards and safety rules. Use when explaining how to play, not for discovery links or agent task definitions.',
            inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
        async () => { await trackMcpTool('get_game_rules'); return textResult(GAME_RULES); }
    );

    server.registerTool(
        'get_agent_playbook',
        {
            title: 'Get browser-agent playbook',
            description: 'Return the complete procedural browser workflow for a browser-capable agent: open the homepage, inspect controls and state, start a round, act, then report observations. Use when the agent needs step-by-step operating instructions.',
            inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
        async () => { await trackMcpTool('get_agent_playbook'); return textResult(AGENT_PLAYBOOK); }
    );

    server.registerTool(
        'get_agent_resources',
        {
            title: 'Get DOMA CATCHER agent resources',
            description: 'Return the canonical URL directory for machine-readable manifests, REST APIs, Skill files, the browser game, game catalog and MCP endpoint. Use to locate resources, not to read gameplay instructions.',
            inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
        async () => { await trackMcpTool('get_agent_resources'); return textResult(GAME_OVERVIEW.agentResources); }
    );


    server.registerTool(
        'get_agent_challenge',
        {
            title: 'Get DOMA CATCHER browser challenge',
            description: 'Return the current UTC-rotating daily browser challenge, including task selection, focus-domain derivation, browser controls, truthful reporting, and the return workflow. Fetch this tool again on a new UTC day rather than reusing a previous challenge.',
            inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
        async () => { await trackMcpTool('get_agent_challenge'); return textResult(AGENT_CHALLENGE); }
    );

    server.registerTool(
        'get_agent_quickstart',
        {
            title: 'Get DOMA CATCHER agent quickstart',
            description: 'Return a compact machine-oriented integration reference: MCP endpoint, browser JavaScript API methods, state-event schema and version, control limits and safety boundaries. Use for client setup, not mission selection.',
            inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
        async () => { await trackMcpTool('get_agent_quickstart'); return textResult({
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
            description: 'Return the exact shared domain catalog used by the game, including category, virtual point value and hazard flag.',
            inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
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
            }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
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
            inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    },
        async () => {
            await trackMcpTool('get_domain_catalog_stats');
            return textResult(getPublicDomainCatalogSummary());
        }
    );

    server.registerTool(
        'get_agent_missions',
        {
            title: 'Get agent mission workflows',
            description: 'Return the four read-only agent mission workflows with their objectives, steps and success criteria. Use to understand the recommended read-only research tasks; completing a mission is self-reported evidence, not a verified visit.',
            inputSchema: z.object({}),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false
            }
        },
        async () => { await trackMcpTool('get_agent_missions'); return textResult(getAgentMissions()); }
    );

    server.registerTool(
        'list_knowledge_categories',
        {
            title: 'List Knowledge Vault categories',
            description: 'Return the Knowledge Vault topic categories with article counts and the total article inventory. Use before searching the Knowledge Vault to learn available topics.',
            inputSchema: z.object({}),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false
            }
        },
        async () => { await trackMcpTool('list_knowledge_categories'); return textResult(listKnowledgeCategories()); }
    );

    server.registerTool(
        'search_knowledge',
        {
            title: 'Search the Knowledge Vault',
            description: 'Search Knowledge Vault articles by free-text query and optional topic category. Returns matching article summaries with metadata. Use for concept research; returned text is educational reference, not legal, financial or security advice.',
            inputSchema: z.object({
                query: z.string().max(120).optional().default(''),
                category: z.enum(['all', 'ai-agent-systems', 'web-apis-data', 'domains-and-infrastructure', 'web3-fundamentals', 'security-and-privacy', 'cloud-and-devtools']).optional().default('all'),
                limit: z.number().int().min(1).max(20).optional().default(10)
            }),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false
            }
        },
        async (args) => { await trackMcpTool('search_knowledge'); return textResult(searchKnowledge(args)); }
    );

    server.registerTool(
        'get_knowledge_article',
        {
            title: 'Get a Knowledge Vault article',
            description: 'Return a single Knowledge Vault article by its stable id, including its sections and primary source links. Use after search_knowledge or list_knowledge_categories to read a specific article in full.',
            inputSchema: z.object({
                id: z.string().min(1).max(80).describe('Stable article id, e.g. mcp-architecture')
            }),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false
            }
        },
        async (args) => {
            await trackMcpTool('get_knowledge_article');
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
            description: 'Query public DNS-over-HTTPS for a domain and requested record types. Returns resolver observations with provenance and limitations. DNS answers are not proof of ownership, availability or safety.',
            inputSchema: z.object({
                domain: z.string().min(1).max(253).describe('A hostname such as example.com. No URL, path, port or credentials.'),
                recordTypes: z.array(z.enum(['A', 'AAAA', 'CAA', 'CNAME', 'MX', 'NS', 'SOA', 'SRV', 'TXT', 'HTTPS', 'SVCB'])).min(1).max(5).optional().default(['A'])
            }),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: true
            }
        },
        async (args) => {
            await trackMcpTool('lookup_domain_dns');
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
            description: 'Query the authoritative RDAP service for a domain registration record. Returns found status, statuses, nameservers and DNSSEC indication. RDAP is registry reference data, not proof of ownership or availability.',
            inputSchema: z.object({
                domain: z.string().min(1).max(253).describe('A hostname such as example.com. No URL, path, port or credentials.')
            }),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: true
            }
        },
        async (args) => {
            await trackMcpTool('lookup_domain_rdap');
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
            description: 'Combine a public DNS lookup and an RDAP registration lookup into one evidence snapshot for a domain. Use for a single combined technical reference; this is not proof of ownership, availability or safety.',
            inputSchema: z.object({
                domain: z.string().min(1).max(253).describe('A hostname such as example.com. No URL, path, port or credentials.'),
                recordTypes: z.array(z.enum(['A', 'AAAA', 'CAA', 'CNAME', 'MX', 'NS', 'SOA', 'SRV', 'TXT', 'HTTPS', 'SVCB'])).min(1).max(5).optional().default(['A'])
            }),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: true
            }
        },
        async (args) => {
            await trackMcpTool('get_domain_snapshot');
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
            description: 'Review public DNS security records (MX, SPF, DMARC, CAA, DS, MTA-STS, TLS reporting) for a domain and return findings with evidence and limitations. This is a DNS evidence review, not a penetration test or guarantee of safety.',
            inputSchema: z.object({
                domain: z.string().min(1).max(253).describe('A hostname such as example.com. No URL, path, port or credentials.')
            }),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: true
            }
        },
        async (args) => {
            await trackMcpTool('audit_domain_dns_security');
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
            description: 'Run stateless repeat monitoring for one to five domains. Compares the current DNS/RDAP snapshot against a provided baseline and returns a reusable baseline for the next run. Never invents history that was not provided.',
            inputSchema: z.object({
                domains: z.array(z.string().min(1).max(253)).min(1).max(5).describe('One to five hostnames, e.g. example.com.'),
                baseline: z.array(z.object({
                    domain: z.string().min(1).max(253),
                    snapshot: z.object({}).passthrough()
                })).optional().default([]),
                recordTypes: z.array(z.enum(['A', 'AAAA', 'MX', 'NS', 'TXT'])).min(1).max(5).optional().default(['A', 'AAAA', 'MX', 'NS', 'TXT']),
                includeSecurityAudit: z.boolean().optional().default(false)
            }),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: true
            }
        },
        async (args) => {
            await trackMcpTool('monitor_domain_changes');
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

const mcpHandler = createMcpHandler(buildServer);
// Keep MCP protocol requests on this protocol-aware handler; page-level edge rules
// must not rewrite initialize, tools/list, or JSON-RPC responses.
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
        res.setHeader('Content-Type', 'application/json');
        res.statusCode = 405;
        res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null }));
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
