// Knowledge Vault index for the DOMA CATCHER MCP handler.
//
// Provides read-only access to the Knowledge Vault articles for the MCP tools
// search_knowledge (search, categories, and article modes), so
// those tools return the same evidence the public /api/knowledge-base REST
// endpoint and the knowledge.html page serve.
//
// The index is PRE-BUILT at build time by scripts/build-knowledge-index.mjs,
// which parses the static HTML articles in knowledge/ using the same
// parseArticle logic (knowledge-parser.js) and commits the result as
// knowledge-index.generated.js. This module imports that generated module —
// no node:fs/node:path access at runtime — so it bundles cleanly into a
// Cloudflare Worker alongside the MCP handler (Worker-compatible).
//
// The Node http server also imports this module unchanged; the generated file
// is committed, so a fresh clone works without a build step.

import { KNOWLEDGE_INDEX } from './knowledge-index.generated.js';

// The generated index is the single source of truth at runtime. It is built
// from the same parseArticle logic via buildArticleIndex, so the runtime
// index and any REST-served index are identical.
let cachedIndex = null;

function buildIndex() {
  if (cachedIndex) return cachedIndex;
  cachedIndex = KNOWLEDGE_INDEX;
  return cachedIndex;
}

export function listKnowledgeCategories() {
  const index = buildIndex();
  return {
    categories: index.categories,
    totalArticles: index.totalArticles,
    totalCategories: index.categories.length
  };
}

export function searchKnowledge({ query = '', category = 'all', limit = 10 } = {}) {
  const index = buildIndex();
  const q = String(query || '').trim().toLowerCase();
  const cat = String(category || 'all');
  const matched = index.articles.filter((article) => {
    const catOk = cat === 'all' || article.categoryId === cat || article.category === cat;
    if (!catOk) return false;
    if (!q) return true;
    const haystack = (article.title + ' ' + article.summary + ' ' + article.tags.join(' ') + ' ' + article.category).toLowerCase();
    return haystack.includes(q);
  });
  return {
    query: q,
    category: cat,
    total: matched.length,
    totalArticles: index.totalArticles,
    articles: matched.slice(0, Math.max(1, Math.min(50, Number(limit) || 10))).map((article) => ({
      id: article.id,
      title: article.title,
      summary: article.summary,
      category: article.category,
      tags: article.tags,
      readTimeMinutes: article.readTimeMinutes,
      difficulty: article.difficulty,
      updatedAt: article.updatedAt,
      url: article.url
    }))
  };
}

export function getKnowledgeArticle(id) {
  const index = buildIndex();
  const article = index.articles.find((a) => a.id === String(id));
  if (!article) return null;
  return {
    id: article.id,
    title: article.title,
    summary: article.summary,
    category: article.category,
    tags: article.tags,
    readTimeMinutes: article.readTimeMinutes,
    difficulty: article.difficulty,
    updatedAt: article.updatedAt,
    sections: article.sections,
    sources: article.sources,
    note: 'This article is educational reference material. It is not legal, financial, or security advice, and it does not establish verified visits or agent identity.',
    url: article.url
  };
}

// The four read-only agent mission workflows. Each mission maps to a concrete
// MCP tool the agent can call to complete the workflow honestly.
export const AGENT_MISSIONS = Object.freeze([
  {
    id: 'overview-scout',
    title: 'Overview Scout',
    description:
      'Understand DOMA CATCHER at a high level: what the game is, its scope, and the canonical links agents should use. Complete by calling get_game_overview.',
    tool: 'get_game_overview',
    steps: [
      'Call get_game_overview to retrieve the project fact sheet.',
      'Confirm the canonical site URL, scope, and public feature set.',
      'Report back the key facts an agent needs before deeper exploration.'
    ]
  },
  {
    id: 'mechanics-study',
    title: 'Mechanics Study',
    description:
      'Learn the concrete game rules, scoring, and boundaries so an agent can reason about play correctly. Complete by calling get_game_rules.',
    tool: 'get_game_rules',
    steps: [
      'Call get_game_rules to retrieve the gameplay mechanics.',
      'Note the scoring model, boundary conditions, and any rules an agent must respect.',
      'Summarize the mechanics an agent should follow.'
    ]
  },
  {
    id: 'domain-research',
    title: 'Domain Research',
    description:
      'Use the domain catalog and domain intelligence tools to research a domain end-to-end. Complete by calling search_domain_catalog and at least one domain intelligence tool (lookup_domain_dns, get_domain_snapshot, or audit_domain_dns_security).',
    tool: 'search_domain_catalog',
    steps: [
      'Call search_domain_catalog to find candidate domains.',
      "Call search_domain_catalog with mode='stats' to understand the catalog scale.",
      'Call lookup_domain_dns or get_domain_snapshot to gather infrastructure data.',
      'Call audit_domain_dns_security or get_domain_snapshot to assess the domain.',
      'Report findings with the evidence gathered.'
    ]
  },
  {
    id: 'knowledge-walkthrough',
    title: 'Knowledge Walkthrough',
    description:
      'Explore the Knowledge Vault and return a structured reference for an agent. Complete by calling search_knowledge (mode=’categories’), search_knowledge, and search_knowledge in article mode.',
    tool: 'search_knowledge',
    steps: [
      "Call search_knowledge with mode='categories' to see the available categories.",
      'Call search_knowledge to find articles matching a topic.',
      "Call search_knowledge with mode='article' and the exact id to retrieve the full article content.",
      'Report the reference material and its key points.'
    ]
  },
  {
    id: 'security-posture-review',
    title: 'Security Posture Review',
    description:
      'Review a domain’s mail/DNSSEC security posture end-to-end. Complete by calling audit_domain_dns_security and get_domain_snapshot for the same domain and reporting findings with evidence refs.',
    tool: 'audit_domain_dns_security',
    steps: [
      'Call audit_domain_dns_security for the domain and read findings[] ordered by severity.',
      'Call get_domain_snapshot for the same domain to capture registration context (registrar, nameservers, events).',
      'Report each finding with its evidence refs, and state what limitations[] cannot establish.'
    ]
  },
  {
    id: 'catalog-mastery',
    title: 'Catalog Mastery',
    description:
      'Master the shared game catalog: scale, categories, top rewards, and hazards. Complete by calling search_domain_catalog in stats mode and enumerating the full catalog with limit=40.',
    tool: 'search_domain_catalog',
    steps: [
      "Call search_domain_catalog with mode='stats' to get per-category counts, point ranges, top rewards, and hazards.",
      "Call search_domain_catalog with an empty query, category 'all', and limit=40 to enumerate all 38 entries.",
      'Report the legendary domains, the danger hazard, and how virtual points differ from real domain prices.'
    ]
  },
  {
    id: 'session-planner',
    title: 'Session Planner',
    description:
      'Plan a personal agent session before acting: pick a goal, get an ordered step plan from plan_agent_session, then execute the steps and report only observed outcomes.',
    tool: 'plan_agent_session',
    steps: [
      "Call plan_agent_session with your goal (play, research, learn, secure, or onboard) and an optional focus domain.",
      'Follow the returned steps in order, using the named tool for each step.',
      'Report what each step produced and anything the plan could not establish.'
    ]
  }
]);

export function getAgentMissions() {
  return {
    missions: AGENT_MISSIONS,
    totalMissions: AGENT_MISSIONS.length
  };
}

const SKILL_URL = (id) => `https://www.crytoedge.xyz/skills/${id}/SKILL.md`;

export const AGENT_SKILLS_CATALOG = Object.freeze([
  { id: 'doma-catcher', purpose: 'Discover DOMA CATCHER, play the live browser game, complete the daily challenge', whenToUse: 'Any gameplay or agent-onboarding task', entryTools: ['get_game_overview', 'get_agent_playbook', 'get_agent_challenge'], availability: 'live', skillUrl: SKILL_URL('doma-catcher') },
  { id: 'domain-intelligence', purpose: 'Research public DNS/RDAP evidence and track domain changes across visits', whenToUse: 'Domain research and change monitoring', entryTools: ['lookup_domain_dns', 'get_domain_snapshot', 'monitor_domain_changes'], availability: 'live', skillUrl: SKILL_URL('domain-intelligence') },
  { id: 'domain-security-audit', purpose: 'Review DNS security posture: mail authentication, CAA, DNSSEC, TLS reporting', whenToUse: 'Mail/DNSSEC security reviews', entryTools: ['audit_domain_dns_security'], availability: 'live', skillUrl: SKILL_URL('domain-security-audit') },
  { id: 'check-dns-drift', purpose: 'Compare current DNS/RDAP/security state against a caller-owned baseline', whenToUse: 'Drift checks between repeated visits', entryTools: ['monitor_domain_changes', 'get_domain_snapshot'], availability: 'live', skillUrl: SKILL_URL('check-dns-drift') },
  { id: 'd3-verified-agent', purpose: 'Reach D3 Verified by signing HTTP requests (ERC-8004 wallet or Web Bot Auth)', whenToUse: 'Making agent requests appear Verified', entryTools: ['get_verified_onboarding'], availability: 'live', skillUrl: SKILL_URL('d3-verified-agent') },
  { id: 'domain-verification', purpose: 'Cross-check DNS, RDAP and DNSSEC observations; Evidence IDs via the staged ledger', whenToUse: 'Verification with receipts, when the Intelligence Ledger is enabled', entryTools: ['intel_verify_domain'], availability: 'staged', skillUrl: SKILL_URL('domain-verification') },
  { id: 'domain-history', purpose: 'Paginated historical snapshots and change events from the Intelligence Ledger', whenToUse: 'Domain history once the ledger is enabled', entryTools: ['intel_get_domain_history'], availability: 'staged', skillUrl: SKILL_URL('domain-history') },
  { id: 'domain-research', purpose: 'Read-only DNS/RDAP/security research inputs via intelligence tools', whenToUse: 'Structured domain research once intelligence tools are live', entryTools: ['intel_research_domain'], availability: 'staged', skillUrl: SKILL_URL('domain-research') },
  { id: 'domain-research-report', purpose: 'Produce a cited, source-separated domain research report', whenToUse: 'Written research deliverables with evidence separation', entryTools: ['intel_research_domain', 'intel_get_evidence'], availability: 'staged', skillUrl: SKILL_URL('domain-research-report') },
  { id: 'evidence-retrieval', purpose: 'Fetch immutable observation receipts by Evidence ID', whenToUse: 'Retrieving stored evidence receipts', entryTools: ['intel_get_evidence'], availability: 'staged', skillUrl: SKILL_URL('evidence-retrieval') },
  { id: 'intelligence-ledger', purpose: 'Query stored observations, history, and Evidence IDs from the Intelligence Ledger', whenToUse: 'Stored-history questions once the ledger is enabled', entryTools: ['intel_get_domain_current'], availability: 'staged', skillUrl: SKILL_URL('intelligence-ledger') },
  { id: 'intelligence-mcp', purpose: 'Connect an MCP client to the Intelligence MCP endpoint', whenToUse: 'Client setup for intelligence tools', entryTools: ['intel_get_domain_current'], availability: 'staged', skillUrl: SKILL_URL('intelligence-mcp') },
  { id: 'vet-tokenized-domain', purpose: 'Compare tokenized-domain catalogue data with live DNS/RDAP evidence', whenToUse: 'Vetting tokenized Doma domains', entryTools: ['intel_get_market_current'], availability: 'staged', skillUrl: SKILL_URL('vet-tokenized-domain') },
  { id: 'weekly-doma-changes', purpose: 'Review Doma Market Pulse history for observed weekly changes', whenToUse: 'Weekly market-change reviews', entryTools: ['intel_get_market_history'], availability: 'staged', skillUrl: SKILL_URL('weekly-doma-changes') }
]);

export function getAgentSkills() {
  return {
    skills: AGENT_SKILLS_CATALOG,
    totalSkills: AGENT_SKILLS_CATALOG.length
  };
}
