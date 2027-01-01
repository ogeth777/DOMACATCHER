import assert from 'node:assert/strict';
import http from 'node:http';

// Real Streamable HTTP client compatibility checks against the actual exported
// request handlers. This exercises the same transport path a standard MCP client
// uses (initialize -> notifications/initialized -> tools/list -> tools/call).

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05', '2024-10-07'];

function startServer(handler) {
  const server = http.createServer((req, res) => {
    try {
      const result = handler(req, res);
      if (result && typeof result.then === 'function') result.catch((error) => {
        if (!res.headersSent) {
          res.writeHead(500, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: String(error?.message || error) }));
        }
      });
    } catch (error) {
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: String(error?.message || error) }));
      }
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function rpc(port, method, params = {}, id = 1, headers = {}) {
  const res = await fetch(`http://127.0.0.1:${port}/`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-03-26',
      ...headers
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params })
  });
  const text = await res.text();
  if (!res.ok) return { httpStatus: res.status, text };
  if (text.trim().startsWith('event:') || text.trim().startsWith('data:')) {
    const dataLine = text.split('\n').find((line) => line.startsWith('data:'));
    if (!dataLine) return { httpStatus: res.status, text };
    return { httpStatus: res.status, message: JSON.parse(dataLine.slice(5).trim()) };
  }
  try { return { httpStatus: res.status, message: JSON.parse(text) }; }
  catch { return { httpStatus: res.status, text }; }
}

async function notification(port, method, params = {}) {
  const res = await fetch(`http://127.0.0.1:${port}/`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-03-26'
    },
    body: JSON.stringify({ jsonrpc: '2.0', method, params })
  });
  await res.text();
  return res.status;
}

async function runSuite(name, handler, expectedTools, env = {}, exampleArguments = {}) {
  const previous = {};
  for (const [key, value] of Object.entries(env)) {
    previous[key] = process.env[key];
    process.env[key] = value;
  }
  const { server, port } = await startServer(handler);
  try {
    // 1. initialize negotiates every protocol version the SDK supports.
    for (const version of SUPPORTED_PROTOCOL_VERSIONS) {
      const init = await rpc(port, 'initialize', {
        protocolVersion: version,
        capabilities: {},
        clientInfo: { name: 'compat-test', version: '1.0.0' }
      });
      assert.equal(init.httpStatus, 200, `${name}: initialize must return HTTP 200`);
      const result = init.message?.result;
      assert.ok(result?.serverInfo?.name, `${name}: initialize must return serverInfo for ${version}`);
      assert.ok(SUPPORTED_PROTOCOL_VERSIONS.includes(result?.protocolVersion), `${name}: negotiated protocolVersion must be supported (${result?.protocolVersion})`);
      assert.equal(typeof result?.capabilities, 'object', `${name}: initialize must declare capabilities`);
    }

    // 2. initialized notification is accepted without a JSON-RPC response body.
    assert.equal(await notification(port, 'notifications/initialized'), 202, `${name}: initialized notification must be accepted`);

    // 3. tools/list returns the full advertised inventory with JSON schemas.
    const list = await rpc(port, 'tools/list', {}, 2);
    const tools = list.message?.result?.tools || [];
    assert.equal(tools.length, expectedTools.length, `${name}: tools/list must return ${expectedTools.length} tools`);
    const names = tools.map((tool) => tool.name).sort();
    assert.deepEqual(names, [...expectedTools].sort(), `${name}: tools/list names must match the advertised inventory`);
    for (const tool of tools) {
      assert.ok(tool.description && tool.description.length > 0, `${name}: ${tool.name} must have a description`);
      assert.ok(tool.inputSchema && typeof tool.inputSchema === 'object', `${name}: ${tool.name} must expose a JSON Schema inputSchema`);
      assert.equal(tool.inputSchema.type, 'object', `${name}: ${tool.name} inputSchema must be an object`);
      // Every published tool must declare read-only annotations.
      assert.equal(tool.annotations?.readOnlyHint, true, `${name}: ${tool.name} must be marked read-only`);
    }

    // 4. ping is supported.
    const ping = await rpc(port, 'ping', {}, 3);
    assert.equal(ping.httpStatus, 200, `${name}: ping must be supported`);

    // 5. Unknown method returns the JSON-RPC method-not-found error.
    const unknown = await rpc(port, 'no_such_method', {}, 4);
    assert.equal(unknown.message?.error?.code, -32601, `${name}: unknown method must return -32601`);

    // 6. A read-only tool call returns real structured content.
    const call = await rpc(port, 'tools/call', { name: expectedTools[0], arguments: exampleArguments }, 5);
    assert.equal(call.httpStatus, 200, `${name}: tools/call must return HTTP 200`);
    assert.notEqual(call.message?.result?.isError, true, `${name}: ${expectedTools[0]} must not return a tool error (got ${JSON.stringify(call.message?.result?.content?.[0]?.text || call.message)?.slice(0, 300)})`);
    assert.ok(Array.isArray(call.message?.result?.content), `${name}: tools/call must return content blocks`);

    // 6b. Calling an unknown tool returns a proper JSON-RPC tool error, not a crash.
    const unknownTool = await rpc(port, 'tools/call', { name: 'no_such_tool', arguments: {} }, 7);
    assert.equal(unknownTool.httpStatus, 200, `${name}: unknown tool call must return HTTP 200`);
    const unknownToolError = unknownTool.message?.error?.code ?? (unknownTool.message?.result?.isError === true ? -32602 : undefined);
    assert.equal(unknownToolError, -32602, `${name}: unknown tool call must return a -32602 tool error (got ${JSON.stringify(unknownTool.message)?.slice(0, 200)})`);

    // 6c. Invalid arguments are handled gracefully: a proper JSON-RPC error or
    // a valid result, never an HTTP 500 crash.
    const badArgs = await rpc(port, 'tools/call', { name: expectedTools[0], arguments: { __invalid: true } }, 8);
    assert.equal(badArgs.httpStatus, 200, `${name}: invalid-argument tool call must return HTTP 200`);
    const badArgsOk = badArgs.message?.error?.code === -32602 || badArgs.message?.result?.isError === true || Array.isArray(badArgs.message?.result?.content);
    assert.ok(badArgsOk, `${name}: invalid arguments must be handled gracefully (got ${JSON.stringify(badArgs.message)?.slice(0, 200)})`);

    // 7. HTTP method handling: GET is allowed, unsupported verbs are rejected.
    const getRes = await fetch(`http://127.0.0.1:${port}/`, { method: 'GET' });
    await getRes.text();
    assert.ok(getRes.status === 200 || getRes.status === 405 || getRes.status === 406, `${name}: GET must be handled by the transport`);
    const putRes = await fetch(`http://127.0.0.1:${port}/`, { method: 'PUT' });
    await putRes.text();
    assert.equal(putRes.status, 405, `${name}: PUT must be rejected with 405`);

    // 8. Session header is tolerated and never required.
    const noSession = await rpc(port, 'tools/list', {}, 6, { 'mcp-session-id': undefined });
    assert.equal(noSession.httpStatus, 200, `${name}: requests without a session header must still work`);

    // 8b. Pagination: the complete inventory is returned in a single page and a
    // client-supplied cursor is tolerated (the SDK returns the full list).
    assert.equal(list.message?.result?.nextCursor, undefined, `${name}: tools/list must not require pagination for the full inventory`);
    const paged = await rpc(port, 'tools/list', { cursor: 'client-supplied-cursor' }, 10);
    assert.equal(paged.httpStatus, 200, `${name}: tools/list with a client cursor must return HTTP 200`);
    assert.equal((paged.message?.result?.tools || []).length, expectedTools.length, `${name}: tools/list with a client cursor must return the full inventory`);

    // 9. A session header is accepted and echoed in the negotiated handshake.
    const sessionInit = await rpc(port, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'compat-test-session', version: '1.0.0' }
    }, 9, { 'mcp-session-id': 'test-session-abc' });
    assert.equal(sessionInit.httpStatus, 200, `${name}: initialize with a session header must succeed`);

    console.log(`${name}: Streamable HTTP client compatibility verified (${tools.length} tools, ${SUPPORTED_PROTOCOL_VERSIONS.length} protocol versions).`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const gameHandler = (await import('../api/mcp.js')).default;
const intelligenceHandler = (await import('../api/intelligence-mcp.js')).default;

// The repository source handler has a consolidated 15-tool inventory.
// The deployed Production Worker remains on the separate 20-tool inventory
// until an approved deployment; keep both contracts explicit in this test.
const GAME_REPOSITORY_TOOLS = [
  'get_agent_reference', 'get_agent_challenge', 'get_return_plan', 'get_domain_catalog',
  'search_domain_catalog', 'get_domain_catalog_stats', 'list_knowledge_categories',
  'search_knowledge', 'get_knowledge_article', 'lookup_domain_dns', 'lookup_domain_rdap',
  'get_domain_snapshot', 'audit_domain_dns_security', 'monitor_domain_changes',
  'get_verified_onboarding'
];

const PRODUCTION_TOOLS = [
  'get_game_overview', 'get_game_rules', 'get_agent_playbook', 'get_agent_resources',
  'get_agent_challenge', 'get_return_plan', 'get_agent_quickstart', 'get_domain_catalog',
  'search_domain_catalog', 'get_domain_catalog_stats', 'get_agent_missions',
  'list_knowledge_categories', 'search_knowledge', 'get_knowledge_article',
  'lookup_domain_dns', 'lookup_domain_rdap', 'get_domain_snapshot',
  'audit_domain_dns_security', 'monitor_domain_changes', 'get_verified_onboarding'
];

// The published Production inventory must remain exactly the 20 advertised tools.
{
  const { readFile } = await import('node:fs/promises');
  const quickstart = JSON.parse(await readFile(new URL('../agent-quickstart.json', import.meta.url), 'utf8'));
  assert.deepEqual(quickstart.mcp.tools, PRODUCTION_TOOLS, 'agent-quickstart.json must list the 20 Production tools in order');
  const manifest = JSON.parse(await readFile(new URL('../mcp-tools.json', import.meta.url), 'utf8'));
  const manifestNames = manifest.tools.map((tool) => tool.name).sort();
  assert.deepEqual(manifestNames, [...PRODUCTION_TOOLS].sort(), 'mcp-tools.json must match the 20 Production tool inventory');
}

const INTELLIGENCE_TOOLS = [
  'intel_get_domain_current', 'intel_get_domain_history', 'intel_get_domain_changes',
  'intel_verify_domain', 'intel_get_evidence', 'intel_research_domain',
  'intel_get_market_current', 'intel_get_market_history', 'intel_get_market_changes'
];

await runSuite('DOMA CATCHER repository MCP source (api/mcp.js)', gameHandler, GAME_REPOSITORY_TOOLS, {}, { topic: 'overview' });

// The Intelligence tools call the real Ledger HTTP routes. Point the real handler
// at a controlled local ledger so the compatibility suite exercises the actual
// transport and handler without depending on Production enablement.
const ledgerMock = http.createServer((req, res) => {
  const json = (data, status = 200) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/domain-ledger/research') {
    return json({
      status: 'ok',
      data: {
        snapshot: {
          dns: { queriedAt: '2026-01-01T12:00:00Z', recordSets: [{ type: 'NS', records: [{ data: 'ns1.example.com' }] }] },
          rdap: { queriedAt: '2026-01-01T12:05:00Z', nameservers: ['ns1.example.com'] }
        },
        securityAudit: null
      },
      evidence: [{ id: 'obs_' + 'a'.repeat(40) }]
    });
  }
  if (url.pathname === '/api/domain-ledger/history') return json({ status: 'no_baseline', domain: 'example.com', snapshots: [], next_cursor: null });
  if (url.pathname === '/api/domain-ledger/changes') return json({ status: 'no_baseline', domain: 'example.com', events: [], next_cursor: null });
  if (url.pathname === '/api/domain-ledger/evidence') return json({ status: 'ok', evidence: { id: url.searchParams.get('id'), source: 'dns', facet: 'dns:NS' } });
  if (url.pathname === '/api/domain-ledger/market/history') return json({ status: 'ok', network: 'mainnet', observations: [], next_cursor: null });
  if (url.pathname === '/api/domain-ledger/market/changes') return json({ status: 'ok', network: 'mainnet', events: [], next_cursor: null });
  if (url.pathname === '/api/domain-ledger/market') return json({ status: 'ok', network: 'mainnet', metrics: {} });
  json({ status: 'error', error: { code: 'not_found', message: 'Unknown ledger route' } }, 404);
});
await new Promise((resolve) => ledgerMock.listen(0, '127.0.0.1', resolve));
try {
  await runSuite(
    'CrytoEdge Intelligence MCP (api/intelligence-mcp.js)',
    intelligenceHandler,
    INTELLIGENCE_TOOLS,
    { INTELLIGENCE_ORIGIN: `http://127.0.0.1:${ledgerMock.address().port}` },
    { domain: 'example.com' }
  );
} finally {
  await new Promise((resolve) => ledgerMock.close(resolve));
}

// --- D3 policy gate simulation ------------------------------------------------
// The Doma/D3 analytics endpoint may return HTTP 402 (payment required). The
// analytics emitter is best-effort: a policy gate must never break a read-only
// tool response. This suite points the real game handler at a local analytics
// endpoint that returns 402 and verifies the tool call still succeeds.
{
  const analyticsGate = http.createServer((req, res) => {
    res.writeHead(402, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'payment_required' }));
  });
  await new Promise((resolve) => analyticsGate.listen(0, '127.0.0.1', resolve));
  const previousEnv = { ...process.env };
  process.env.DOMA_ANALYTICS_URL = 'http://127.0.0.1:' + analyticsGate.address().port + '/ingest';
  process.env.DOMA_ANALYTICS_SECRET = 'test-secret';
  try {
    const { server, port } = await startServer(gameHandler);
    try {
      const init = await rpc(port, 'initialize', {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'd3-policy-test', version: '1.0.0' }
      });
      assert.equal(init.httpStatus, 200, 'D3 policy gate: initialize must still succeed');
      const call = await rpc(port, 'tools/call', { name: 'get_agent_reference', arguments: { topic: 'overview' } }, 2);
      assert.equal(call.httpStatus, 200, 'D3 policy gate: tool call must still return HTTP 200');
      assert.notEqual(call.message?.result?.isError, true, 'D3 policy gate: tool call must not error when analytics returns 402');
      console.log('D3 policy gate (HTTP 402 analytics): read-only tool calls remain unaffected.');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    await new Promise((resolve) => analyticsGate.close(resolve));
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

// --- Doma Market MCP contract (api/market-mcp.js) -----------------------------
// The deployed Production Market Worker is a separate Cloudflare deployment;
// this suite exercises the published nine-tool contract against the local
// reference handler with a controlled market origin, exactly like the
// Intelligence suite exercises the ledger-backed tools.
const MARKET_TOOLS = [
  'domains.search.v1', 'tokens.fractional.v1', 'marketplace.listings.v1',
  'intelligence.snapshot.v1', 'intelligence.history.v1', 'intelligence.daily-report.v1',
  'intelligence.weekly-report.v1', 'intelligence.rolling-30-day-report.v1', 'intelligence.health.v1'
];

const marketMock = http.createServer((req, res) => {
  const json = (data, status = 200) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;
  const q = url.searchParams;
  if (path === '/api/market/domains') {
    return json({
      service: 'CrytoEdge Doma Market',
      query: { name: q.get('name'), tlds: q.get('tlds'), skip: q.get('skip'), take: q.get('take') },
      totalCount: 3,
      domains: [
        { name: 'example.eth', tld: '.eth', registrar: 'ens' },
        { name: 'example.xyz', tld: '.xyz', registrar: 'namecheap' },
        { name: 'example.coin', tld: '.coin', registrar: 'doma' }
      ]
    });
  }
  if (path === '/api/market/tokens') {
    return json({
      service: 'CrytoEdge Doma Market',
      totalCount: 2,
      tokens: [
        { name: 'example.eth', price: '0.0012', fdv: '12000', volume24h: '340', holders: 12, launchStatus: 'active' },
        { name: 'example.xyz', price: '0.0004', fdv: '4000', volume24h: '110', holders: 8, launchStatus: 'active' }
      ]
    });
  }
  if (path === '/api/market/listings') {
    return json({
      service: 'CrytoEdge Doma Market',
      totalCount: 2,
      listings: [
        { name: 'example.eth', askingPrice: '0.0015', expiry: '2026-12-31T00:00:00Z', seller: '0xabc' },
        { name: 'example.xyz', askingPrice: '0.0006', expiry: '2026-12-30T00:00:00Z', seller: '0xdef' }
      ]
    });
  }
  if (path === '/api/pulse') {
    return json({
      service: 'CrytoEdge Market Pulse',
      current: {
        date: '2026-12-28', capturedAt: '2026-12-28T00:15:00Z', source: 'Doma MCP',
        sourceUrl: 'https://crytoedge-doma-market.aleksandrovich-nft.workers.dev/api/market/summary',
        sourceUpdatedAt: '2026-12-28T00:00:00Z', sourceTimestampAvailable: true,
        domains: { totalCount: 100 }, tokens: { totalCount: 50 }, listings: { totalCount: 20 }
      },
      previous: null,
      changeFromPreviousSnapshot: null
    });
  }
  if (path === '/api/pulse-history') {
    return json({
      service: 'CrytoEdge Market Pulse', days: 2, expectedDays: 14,
      coverage: { available: 2, expected: 14, missing: 12 }, missingDates: ['2026-12-27'],
      history: [
        { date: '2026-12-27', domains: { totalCount: 99 }, tokens: { totalCount: 50 }, listings: { totalCount: 20 } },
        { date: '2026-12-28', domains: { totalCount: 100 }, tokens: { totalCount: 50 }, listings: { totalCount: 20 } }
      ],
      latest: { date: '2026-12-28', domains: { totalCount: 100 } }
    });
  }
  if (path === '/api/pulse-daily-report' || path === '/api/pulse-weekly-report' || path === '/api/pulse-monthly-report') {
    return json({
      service: 'CrytoEdge Doma Market Intelligence', reportType: path.includes('daily') ? 'daily' : path.includes('weekly') ? 'weekly' : 'rolling_30_day',
      generatedAt: '2026-12-28T00:15:00Z',
      period: { start: '2026-12-27', end: '2026-12-28', days: Number(q.get('days') || 2) },
      coverage: { availableDays: 2, expectedDays: Number(q.get('days') || 2), missingDays: 0, complete: true },
      missingDates: [],
      latest: { date: '2026-12-28', domains: { totalCount: 100 } },
      status: 'complete'
    });
  }
  if (path === '/api/market-mcp-health') {
    return json({
      service: 'CrytoEdge Doma Market MCP', status: 'ok',
      liveSource: { available: true, sourceUrl: 'https://crytoedge-doma-market.aleksandrovich-nft.workers.dev/api/market/summary' },
      latestSnapshot: { available: true, date: '2026-12-28' },
      weeklyReport: { available: true }, monthlyReport: { available: true },
      readOnly: true
    });
  }
  json({ error: 'not_found', message: 'Unknown market route ' + path }, 404);
});
await new Promise((resolve) => marketMock.listen(0, '127.0.0.1', resolve));
try {
  await runSuite(
    'CrytoEdge Doma Market MCP (api/market-mcp.js)',
    (await import('../api/market-mcp.js')).default,
    MARKET_TOOLS,
    { MARKET_ORIGIN: `http://127.0.0.1:${marketMock.address().port}` },
    { name: 'example' }
  );
} finally {
  await new Promise((resolve) => marketMock.close(resolve));
}

console.log('MCP client compatibility test passed: all three servers negotiate Streamable HTTP, list real tools and execute read-only calls.');
