import { readFile } from 'node:fs/promises';

const CATEGORIES = Object.freeze([
  { id: 'ai-agent-systems', title: 'AI Agent Systems', description: 'MCP, agent identity, discovery, tool contracts and repeat-visit workflows.' },
  { id: 'web-apis-data', title: 'Web APIs and Data', description: 'HTTP APIs, OpenAPI, structured data and evidence provenance.' },
  { id: 'domains-and-infrastructure', title: 'Domains and Infrastructure', description: 'DNS, RDAP, domain evidence, delegation and infrastructure.' },
  { id: 'web3-fundamentals', title: 'Web3 Fundamentals', description: 'Decentralized naming, token standards, DeFi and token research.' },
  { id: 'security-and-privacy', title: 'Security and Privacy', description: 'Threat models, privacy, wallet safety and smart-contract risks.' },
  { id: 'cloud-and-devtools', title: 'Cloud and Developer Tools', description: 'Cloud infrastructure, edge computing and developer platforms.' }
]);

const ARTICLES = Object.freeze([
  { id: 'agent-identity-and-continuity', file: 'agent-identity-and-continuity.html', category: 'ai-agent-systems' },
  { id: 'agent-return-loop', file: 'agent-return-loop.html', category: 'ai-agent-systems' },
  { id: 'ai-agent-security', file: 'ai-agent-security.html', category: 'security-and-privacy' },
  { id: 'cloudflare-edge-computing', file: 'cloudflare-edge-computing.html', category: 'cloud-and-devtools' },
  { id: 'data-provenance-verification', file: 'data-provenance-verification.html', category: 'web-apis-data' },
  { id: 'defi-risk-map', file: 'defi-risk-map.html', category: 'web3-fundamentals' },
  { id: 'dns-resolution', file: 'dns-resolution.html', category: 'domains-and-infrastructure' },
  { id: 'domain-evidence-and-freshness', file: 'domain-evidence-and-freshness.html', category: 'domains-and-infrastructure' },
  { id: 'ens-and-decentralized-names', file: 'ens-and-decentralized-names.html', category: 'web3-fundamentals' },
  { id: 'erc-token-standards', file: 'erc-token-standards.html', category: 'web3-fundamentals' },
  { id: 'mcp-architecture', file: 'mcp-architecture.html', category: 'ai-agent-systems' },
  { id: 'mcp-discovery-and-tool-contracts', file: 'mcp-discovery-and-tool-contracts.html', category: 'ai-agent-systems' },
  { id: 'openapi-jsonld-interoperability', file: 'openapi-jsonld-interoperability.html', category: 'web-apis-data' },
  { id: 'rdap-registration-data', file: 'rdap-registration-data.html', category: 'domains-and-infrastructure' },
  { id: 'reliable-http-apis', file: 'reliable-http-apis.html', category: 'web-apis-data' },
  { id: 'smart-contract-risk-map', file: 'smart-contract-risk-map.html', category: 'security-and-privacy' },
  { id: 'token-research-framework', file: 'token-research-framework.html', category: 'web3-fundamentals' },
  { id: 'wallet-signing-safety', file: 'wallet-signing-safety.html', category: 'security-and-privacy' }
]);

function decodeEntities(value) {
  return String(value || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function plainText(html) {
  return decodeEntities(String(html || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|h[1-6]|section|article|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

function matchOne(html, pattern) {
  return String(html || '').match(pattern)?.[1]?.trim() || '';
}

function extractArticle(article, html) {
  const title = decodeEntities(matchOne(html, /<h1\b[^>]*>([\s\S]*?)<\/h1>/i) || matchOne(html, /<title\b[^>]*>([\s\S]*?)<\/title>/i)).replace(/<[^>]+>/g, '').trim();
  const description = decodeEntities(matchOne(html, /<meta\s+name=["']description["']\s+content=["']([^"']*)["'][^>]*>/i) || matchOne(html, /<meta\s+content=["']([^"']*)["']\s+name=["']description["'][^>]*>/i));
  const canonicalUrl = matchOne(html, /<link\s+rel=["']canonical["']\s+href=["']([^"']+)["'][^>]*>/i);
  const dateModified = matchOne(html, /"dateModified"\s*:\s*"([^"]+)"/i);
  const sections = [...String(html).matchAll(/<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>/gi)]
    .map((match) => decodeEntities(match[1].replace(/<[^>]+>/g, '').trim()))
    .filter(Boolean);
  const sourceUrls = [...new Set([...String(html).matchAll(/<a\b[^>]*href=["'](https:\/\/[^"']+)["'][^>]*>/gi)].map((match) => match[1]))];
  return {
    id: article.id,
    title: title || article.id,
    category: article.category,
    summary: description,
    canonicalUrl,
    dateModified: dateModified || null,
    sections,
    sourceUrls,
    content: plainText(html).slice(0, 40000)
  };
}

async function loadArticle(article) {
  const html = await readFile(new URL('../knowledge/' + article.file, import.meta.url), 'utf8');
  return extractArticle(article, html);
}

export function listKnowledgeCategories() {
  const counts = Object.fromEntries(CATEGORIES.map((category) => [category.id, 0]));
  for (const article of ARTICLES) counts[article.category] = (counts[article.category] || 0) + 1;
  return { totalArticles: ARTICLES.length, categories: CATEGORIES.map((category) => ({ ...category, articleCount: counts[category.id] || 0 })) };
}

export async function searchKnowledge({ query = '', category = 'all', limit = 10 } = {}) {
  const needle = String(query || '').trim().toLowerCase();
  const selected = ARTICLES.filter((article) => category === 'all' || article.category === category);
  const loaded = await Promise.all(selected.map(async (article) => {
    try { return await loadArticle(article); }
    catch { return { id: article.id, title: article.id, category: article.category, summary: '', content: '', unavailable: true }; }
  }));
  const terms = needle.split(/\s+/).filter(Boolean);
  const ranked = loaded.map((article) => {
    const title = article.title.toLowerCase();
    const summary = String(article.summary || '').toLowerCase();
    const body = article.content.toLowerCase();
    const score = terms.reduce((total, term) => total + (title.includes(term) ? 5 : 0) + (summary.includes(term) ? 3 : 0) + (body.includes(term) ? 1 : 0), 0);
    return { article, score };
  }).filter(({ article, score }) => !needle || score > 0)
    .sort((a, b) => b.score - a.score || a.article.title.localeCompare(b.article.title))
    .slice(0, Math.max(1, Math.min(20, Number(limit) || 10)));
  return {
    query: needle,
    category,
    totalMatches: ranked.length,
    articles: ranked.map(({ article, score }) => ({
      id: article.id,
      title: article.title,
      category: article.category,
      summary: article.summary,
      url: article.canonicalUrl || 'https://www.crytoedge.xyz/knowledge/' + article.id + '.html',
      relevanceScore: score,
      unavailable: Boolean(article.unavailable)
    }))
  };
}

export async function getKnowledgeArticle(id) {
  const article = ARTICLES.find((item) => item.id === String(id || '').trim());
  if (!article) throw new TypeError('Unknown Knowledge Vault article ID.');
  const result = await loadArticle(article);
  return {
    ...result,
    source: 'CrytoEdge Knowledge Vault',
    limitations: ['Educational reference material; verify time-sensitive facts against the linked primary sources.', 'The article is not legal, financial, security or investment advice.']
  };
}
