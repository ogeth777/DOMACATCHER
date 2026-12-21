import { KNOWLEDGE_BASE, getKnowledgeArticle, getKnowledgeCategories, searchKnowledge } from '../knowledge-base.js';

const first = (value) => Array.isArray(value) ? value[0] : value;

export default function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
    res.status(405).json({ ok: false, error: 'Method Not Allowed', allowed: ['GET', 'OPTIONS'] });
    return;
  }

  const id = first(req.query?.id);
  if (id) {
    const article = getKnowledgeArticle(id);
    if (!article) { res.status(404).json({ ok: false, error: 'Article not found', id: String(id) }); return; }
    res.status(200).json({ ok: true, version: KNOWLEDGE_BASE.version, updatedAt: KNOWLEDGE_BASE.updatedAt, article });
    return;
  }

  const query = first(req.query?.q) || '';
  const category = first(req.query?.category) || 'all';
  const limit = first(req.query?.limit) || 12;
  const result = searchKnowledge({ query, category, limit });
  res.status(200).json({
    ok: true,
    title: KNOWLEDGE_BASE.title,
    description: KNOWLEDGE_BASE.description,
    version: KNOWLEDGE_BASE.version,
    updatedAt: KNOWLEDGE_BASE.updatedAt,
    totalArticles: KNOWLEDGE_BASE.articles.length,
    categories: getKnowledgeCategories(),
    ...result
  });
}
