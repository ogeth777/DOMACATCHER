#!/usr/bin/env node
/**
 * Build-time RSS feed generator for the CrytoEdge Knowledge Vault.
 *
 * Emits `rss.xml` — a standard RSS 2.0 feed of the Knowledge Vault
 * articles, so RSS readers and content-discovery agents can subscribe
 * to fresh reference material. Free content-distribution channel.
 *
 * Articles have no per-article publish dates in the source index, so
 * the feed uses a build timestamp and is regenerated on each run. The
 * feed is intentionally minimal and honest: it lists what exists.
 *
 * Run with: node scripts/build-rss-feed.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ARTICLES_PATH = join(ROOT, 'knowledge-articles.json');
const OUT_PATH = join(ROOT, 'rss.xml');

const SITE = {
  title: 'CrytoEdge Knowledge Vault',
  description:
    'Read-only, source-linked reference articles for AI agents: DNS, RDAP, MCP, Web3, security, data provenance and edge computing.',
  url: 'https://www.crytoedge.xyz',
};

function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function main() {
  const data = JSON.parse(readFileSync(ARTICLES_PATH, 'utf8'));
  const articles = data.articles || [];
  const buildDate = new Date().toUTCString();
  const nowRfc822 = new Date().toUTCString();

  const items = articles.map((article) => {
    const title = article.title || article.id;
    const link = (article.url || `${SITE.url}/knowledge/${article.id}.html`).trim();
    const description = escapeXml(article.description || '');
    return [
      '    <item>',
      `      <title>${escapeXml(title)}</title>`,
      `      <link>${escapeXml(link)}</link>`,
      `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
      `      <description>${description}</description>`,
      `      <pubDate>${nowRfc822}</pubDate>`,
      '    </item>',
    ].join('\n');
  }).join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(SITE.title)}</title>
    <link>${escapeXml(SITE.url)}</link>
    <description>${escapeXml(SITE.description)}</description>
    <language>en</language>
    <lastBuildDate>${buildDate}</lastBuildDate>
    <atom:link href="${escapeXml(SITE.url + '/rss.xml')}" rel="self" type="application/rss+xml"/>
${items}
  </channel>
</rss>
`;

  writeFileSync(OUT_PATH, xml, 'utf8');
  console.log(`RSS feed generated: ${articles.length} articles -> ${OUT_PATH}`);
}

main();
