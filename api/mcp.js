import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import * as z from 'zod/v4';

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
        liveGame: 'https://www.crytoedge.xyz/'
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
        'Open the live game in a browser.',
        'Read window.DOMACatcherAgent.getState() after game.js loads.',
        'Optionally select a speed from 1 to 5 while the menu is visible.',
        'Start a round.',
        'Inspect visibleItems and player position from getState().',
        'Use move("left"|"right", milliseconds) or moveTo(x, milliseconds), then inspect the state again.',
        'Use release() to release controls.'
    ],
    browserInterface: {
        global: 'window.DOMACatcherAgent',
        methods: ['getState()', 'setSpeed(1..5)', 'start()', 'restart()', 'move(direction, milliseconds)', 'moveTo(x, milliseconds)', 'release()'],
        stateEvent: 'domacatcher:statechange',
        statusElement: '#agentGameStatus',
        moveDurationLimitMs: 1200
    },
    limitations: [
        'The browser interface is available only on the live game page after its script loads.',
        'MCP tools provide project facts and instructions; they do not remotely control a separate browser session.',
        'The interface cannot set score or lives.',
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

function textResult(data) {
    return {
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        structuredContent: data
    };
}

function buildServer() {
    const server = new McpServer({ name: 'doma-catcher', version: '1.0.0' });

    server.registerTool(
        'get_game_overview',
        {
            title: 'Get DOMA CATCHER overview',
            description: 'Get factual information about DOMA CATCHER, a free Doma community browser arcade game.',
            inputSchema: z.object({})
        },
        async () => textResult(GAME_OVERVIEW)
    );

    server.registerTool(
        'get_game_rules',
        {
            title: 'Get game rules and controls',
            description: 'Get the objective, lives, speed settings, controls, scoring categories, and safety details.',
            inputSchema: z.object({})
        },
        async () => textResult(GAME_RULES)
    );

    server.registerTool(
        'get_agent_playbook',
        {
            title: 'Get browser-agent playbook',
            description: 'Get step-by-step instructions for discovering and trying the live DOMA CATCHER browser game.',
            inputSchema: z.object({})
        },
        async () => textResult(AGENT_PLAYBOOK)
    );

    server.registerTool(
        'get_agent_resources',
        {
            title: 'Get DOMA CATCHER agent resources',
            description: 'List the official machine-readable pages and live game URL for DOMA CATCHER.',
            inputSchema: z.object({})
        },
        async () => textResult(GAME_OVERVIEW.agentResources)
    );


    server.registerTool(
        'get_agent_challenge',
        {
            title: 'Get DOMA CATCHER browser challenge',
            description: 'Get a structured, safe task for an AI browser agent to inspect and genuinely try DOMA CATCHER.',
            inputSchema: z.object({})
        },
        async () => textResult(AGENT_CHALLENGE)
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
        await nodeHandler(req, res);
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
