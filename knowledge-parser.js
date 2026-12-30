// Knowledge Vault HTML parser — pure, dependency-free, Worker-compatible.
//
// Parses the static HTML articles in knowledge/ into the structured article
// records used by the MCP Knowledge tools. Contains NO Node-only imports
// (no node:fs/node:path/node:url) so it can be bundled into a Cloudflare
// Worker alongside the MCP handler.
//
// This module is the single source of truth for article parsing. Both
// scripts/build-knowledge-index.mjs (build-time, Node) and knowledge-base.js
// (runtime, Node + Worker) import it, so the build-time index and the
// runtime index are derived from identical logic.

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
export const CANONICAL_CATEGORIES = Object.freeze([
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

// Parse a single Knowledge Vault article HTML file into a structured record.
// Every article is parsed independently and defensively: a malformed file
// yields a minimal record rather than throwing, so one bad article cannot
// break the whole index.
export function parseArticle(id, html) {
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

// Build the full Knowledge Vault index from an array of {id, html} records.
// Pure function — no filesystem access — used by both the build-time index
// generator and the runtime fallback.
export function buildArticleIndex(articleRecords) {
  const articles = articleRecords
    .map((item) => {
      try {
        return parseArticle(item.id, item.html);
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

  return {
    articles,
    categories,
    totalArticles: articles.length
  };
}
