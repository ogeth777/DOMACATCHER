import { readFileSync } from 'node:fs';
const base = 'https://www.crytoedge.xyz';
const expectedServerVersion = JSON.parse(readFileSync(new URL('../server.json', import.meta.url), 'utf8')).version;

const required = [
  '/',
  '/about.html',
  '/faq.html',
  '/market-charts.html',
  '/domain-explorer.html',
  '/knowledge.html',
  '/domain-intelligence.html',
  '/domain-security.html',
  '/domain-watchlist.html',
  '/security.html',
  '/market-data.json',
  '/llms-install.md',
  '/knowledge-articles.json',
  '/domain-api.json',
  '/a47746d648a0b0807415f9eaec9af250.txt',
  '/agent.json',
  '/agent-quickstart.json',
  '/agents.html',
  '/llms.txt',
  '/.well-known/agentroot.json',
  '/.well-known/ai-catalog.json',
  '/.well-known/mcp/server-card.json',
  '/server.json',
  '/skills/doma-catcher/SKILL.md',
  '/skills/domain-security-audit/SKILL.md',
  '/game.js',
  '/robots.txt',
  '/sitemap.xml',
  '/agent-sitemap.xml',
  '/openapi.json',
  '/api/knowledge-base',
  '/api/domain-catalog',
  '/api/domain-intel?domain=example.com',
  '/api/domain-security?domain=example.com',
  '/api/agent-missions',
  '/api/agent-skill'
];

const responses = new Map();
for (const path of required) {
  const response = await fetch(new URL(path, base), {
    redirect: 'follow',
    headers: { accept: path.endsWith('.json') || path.startsWith('/api/') ? 'application/json' : '*/*' }
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`${path}: HTTP ${response.status} after redirect to ${response.url}: ${body.slice(0, 300)}`);
  }
  responses.set(path, { response, body });
}

function json(path) {
  try {
    return JSON.parse(responses.get(path).body);
  } catch (error) {
    throw new Error(`${path}: invalid JSON: ${error.message}`);
  }
}

const agentSitemapResponse = responses.get('/agent-sitemap.xml');
if (!agentSitemapResponse.body.includes('/domain-watchlist.html') ||
    !agentSitemapResponse.body.includes('/skills/doma-catcher/SKILL.md') ||
    !agentSitemapResponse.body.includes('/skills/domain-security-audit/SKILL.md') ||
    !agentSitemapResponse.body.includes('/.well-known/agentroot.json') ||
    !agentSitemapResponse.response.headers.get('content-type')?.includes('xml')) {
  throw new Error('Production AI agent sitemap is missing key resources or has incorrect MIME type');
}
const robotsText = responses.get('/robots.txt').body;
if (!robotsText.includes('Sitemap: https://www.crytoedge.xyz/agent-sitemap.xml')) {
  throw new Error('Production robots.txt does not advertise the AI agent sitemap');
}
for (const crawler of ['OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot']) {
  const block = robotsText.split('User-agent: ' + crawler)[1]?.split('User-agent: ')[0] || '';
  if (!block.includes('Allow: /')) throw new Error('robots.txt does not explicitly allow ' + crawler);
  if (!block.includes('Disallow: /api/analytics')) throw new Error('robots.txt does not exclude analytics for ' + crawler);
}
const sitemapText = responses.get('/sitemap.xml').body;
if ((sitemapText.match(/<loc>/g) || []).length !== 25) throw new Error('Main sitemap URL count changed; review page coverage');
for (const path of ['/', '/about.html', '/faq.html', '/market-charts.html', '/agents.html', '/domain-explorer.html', '/knowledge.html', '/domain-intelligence.html', '/domain-security.html', '/domain-watchlist.html']) {
  const url = base + path;
  const entry = sitemapText.split('<url>').find(part => part.includes('<loc>' + url + '</loc>'));
  const expectedLastmod = ['/domain-watchlist.html', '/security.html'].includes(path) ? '2026-12-27' : ['/', '/agents.html'].includes(path) ? '2026-12-27' : path === '/about.html' ? '2026-12-26' : '2026-12-24';
  if (!entry?.includes('<lastmod>' + expectedLastmod + '</lastmod>')) throw new Error('Main sitemap is missing current lastmod for ' + path);
}
const crawlerChecks = await Promise.all(['OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot'].map(async userAgent => {
  const response = await fetch(base + '/', { headers: { 'user-agent': userAgent, accept: 'text/html' }, redirect: 'follow' });
  const body = await response.text();
  if (response.status !== 200 || /captcha|verify you are human|access denied/i.test(body.slice(0, 5000))) {
    throw new Error(userAgent + ' did not receive an unobstructed homepage: HTTP ' + response.status);
  }
  return userAgent;
}));
const corePages = ['/', '/about.html', '/faq.html', '/market-charts.html', '/agents.html', '/domain-explorer.html', '/knowledge.html', '/domain-intelligence.html', '/domain-security.html', '/domain-watchlist.html', '/security.html'];
const seenTitles = new Set();
const seenDescriptions = new Set();
for (const path of corePages) {
  const response = responses.get(path);
  const html = response.body;
  const head = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i)?.[1] || '';
  const title = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, ' ').trim() || '';
  const description = head.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)/i)?.[1] || '';
  const canonical = head.match(/<link\s+rel=["']canonical["']\s+href=["']([^"']*)/i)?.[1] || '';
  if (!title || seenTitles.has(title)) throw new Error(path + ' has a missing or duplicate title');
  if (!description || seenDescriptions.has(description)) throw new Error(path + ' has a missing or duplicate meta description');
  if (canonical !== base + path && !(path === '/' && canonical === base + '/')) throw new Error(path + ' has an incorrect canonical URL');
  const expectedUpdatedAt = ['/', '/about.html'].includes(path) ? '2026-12-26T00:00:00Z' : ['/agents.html', '/domain-watchlist.html', '/security.html'].includes(path) ? '2026-12-27T00:00:00Z' : '2026-12-24T00:00:00Z';
  if (!head.includes('og:updated_time') || !head.includes(expectedUpdatedAt)) throw new Error(path + ' is missing page update metadata');
  const staticText = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (staticText.length < 500) throw new Error(path + ' has insufficient server-delivered HTML text');
  seenTitles.add(title);
  seenDescriptions.add(description);
}

const homepageHtml = responses.get('/').body;
for (const phrase of ['CRYPTOEDGE', 'About', 'FAQ', 'AI Agent Hub', 'MCP Setup', 'Domain Intelligence', 'Domain Watchlist', 'DNS Security Audit', 'Security & Privacy', 'Domain Explorer', 'Market Charts', 'Knowledge Vault', 'Agent Challenge', 'DOMA CATCHER', 'START MINTING']) {
  if (!homepageHtml.includes(phrase)) throw new Error('Homepage is missing the game-first experience or top navigation item: ' + phrase);
}
const homepageBody = homepageHtml.replace(/<head[\s\S]*?<\/head>/i, ' ');
if (homepageBody.includes('Domain Intelligence for AI Agents') || homepageHtml.includes('ce-home-hero')) {
  throw new Error('The previous domain-intelligence hero must not appear above the homepage game');
}
if (!homepageHtml.includes('id="crytoedge-game-layout-fix"')) throw new Error('Homepage is missing the responsive game layout styles');
const gameScript = responses.get('/game.js');
if (!gameScript.body.includes('canvas.getBoundingClientRect()') ||
    !gameScript.body.includes('e.clientX - bounds.left')) {
  throw new Error('Production game.js is not serving the viewport-aware canvas version');
}
if (/aiPilot|startAiPilot|stopAiPilot|getAiPilotStatus|AI PILOT|LET AI PLAY/i.test(gameScript.body) ||
    /aiPilotHudBtn|aiPlayBtn|AI PILOT|LET AI PLAY/i.test(homepageHtml) ||
    /startAiPilot|stopAiPilot|getAiPilotStatus|AI PILOT/i.test(responses.get('/agent-quickstart.json').body) ||
    /startAiPilot|AI PILOT/i.test(responses.get('/skills/doma-catcher/SKILL.md').body)) {
  throw new Error('The removed AI Pilot mode is still present in Production game assets or agent docs');
}
if (!homepageHtml.includes('id="game-container"') || !homepageHtml.includes('id="startScreen"')) {
  throw new Error('Homepage must retain the original DOMA CATCHER game container and start screen');
}
const menuStart = homepageHtml.indexOf('<nav class="game-menu-links"');
const menuContentStart = homepageHtml.indexOf('>', menuStart) + 1;
const menuEnd = homepageHtml.indexOf('</nav>', menuStart);
const inGameMenu = homepageHtml.slice(menuContentStart, menuEnd);
if (inGameMenu.split('class="game-menu-link').length - 1 !== 4 ||
    !['Research a Domain','Audit DNS Security','Domain Watchlist · Return Here','Agent Hub'].every(x => inGameMenu.includes(x)) ||
    ['How to Play','Game Domain Explorer','Market Charts','Agent Missions','id="openLeaderboardBtn"'].some(x => inGameMenu.includes(x))) {
  throw new Error('Production in-game menu must contain only the four agent return workflow destinations');
}
const hubHtml = responses.get('/agents.html').body;
for (const phrase of ['Research a domain', 'Audit domain security', 'Monitor Domain Changes', 'Play DOMA CATCHER', 'monitor_domain_changes', 'baselineForNextRun']) {
  if (!hubHtml.includes(phrase)) throw new Error('Agent Hub is missing a core repeat-visit workflow: ' + phrase);
}
if (hubHtml.indexOf('id="domain-intelligence"') > hubHtml.indexOf('id="domain-watchlist"') ||
    hubHtml.indexOf('id="domain-watchlist"') > hubHtml.indexOf('id="missions"') ||
    hubHtml.indexOf('id="missions"') > hubHtml.indexOf('id="knowledge-vault"')) {
  throw new Error('Agent Hub primary sections are not ordered by the intended agent workflow');
}
const llmsText = responses.get('/llms.txt');
if (!llmsText.body.includes('live production endpoint') ||
    !llmsText.body.includes('calls without session IDs') ||
    !llmsText.body.includes('not a unique-agent count') ||
    !llmsText.body.includes('Public REST fallback for repeat visits (no MCP required)') ||
    !llmsText.response.headers.get('content-type')?.includes('text/plain')) {
  throw new Error('Production llms.txt is stale or has incorrect content type');
}

const agent = json('/agent.json');
if (agent.access?.scope !== 'gameplay_and_separately_policy_gated_mcp') {
  throw new Error('agent.json does not distinguish free gameplay from policy-gated MCP');
}
if (!agent.access?.mcp?.access_policy?.includes('D3 policy')) {
  throw new Error('agent.json is missing the D3 MCP access boundary');
}
if (agent.mcp_server?.access?.payment_required !== 'conditional' ||
    agent.mcp_server?.access?.no_payment_tool_call_verified !== false ||
    agent.mcp_server?.access?.automatic_payment_allowed !== false) {
  throw new Error('agent.json has inconsistent MCP payment-safety metadata');
}

if (agent.mcp_server?.version !== expectedServerVersion ||
    agent.mcp_server?.tools?.length !== 18 ||
    !agent.mcp_server.tools.includes('monitor_domain_changes') ||
    agent.machine_readable_resources?.domain_watchlist !== base + '/domain-watchlist.html') {
  throw new Error('agent.json MCP version is stale relative to server.json');
}

const missions = json('/api/agent-missions');
if (missions.missions?.length !== 4 || !missions.missions.some((mission) => mission.id === 'monitor-domain-changes' && mission.mcpTool === 'monitor_domain_changes')) {
  throw new Error('Production Agent Missions API is missing one of the four core repeatable domain-intelligence missions');
}
const agentSkill = responses.get('/api/agent-skill');
if (!agentSkill.body.includes('monitor_domain_changes') ||
    !agentSkill.body.includes('baselineForNextRun') ||
    agentSkill.body.includes('https://www.crytoedge.xyz/agent-missions.json') ||
    !agentSkill.response.headers.get('content-type')?.includes('text/markdown')) {
  throw new Error('Production Agent Skill is stale or has incorrect MIME type');
}

const quickstart = json('/agent-quickstart.json');
if (quickstart.domainIntelligence?.repeatUsage?.endpoint !== base + '/api/domain-intel' ||
    quickstart.domainIntelligence.repeatUsage.serverStoresBaseline !== false ||
    quickstart.domainIntelligence.repeatUsage.backgroundPolling !== false) {
  throw new Error('Production quickstart is missing the no-MCP repeat-visit fallback');
}
if (quickstart.mcp?.accessStatus?.accessMode !== 'D3 policy-gated' ||
    quickstart.mcp?.accessStatus?.paymentRequired !== 'conditional' ||
    quickstart.mcp?.accessStatus?.automaticPaymentAllowed !== false) {
  throw new Error('agent-quickstart.json has inconsistent MCP access metadata');
}
if (quickstart.machineReadableResources?.securityOverview !== base + '/security.html' ||
    quickstart.machineReadableResources?.agentRootManifest !== base + '/.well-known/agentroot.json' ||
    quickstart.machineReadableResources?.domainSecurityAuditSkill !== base + '/skills/domain-security-audit/SKILL.md') {
  throw new Error('agent quickstart does not link the AgentRoot manifest and DNS audit Skill');
}

if (quickstart.mcp?.serverVersion !== expectedServerVersion ||
    quickstart.mcp?.toolCount !== 18 ||
    !quickstart.mcp?.tools?.includes('monitor_domain_changes') ||
    quickstart.machineReadableResources?.domainWatchlist !== base + '/domain-watchlist.html') {
  throw new Error('agent-quickstart.json MCP version is stale relative to server.json');
}

const agentroot = json('/.well-known/agentroot.json');
for (const id of ['doma-catcher-mcp', 'doma-catcher', 'domain-security-audit']) {
  if (!agentroot.records?.some(record => record.id === id)) {
    throw new Error(`AgentRoot manifest is missing record: ${id}`);
  }
}
const aiCatalog = json('/.well-known/ai-catalog.json');
for (const id of [
  'urn:air:crytoedge.xyz:skill:doma-catcher',
  'urn:air:crytoedge.xyz:skill:domain-security-audit',
  'urn:air:crytoedge.xyz:agentroot:manifest'
]) {
  if (!aiCatalog.entries?.some(entry => entry.identifier === id)) {
    throw new Error(`AI catalog is missing entry: ${id}`);
  }
}


const watchlistPage = responses.get('/domain-watchlist.html').body;
if (!watchlistPage.includes('localStorage') ||
    !watchlistPage.includes('DNS/RDAP') ||
    !watchlistPage.includes('baseline') ||
    !watchlistPage.includes('No MCP? An agent can call the public') ||
    !watchlistPage.includes('/agents.html#mcp')) {
  throw new Error('Production Domain Watchlist is missing local baseline behavior or agent instructions');
}
const watchlistCatalogEntry = aiCatalog.entries?.find(entry => entry.identifier === 'urn:air:crytoedge.xyz:data:domain-watchlist');
if (watchlistCatalogEntry?.url !== base + '/domain-watchlist.html') {
  throw new Error('AI Catalog does not publish the Domain Watchlist page');
}
if (!agent.mcp_server.tools.includes('monitor_domain_changes')) {
  throw new Error('Agent manifest is missing monitor_domain_changes');
}

const agentHub = responses.get('/agents.html').body;
if (!agentHub.includes('domain-watchlist.html') || !agentHub.includes('monitor_domain_changes') ||
    !agentHub.includes("payment.priceUsd.toFixed(3)") ||
    agentHub.includes("+ payment.priceUsd : 'an unspecified amount'") ||
    (agentHub.split('const endpoint = "https://domacatcher-agent-feed').length - 1) !== 1) {
  throw new Error('Production Agent Hub contains a broken MCP payment handler or duplicate activity feed');
}
for (const phrase of ['Identified MCP sessions', 'Calls without session ID', 'not a unique-agent count']) {
  if (!agentHub.includes(phrase)) throw new Error('Agent Hub activity page is missing honest telemetry wording: ' + phrase);
}

const agentFeedBase = 'https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev';
async function fetchFeed(path) {
  const response = await fetch(new URL(path, agentFeedBase), { headers: { accept: 'application/json' }, cache: 'no-store' });
  if (!response.ok) throw new Error('Agent activity feed ' + path + ': HTTP ' + response.status);
  return response.json();
}
const [feedHealth, feedActivity, feedStats] = await Promise.all([
  fetchFeed('/health'),
  fetchFeed('/activity'),
  fetchFeed('/stats')
]);
if (feedHealth.ok !== true || feedHealth.service !== 'domacatcher-agent-feed' || feedHealth.database !== true) {
  throw new Error('Agent activity feed health check failed');
}
if (feedActivity.ok !== true || !Array.isArray(feedActivity.activity) || feedActivity.activity.length > 20) {
  throw new Error('Agent activity feed returned invalid recent activity');
}
if (feedStats.ok !== true ||
    !Number.isFinite(feedStats.mcpToolCalls) ||
    !Number.isFinite(feedStats.mcpContexts) ||
    !Number.isFinite(feedStats.mcpCallsWithoutSessionId) ||
    !Number.isFinite(feedStats.browserApiActions) ||
    !Array.isArray(feedStats.tools) ||
    !String(feedStats.measurement || '').includes('not a count of verified autonomous agents')) {
  throw new Error('Agent activity statistics are missing or overstate identity');
}
if (feedStats.mcpContexts + feedStats.mcpCallsWithoutSessionId > feedStats.mcpToolCalls) {
  throw new Error('Agent activity session counts are inconsistent with recorded MCP calls');
}

const server = json('/server.json');
if (server.version !== expectedServerVersion || server.remotes?.[0]?.url !== base + '/api/mcp') {
  throw new Error('MCP Registry manifest is inconsistent with the production endpoint');
}
const serverCard = json('/.well-known/mcp/server-card.json');
if (serverCard.version !== expectedServerVersion || serverCard.remotes?.[0]?.url !== base + '/api/mcp') {
  throw new Error('MCP server card is inconsistent with production');
}

const domainApiContract = json('/domain-api.json');
if (domainApiContract.mcp?.version !== expectedServerVersion ||
    domainApiContract.mcp?.endpoint !== base + '/api/mcp') {
  throw new Error('domain-api.json MCP metadata is stale or points to another endpoint');
}
const openApiContract = json('/openapi.json');
if (openApiContract['x-mcp']?.version !== expectedServerVersion ||
    openApiContract['x-mcp']?.endpoint !== base + '/api/mcp' ||
    openApiContract['x-mcp']?.toolCount !== 18) {
  throw new Error('openapi.json MCP metadata is stale or inconsistent');
}

const articles = json('/knowledge-articles.json');
if (!Array.isArray(articles.articles) || articles.articles.length !== 14) {
  throw new Error('Knowledge Vault article index must contain fourteen articles');
}
const catalog = json('/api/domain-catalog');
if (!Array.isArray(catalog.domains) || catalog.domains.length < 10) {
  throw new Error('Domain catalog API returned incomplete data');
}
const knowledge = json('/api/knowledge-base');
if (knowledge.ok !== true || knowledge.totalArticles !== 14) {
  throw new Error('Knowledge Vault API returned incomplete data');
}
for (const path of ['/api/domain-intel?domain=example.com', '/api/domain-security?domain=example.com']) {
  const result = json(path);
  if (result.ok !== true) throw new Error(`${path}: API returned ok=false`);
}

const registryResponse = await fetch('https://agentroot.io/api/manifests/crytoedge.xyz');
if (!registryResponse.ok) throw new Error('AgentRoot registry API: HTTP ' + registryResponse.status);
const registry = await registryResponse.json();
const registryManifest = registry.manifest;
if (registryManifest?.domain !== 'crytoedge.xyz' ||
    registryManifest?.status !== 'active' ||
    registryManifest?.source !== 'dns' ||
    !registryManifest?.first_verified) {
  throw new Error('AgentRoot has not published an active DNS-verified manifest');
}
for (const recordId of ['doma-catcher-mcp', 'doma-catcher', 'domain-security-audit']) {
  const recordResponse = await fetch(new URL('/api/manifests/crytoedge.xyz/records/' + recordId, 'https://agentroot.io'));
  if (!recordResponse.ok) throw new Error('AgentRoot record ' + recordId + ': HTTP ' + recordResponse.status);
  const record = (await recordResponse.json()).record;
  if (record?.record_id !== recordId || record?.domain !== 'crytoedge.xyz' || record?.status !== 'active') {
    throw new Error('AgentRoot record is missing or inactive: ' + recordId);
  }
}

const homepage = responses.get('/').body;
const homepageResponse = responses.get('/').response;
if (homepageResponse.headers.get('x-doma-discovery-dedupe') !== 'active') throw new Error('Production homepage edge deduplication is not active');
const homepageHead = homepage.match(/<head>([\s\S]*?)<\/head>/i)?.[1] || '';
const homepageLinks = [...homepageHead.matchAll(/<link\b[^>]*>/gi)].map(([tag]) => tag.replace(/\s+/g, ' ').trim());
const homepageLinkKeys = homepageLinks.map((tag) => (tag.match(/\brel=["']([^"']+)/i)?.[1] || '') + '|' + (tag.match(/\bhref=["']([^"']+)/i)?.[1] || ''));
const uniqueHomepageLinks = new Set(homepageLinkKeys);
if (uniqueHomepageLinks.size !== homepageLinks.length) {
  throw new Error('Production homepage still contains duplicate discovery link declarations');
}
for (const href of [
  '/.well-known/agentroot.json',
  '/skills/doma-catcher/SKILL.md',
  '/skills/domain-security-audit/SKILL.md'
]) {
  if (!homepage.includes(href)) throw new Error('Homepage head is missing an agent discovery link: ' + href);
}
if (!homepage.includes('AI Agent Hub')) {
  throw new Error('Homepage structured metadata is missing the AI Agent Hub reference');
}
const marketPage = responses.get('/market-charts.html');
if (!marketPage.body.toLowerCase().includes('market charts')) {
  throw new Error('Market Charts page is not the expected content');
}
const clineEntry = responses.get('/llms-install.md');
const clineGuide = clineEntry.body;
const clineNormalized = clineGuide.replace(/\s+/g, ' ').toLowerCase();
const installSectionStart = clineNormalized.indexOf('install the reusable skills');
const installSection = installSectionStart >= 0 ? clineNormalized.slice(installSectionStart, installSectionStart + 900) : clineNormalized;
const hasSkillInstallCommand = installSection.includes('npx skills add');
const hasMainSkillInstall = installSection.includes('doma-catcher');
const hasAuditSkillInstall = installSection.includes('domain-security-audit');
const hasMcpAccessBoundary = clineNormalized.includes('http 402') || clineNormalized.includes('d3 policy');
if (!hasSkillInstallCommand || !hasMainSkillInstall || !hasAuditSkillInstall || !hasMcpAccessBoundary) {
  console.error(JSON.stringify({
    finalUrl: clineEntry.response.url,
    contentType: clineEntry.response.headers.get('content-type'),
    bodyLength: clineGuide.length,
    hasSkillInstallCommand,
    hasMainSkillInstall,
    hasAuditSkillInstall,
    hasMcpAccessBoundary,
    installExcerpt: installSection
  }, null, 2));
  throw new Error('Cline install guide is missing Skills or the MCP access boundary');
}
const agentsPage = responses.get('/agents.html').body;
if (!agentsPage.includes('Install the DNS Security Audit Skill')) {
  throw new Error('Agent Hub is missing the DNS Security Audit Skill entry');
}
const mainSkill = responses.get('/skills/doma-catcher/SKILL.md').body;
if (!mainSkill.includes('D3 policy') ||
    !mainSkill.includes('/.well-known/agentroot.json')) {
  throw new Error('Main Agent Skill does not document AgentRoot and D3 access boundaries');
}
const auditSkill = responses.get('/skills/domain-security-audit/SKILL.md').body;
if (!auditSkill.includes('HTTP 402') || !auditSkill.includes('public REST API')) {
  throw new Error('DNS audit Skill is missing policy boundaries or the REST fallback');
}
const llms = responses.get('/llms.txt').body;
if (!llms.includes('monitor_domain_changes') || !llms.includes('Domain Watchlist') ||
    !llms.includes('_agentroot.crytoedge.xyz') ||
    !llms.includes('npx skills add oget777/DOMACATCHER --skill domain-security-audit') ||
    !llms.includes('D3 policy')) {
  throw new Error('llms.txt is missing agent discovery, Skills or access-policy guidance');
}

const robots = responses.get('/robots.txt').body;
for (const crawler of ['OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', 'Googlebot', 'Bingbot']) {
  if (!robots.includes(`User-agent: ${crawler}`)) {
    throw new Error(`robots.txt is missing the explicit ${crawler} rule`);
  }
}
if (!robots.includes('Disallow: /api/analytics')) {
  throw new Error('robots.txt should exclude the analytics endpoint from crawlers');
}
const sitemap = responses.get('/sitemap.xml').body;
if (!sitemap.includes('/market-charts.html') || !sitemap.includes('/domain-watchlist.html') || sitemap.includes('.json')) {
  throw new Error('Sitemap must include public HTML pages and exclude machine-readable JSON endpoints');
}

const key = responses.get('/a47746d648a0b0807415f9eaec9af250.txt').body.trim();
if (key !== 'a47746d648a0b0807415f9eaec9af250') {
  throw new Error('IndexNow public key file content is incorrect');
}

const rootHeaders = responses.get('/agents.html').response.headers;
const robotsHeader = rootHeaders.get('x-robots-tag') || '';
if (/noindex/i.test(robotsHeader)) {
  throw new Error(`Public Agent Hub still has a blocking X-Robots-Tag: ${robotsHeader}`);
}

console.log(JSON.stringify({
  checkedResources: required.length,
  crawlerUserAgentsPassed: crawlerChecks,
  status: 'passed',
  mcpServerVersion: server.version,
  knowledgeArticles: knowledge.totalArticles,
  domainCatalogEntries: catalog.domains.length,
  agentRootRecords: agentroot.records.length,
  agentRootRegistryStatus: registryManifest.status,
  agentRootVerifiedRecords: 3,
  noindexHeader: robotsHeader || null
}, null, 2));
