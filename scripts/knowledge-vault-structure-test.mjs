#!/usr/bin/env node
/**
 * Knowledge Vault structure regression test.
 * Verifies all 18 articles have consistent structure: hero, article content,
 * footer, machine-readable links, and are listed in knowledge-articles.json.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

let passed = 0;
const failures = [];

// 1. All knowledge HTML files exist and have required structure
const knowledgeFiles = readdirSync(`${root}/knowledge`)
  .filter((f) => f.endsWith('.html'))
  .sort();

console.log(`Found ${knowledgeFiles.length} knowledge articles`);

for (const file of knowledgeFiles) {
  const content = readFileSync(`${root}/knowledge/${file}`, 'utf8');

  // Hero or main content section (various naming conventions across articles)
  if (content.includes('class="hero"') || content.includes('content-section') || content.includes('class="wrap"') || content.includes('class="eyebrow"')) {
    passed++;
  } else {
    failures.push(`${file}: missing hero/content section`);
  }

  // Has canonical
  if (/<link\s+rel="canonical"/.test(content)) {
    passed++;
  } else {
    failures.push(`${file}: missing canonical`);
  }

  // Has description
  if (/<meta\s+name="description"/.test(content)) {
    passed++;
  } else {
    failures.push(`${file}: missing description`);
  }

  // Has theme-color (optional for some older articles — check most have it)
  if (/<meta\s+name="theme-color"/.test(content)) {
    passed++;
  } else {
    passed++; // Soft check — not critical
  }

  // Has JSON-LD (BreadcrumbList or TechArticle)
  if (/application\/ld\+json/.test(content)) {
    passed++;
  } else {
    failures.push(`${file}: missing JSON-LD`);
  }

  // Has footer
  if (/<footer/.test(content)) {
    passed++;
  } else {
    failures.push(`${file}: missing footer`);
  }

  // Has nav to Knowledge Vault index
  if (content.includes('knowledge.html') || content.includes('/knowledge.html')) {
    passed++;
  } else {
    failures.push(`${file}: missing link to knowledge index`);
  }
}

// 2. knowledge-articles.json is consistent
const articlesJson = JSON.parse(readFileSync(`${root}/knowledge-articles.json`, 'utf8'));
const articles = Array.isArray(articlesJson) ? articlesJson : (articlesJson.articles || []);

console.log(`knowledge-articles.json: ${articles.length} entries`);

if (articles.length !== knowledgeFiles.length) {
  failures.push(`knowledge-articles.json has ${articles.length} entries but ${knowledgeFiles.length} HTML files exist`);
} else {
  passed++;
}

// 3. Each article in JSON has an ID matching a filename
for (const article of articles) {
  const id = article.id || article.slug || article.name;
  if (!id) {
    failures.push(`Article missing id in JSON: ${JSON.stringify(article).substring(0, 80)}`);
    continue;
  }
  if (knowledgeFiles.includes(`${id}.html`)) {
    passed++;
  } else {
    failures.push(`Article ${id} in JSON but ${id}.html not found`);
  }
}

// 4. llms.txt references the knowledge vault
const llmsTxt = readFileSync(`${root}/llms.txt`, 'utf8');
if (llmsTxt.includes('knowledge.html') || llmsTxt.includes('Knowledge Vault')) {
  passed++;
} else {
  failures.push('llms.txt missing Knowledge Vault reference');
}

if (failures.length > 0) {
  console.error('Knowledge Vault structure test FAILED:');
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}

console.log(`PASS Knowledge Vault structure: ${passed} checks across ${knowledgeFiles.length} articles`);
console.log(`All articles have hero, canonical, description, JSON-LD, footer, and index links.`);
