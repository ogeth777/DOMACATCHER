import { readFileSync } from 'node:fs';
const endpoint = process.env.MCP_URL || 'https://www.crytoedge.xyz/api/mcp';
const expectedServerVersion = process.env.MCP_EXPECTED_VERSION || JSON.parse(readFileSync(new URL('../server.json', import.meta.url), 'utf8')).version;
const protocolVersion = '2025-11-25';
async function rpc(method, id, params) {
  const response = await fetch(endpoint, { method:'POST', headers:{'content-type':'application/json',accept:'application/json, text/event-stream','mcp-protocol-version':protocolVersion,'x-doma-test-client':'1'}, body:JSON.stringify({jsonrpc:'2.0',id,method,params}) });
  const body = await response.text();
  if (!response.ok) throw new Error(`${method}: HTTP ${response.status} — ${body.slice(0,1000)}`);
  let message;
  if (response.headers.get('content-type')?.includes('text/event-stream')) {
    for (const line of body.split(/\\r?\\n/).filter(x=>x.startsWith('data:')).reverse()) { try { message=JSON.parse(line.slice(5).trim()); break; } catch {} }
  } else { try { message=JSON.parse(body); } catch {} }
  if (!message || message.error || message.id !== id) throw new Error(`${method}: invalid JSON-RPC response ${body.slice(0,1000)}`);
  return message.result;
}
const initialized=await rpc('initialize',1,{protocolVersion,capabilities:{},clientInfo:{name:'doma-catcher-smoke-test',version:'1.0.0'}});
if(initialized?.serverInfo?.version!==expectedServerVersion) throw new Error('MCP server version mismatch');
const listed=await rpc('tools/list',2,{});
const required=["get_game_overview","get_game_rules","get_agent_playbook","get_agent_resources","get_agent_challenge","get_agent_quickstart","get_domain_catalog","search_domain_catalog","get_domain_catalog_stats"];
const names=(listed?.tools||[]).map(t=>t.name);
if(names.length!==required.length || required.some(n=>!names.includes(n))) throw new Error('Production MCP tools do not match the nine-tool game-only contract: '+names.join(','));
const catalogResult=await rpc('tools/call',3,{name:'get_domain_catalog',arguments:{}});
const catalog=JSON.parse((catalogResult?.content||[]).find(x=>x.type==='text')?.text||'null');
if(catalogResult?.isError || !Array.isArray(catalog?.domains) || catalog.domains.length<10) throw new Error('Game catalog tool failed');
const searchResult=await rpc('tools/call',4,{name:'search_domain_catalog',arguments:{category:'legendary',sort:'points_desc',limit:5}});
const filtered=JSON.parse((searchResult?.content||[]).find(x=>x.type==='text')?.text||'null');
if(searchResult?.isError || !Array.isArray(filtered?.domains) || !filtered.domains.length || !filtered.domains.every(d=>d.category==='legendary')) throw new Error('Catalog search failed');
const statsResult=await rpc('tools/call',5,{name:'get_domain_catalog_stats',arguments:{}});
const stats=JSON.parse((statsResult?.content||[]).find(x=>x.type==='text')?.text||'null');
if(statsResult?.isError || !stats?.totalDomains || !Array.isArray(stats.hazards)) throw new Error('Catalog stats failed');
const quickResult=await rpc('tools/call',6,{name:'get_agent_quickstart',arguments:{}});
const quick=JSON.parse((quickResult?.content||[]).find(x=>x.type==='text')?.text||'null');
if(quickResult?.isError || quick?.mcpEndpoint!==endpoint || quick?.stateEvent!=='domacatcher:statechange' || !quick?.methods?.includes('moveTo')) throw new Error('Agent quickstart contract failed');
console.log(JSON.stringify({server:initialized.serverInfo,toolCount:names.length,catalogEntries:catalog.domains.length,legendaryResults:filtered.domains.length,status:'PASS'},null,2));
