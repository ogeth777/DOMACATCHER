// Knowledge Vault index for the DOMA CATCHER MCP handler.
//
// Provides read-only access to the Knowledge Vault articles for the MCP tools
// search_knowledge (with mode='categories') and get_knowledge_article, so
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
      'Explore the Knowledge Vault and return a structured reference for an agent. Complete by calling search_knowledge (mode=’categories’) and search_knowledge or get_knowledge_article.',
    tool: 'search_knowledge',
    steps: [
      "Call search_knowledge with mode='categories' to see the available categories.",
      'Call search_knowledge to find articles matching a topic.',
      'Call get_knowledge_article to retrieve the full article content.',
      'Report the reference material and its key points.'
    ]
  }
]);

export function getAgentMissions() {
  return {
    missions: AGENT_MISSIONS,
    totalMissions: AGENT_MISSIONS.length
  };
}
