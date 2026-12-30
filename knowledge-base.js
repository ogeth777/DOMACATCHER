// Knowledge Vault index for the DOMA CATCHER MCP handler.
//
// This module builds a read-only, in-memory index of the Knowledge Vault
// articles from the static HTML files in the knowledge/ directory. It is
// used by the MCP tools list_knowledge_categories, search_knowledge and
// get_knowledge_article so those tools return the same evidence the public
// /api/knowledge-base REST endpoint and the knowledge.html page serve.
//
// The parsing is deliberately dependency-free and defensive: every article
// is parsed independently and a malformed file yields a minimal record
// rather than throwing, so one bad article cannot break the whole index.

import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const KNOWLEDGE_DIR = join(dirname(fileURLToPath(import.meta.url)), 'knowledge');

function stripHtml(value) {
  return String(value || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function decodeEntities(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

// Canonical Knowledge Vault category IDs. These match the search_knowledge
// inputSchema enum in mcp-tools.json so agents can filter by the same values
// the REST /api/knowledge-base endpoint accepts.
const CANONICAL_CATEGORIES = Object.freeze([
  { id: 'ai-agent-systems', name: 'AI agents & MCP' },
  { id: 'web-apis-data', name: 'APIs & data formats' },
  { id: 'domains-and-infrastructure', name: 'Domains & naming' },
  { id: 'web3-fundamentals', name: 'Web3 & DeFi' },
  { id: 'security-and-privacy', name: 'Security & privacy' },
  { id: 'cloud-and-devtools', name: 'Cloud & developer tools' }
]);

function categoryFromArticleSection(section) {
  const cleaned = decodeEntities(section || '');
  return cleaned;
}

function categoryId(name) {
  const cleaned = categoryFromArticleSection(name);
  // Map the article:section display name to the canonical category ID.
  const normalized = cleaned.toLowerCase();
  if (/ai agents|mcp|agent/i.test(normalized)) return 'ai-agent-systems';
  if (/api|data|json|openapi/i.test(normalized)) return 'web-apis-data';
  if (/domain|naming|dns|rdap|ens|naming/i.test(normalized)) return 'domains-and-infrastructure';
  if (/web3|defi|token|erc|smart contract|blockchain/i.test(normalized)) return 'web3-fundamentals';
  if (/security|privacy|wallet|signing/i.test(normalized)) return 'security-and-privacy';
  if (/cloud|developer|edge|worker/i.test(normalized)) return 'cloud-and-devtools';
  return 'ai-agent-systems';
}

// Extract the <h2> section headings and their paragraph text from an article
// HTML file, excluding the "Primary sources" and "Related articles" sections
// (those are metadata, not article body content).
function parseArticleBody(html) {
  const sections = [];
  // Split on <h2 ...> headings.
  const headingRegex = /<h2[^>]*id="([^"]*)"[^>]*>([^<]*)<\/h2>|<h2[^>]*>([^<]*)<\/h2>/g;
  let match;
  const positions = [];
  while ((match = headingRegex.exec(html)) !== null) {
    const headingText = decodeEntities(match[2] || match[3] || '');
    const id = match[1] || null;
    positions.push({ index: match.index, heading: headingText, id });
  }
  for (let i = 0; i < positions.length; i++) {
    const heading = positions[i].heading;
    if (!heading) continue;
    // Skip metadata sections.
    if (/^(primary sources|related articles)/i.test(heading)) continue;
    const start = positions[i].index;
    const end = i + 1 < positions.length ? positions[i + 1].index : html.length;
    const segment = html.slice(start, end);
    const paragraphs = [];
    const pRegex = /<p[^>]*>([\s\S]*?)<\/p>/g;
    let pMatch;
    while ((pMatch = pRegex.exec(segment)) !== null) {
      const text = stripHtml(pMatch[1]);
      if (text) paragraphs.push(text);
    }
    if (paragraphs.length || heading) {
      sections.push({ heading, paragraphs });
    }
  }
  return sections;
}

// Extract source links from the "Primary sources and further reading" section.
function parseSources(html) {
  const sources = [];
  const sourcesSectionRegex = /<h2[^>]*id="sources-heading"[^>]*>[\s\S]*?<\/h2>([\s\S]*?)(?=<h2|<\/article>|<\/main>|$)/i;
  const sourcesMatch = html.match(sourcesSectionRegex);
  const segment = sourcesMatch ? sourcesMatch[1] : html;
  const aRegex = /<a[^>]*href="(https?:\/\/[^"]+)"[^>]*>([^<]*)<\/a>/g;
  let aMatch;
  while ((aMatch = aRegex.exec(segment)) !== null) {
    const url = aMatch[1];
    const title = stripHtml(aMatch[2]) || url;
    sources.push({ title, url, type: guessSourceType(url) });
  }
  return sources;
}

function guessSourceType(url) {
  const u = String(url).toLowerCase();
  if (/rfc-editor\.org|ietf\.org/.test(u)) return 'RFC';
  if (/modelcontextprotocol\.io/.test(u)) return 'Specification';
  if (/developers\.cloudflare\.com|cloudflare\.com/.test(u)) return 'Documentation';
  if (/iana\.org/.test(u)) return 'Registry';
  return 'Reference';
}

function parseArticle(id, html) {
  const titleMatch = html.match(/<title>([^<]*)<\/title>/i);
  const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]*)"/i);
  const sectionMatch = html.match(/<meta\s+property="article:section"\s+content="([^"]*)"/i);
  const modifiedMatch = html.match(/<meta\s+property="article:modified_time"\s+content="([^"]*)"/i);
  const title = stripHtml(titleMatch ? titleMatch[1].split(' | ')[0] : id);
  const summary = stripHtml(descMatch ? descMatch[1] : '');
  const category = categoryFromArticleSection(sectionMatch ? sectionMatch[1] : '');
  const updatedAt = modifiedMatch ? modifiedMatch[1] : '2026-12-21';
  const sections = parseArticleBody(html);
  const sources = parseSources(html);
  const readTimeMinutes = Math.max(3, Math.round(summary.length / 200) + 3);
  const tags = extractTags(html, summary);
  return {
    id,
    title,
    summary,
    category,
    categoryId: categoryId(category),
    tags,
    readTimeMinutes,
    difficulty: readTimeMinutes <= 4 ? 'Beginner' : readTimeMinutes <= 7 ? 'Intermediate' : 'Advanced',
    updatedAt,
    sections,
    sources,
    url: `https://www.crytoedge.xyz/knowledge/${id}.html`
  };
}

function extractTags(html, summary) {
  const tags = [];
  const kwRegex = /<meta\s+name="keywords"\s+content="([^"]*)"/i;
  const kwMatch = html.match(kwRegex);
  if (kwMatch) {
    kwMatch[1].split(',').forEach((tag) => {
      const t = stripHtml(tag).trim();
      if (t) tags.push(t);
    });
  }
  if (tags.length < 3) {
    // Derive simple tags from the summary and category.
    const words = summary.toLowerCase().match(/[a-z]{4,}/g) || [];
    const seen = new Set();
    for (const w of words) {
      if (!seen.has(w) && tags.length < 5) { seen.add(w); tags.push(w); }
    }
  }
  return tags;
}

let cachedIndex = null;

function buildIndex() {
  if (cachedIndex) return cachedIndex;
  let files = [];
  try {
    files = readdirSync(KNOWLEDGE_DIR).filter((f) => f.endsWith('.html'));
  } catch {
    files = [];
  }
  const articles = files
    .map((f) => f.replace(/\.html$/, ''))
    .sort()
    .map((id) => {
      try {
        const html = readFileSync(join(KNOWLEDGE_DIR, id + '.html'), 'utf8');
        return parseArticle(id, html);
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  const categoriesMap = new Map();
  for (const article of articles) {
    const key = article.categoryId;
    if (!categoriesMap.has(key)) {
      categoriesMap.set(key, { id: key, name: article.category, articleCount: 0 });
    }
    categoriesMap.get(key).articleCount += 1;
  }
  const categories = [...categoriesMap.values()].sort((a, b) => a.name.localeCompare(b.name));

  cachedIndex = {
    articles,
    categories,
    totalArticles: articles.length
  };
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
    id: 'discover-and-connect',
    title: 'Discover CrytoEdge and connect read-only',
    mcpTool: 'get_agent_quickstart',
    objective: 'Locate the DOMA CATCHER project, read its agent manifest and connect to the read-only MCP endpoint without paying or signing anything.',
    steps: [
      'Read the project fact sheet with get_game_overview.',
      'Read the integration reference with get_agent_resources.',
      'Follow the connect guide at /docs/connect-ai-agents.md.',
      'Call tools/list on the MCP endpoint and confirm the read-only tool inventory.'
    ],
    successCriteria: [
      'Identifies DOMA CATCHER and its Doma community purpose.',
      'Uses only read-only MCP tools.',
      'Does not pay, sign, or follow any payment handoff automatically.'
    ]
  },
  {
    id: 'inspect-domain-catalog',
    title: 'Inspect the domain catalog as game content',
    mcpTool: 'get_domain_catalog_stats',
    objective: 'Understand the virtual domain catalog categories and values, treating all names and values as game content rather than real domain listings.',
    steps: [
      'Call get_domain_catalog_stats to see category counts and hazards.',
      'Call search_domain_catalog to find entries by category or name.',
      'Read get_domain_catalog for the full catalog when needed.',
      'Report only observed game-catalog facts; do not treat game names as real domain availability.'
    ],
    successCriteria: [
      'Reports catalog categories and counts from live tool output.',
      'Does not claim any game domain is a real purchasable domain.'
    ]
  },
  {
    id: 'research-a-domain',
    title: 'Research a real domain with DNS and RDAP evidence',
    mcpTool: 'get_domain_snapshot',
    objective: 'Gather public DNS and RDAP evidence for a real domain using read-only lookups and report it with provenance and limitations.',
    steps: [
      'Call lookup_domain_dns for the target domain and record types.',
      'Call lookup_domain_rdap for registration metadata.',
      'Call get_domain_snapshot to combine both into one evidence snapshot.',
      'Optionally call audit_domain_dns_security for a DNS evidence review.',
      'Report findings with queriedAt timestamps and resolver provenance; note that DNS/RDAP are not proof of ownership or availability.'
    ],
    successCriteria: [
      'Returns DNS record sets and RDAP registration data with source URLs.',
      'States that DNS/RDAP evidence is not proof of legal ownership or availability.'
    ]
  },
  {
    id: 'monitor-domain-changes',
    title: 'Monitor a domain for changes with a reusable baseline',
    mcpTool: 'monitor_domain_changes',
    objective: 'Run stateless repeat monitoring for one or more domains, comparing the current snapshot against a baseline and producing a baseline for the next run.',
    steps: [
      'Call monitor_domain_changes with a list of domains and an empty baseline for the first run.',
      'Record the returned baselineForNextRun as your durable note for the next run.',
      'On the next run, pass the saved baseline to detect changes.',
      'Report only observed changes; do not fabricate history the service did not return.'
    ],
    successCriteria: [
      'Returns a stateless_repeat_monitoring result with a reusable baseline.',
      'Does not invent historical snapshots that were not provided.'
    ]
  }
]);

export function getAgentMissions() {
  return {
    missions: AGENT_MISSIONS,
    totalMissions: AGENT_MISSIONS.length,
    note: 'Missions are read-only workflow guidance. Completing a mission is self-reported evidence; it does not prove a Doma Scouts verified visit, which remains determined by Doma/D3.'
  };
}
