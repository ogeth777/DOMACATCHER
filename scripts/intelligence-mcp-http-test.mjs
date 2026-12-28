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
  fetchJson: async (url) => {
    if (url.includes('/history')) {
      return { ok: true, status: 200, body: { status: 'no_baseline', domain: 'example.com', snapshots: [], next_cursor: null } };
    }
    return { ok: true, status: 200, body: { status: 'unavailable', error: { code: 'ledger_unavailable', message: 'Ledger disabled', retryable: true } } };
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

  // 4. tools/call: intel_get_domain_current surfaces unavailable ledger as error
  const unavailCall = await rpc('tools/call', {
    name: 'intel_get_domain_current',
    arguments: { domain: 'example.com' }
  }, 4);
  assert.equal(unavailCall.result?.isError, true);

  // 5. tools/call: invalid domain rejected as error
  const invalidCall = await rpc('tools/call', {
    name: 'intel_get_domain_current',
    arguments: { domain: 'https://bad.example/path' }
  }, 5);
  assert.equal(invalidCall.result?.isError, true);

  console.log('Intelligence MCP real HTTP/SDK transport test passed: initialize, tools/list (6 tools), and tools/call verified.');
} finally {
  await new Promise((resolve) => server.close(resolve));
}
