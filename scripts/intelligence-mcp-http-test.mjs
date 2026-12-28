import assert from 'node:assert/strict';
import http from 'node:http';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import {
  INTELLIGENCE_TOOL_NAMES,
  createIntelligenceMcpServer
} from '../api/intelligence-mcp.js';

const mcpNodeHandler = toNodeHandler(createMcpHandler(() => createIntelligenceMcpServer({
  origin: 'https://mock.local',
  fetchJson: async (url, init = {}) => {
    if (url.includes('/market/history')) {
      return { ok: true, status: 200, body: { status: 'ok', network: 'mainnet', observations: [], next_cursor: null } };
    }
    if (url.includes('/market/changes')) {
      return { ok: true, status: 200, body: { status: 'ok', network: 'mainnet', events: [], next_cursor: null } };
    }
    if (url.includes('/market?')) {
      return { ok: true, status: 200, body: { status: 'ok', network: 'mainnet', metrics: {} } };
    }
    if (url.includes('/history')) {
      return { ok: true, status: 200, body: { status: 'no_baseline', domain: 'example.com', snapshots: [], next_cursor: null } };
    }
    if (url.includes('/changes')) {
      return { ok: true, status: 200, body: { status: 'no_baseline', domain: 'example.com', events: [], next_cursor: null } };
    }
    if (url.includes('/evidence')) {
      return { ok: true, status: 200, body: { status: 'ok', evidence: { id: 'obs_' + 'a'.repeat(40), source: 'dns', facet: 'dns:NS' } } };
    }
    const body = init.body ? JSON.parse(init.body) : {};
    if (body.domain === 'unavail.example') {
      return { ok: true, status: 200, body: { status: 'unavailable', error: { code: 'ledger_unavailable', message: 'Ledger disabled', retryable: true } } };
    }
    return {
      ok: true,
      status: 200,
      body: {
        status: 'ok',
        data: {
          snapshot: {
            dns: { queriedAt: '2026-01-01T12:00:00Z', recordSets: [{ type: 'NS', records: [{ data: 'ns1.example.com' }] }] },
            rdap: { queriedAt: '2026-01-01T12:05:00Z', nameservers: ['ns1.example.com'] }
          },
          securityAudit: null
        },
        evidence: [{ id: 'obs_' + 'a'.repeat(40) }]
      }
    };
  }
})));
const server = http.createServer((req, res) => mcpNodeHandler(req, res));

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const endpoint = `http://127.0.0.1:${port}/api/intelligence-mcp`;

async function rpc(method, params = {}, id = 1) {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream'
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params })
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text}`);
  if (text.trim().startsWith('event:') || text.trim().startsWith('data:')) {
    const dataLine = text.split('\n').find((line) => line.startsWith('data:'));
    return JSON.parse(dataLine.slice(5).trim());
  }
  return JSON.parse(text);
}

try {
  // 1. initialize
  const initRes = await rpc('initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'intelligence-mcp-http-test', version: '1.0.0' }
  }, 1);
  assert.equal(initRes.result?.serverInfo?.name, 'crytoedge-intelligence-mcp');

  // 2. tools/list
  const listRes = await rpc('tools/list', {}, 2);
  const toolNames = (listRes.result?.tools || []).map((t) => t.name).sort();
  assert.deepEqual(toolNames, [...INTELLIGENCE_TOOL_NAMES].sort());

  // 3. tools/call: intel_get_domain_history succeeds
  const histCall = await rpc('tools/call', {
    name: 'intel_get_domain_history',
    arguments: { domain: 'example.com', limit: 5 }
  }, 3);
  assert.equal(histCall.result?.isError, false);
  assert.equal(JSON.parse(histCall.result.content[0].text).status, 'no_baseline');

  // 4. tools/call: intel_get_domain_changes
  const changesCall = await rpc('tools/call', {
    name: 'intel_get_domain_changes',
    arguments: { domain: 'example.com', since: '2026-01-01T00:00:00Z' }
  }, 4);
  assert.equal(changesCall.result?.isError, false);
  assert.equal(JSON.parse(changesCall.result.content[0].text).status, 'no_baseline');

  // 5. tools/call: intel_verify_domain
  const verifyCall = await rpc('tools/call', {
    name: 'intel_verify_domain',
    arguments: { domain: 'example.com' }
  }, 5);
  assert.equal(verifyCall.result?.isError, false);
  const verifyBody = JSON.parse(verifyCall.result.content[0].text);
  assert.equal(verifyBody.checks.find((c) => c.check === 'nameservers_dns_vs_rdap').status, 'match');
  assert.equal(verifyBody.overall_status, 'insufficient_data');

  // 6. tools/call: intel_get_evidence
  const evCall = await rpc('tools/call', {
    name: 'intel_get_evidence',
    arguments: { id: 'obs_' + 'a'.repeat(40) }
  }, 6);
  assert.equal(evCall.result?.isError, false);
  assert.equal(JSON.parse(evCall.result.content[0].text).evidence.id, 'obs_' + 'a'.repeat(40));

  // 7. tools/call: intel_research_domain
  const researchCall = await rpc('tools/call', {
    name: 'intel_research_domain',
    arguments: { domain: 'example.com', store: false }
  }, 7);
  assert.equal(researchCall.result?.isError, false);

  // 8. tools/call: invalid domain rejected as error
  const invalidCall = await rpc('tools/call', {
    name: 'intel_get_domain_current',
    arguments: { domain: 'https://bad.example/path' }
  }, 8);
  assert.equal(invalidCall.result?.isError, true);

  // 9. tools/call: intel_get_market_current
  const mktCurCall = await rpc('tools/call', {
    name: 'intel_get_market_current',
    arguments: { network: 'mainnet' }
  }, 9);
  assert.equal(mktCurCall.result?.isError, false);

  // 10. tools/call: intel_get_market_history
  const mktHistCall = await rpc('tools/call', {
    name: 'intel_get_market_history',
    arguments: { network: 'mainnet', limit: 10 }
  }, 10);
  assert.equal(mktHistCall.result?.isError, false);

  // 11. tools/call: intel_get_market_changes
  const mktChgCall = await rpc('tools/call', {
    name: 'intel_get_market_changes',
    arguments: { network: 'mainnet', limit: 10 }
  }, 11);
  assert.equal(mktChgCall.result?.isError, false);

  console.log('Intelligence MCP real HTTP/SDK transport test passed: initialize, tools/list (9 tools), and all 9 tools/call verified.');
} finally {
  await new Promise((resolve) => server.close(resolve));
}
