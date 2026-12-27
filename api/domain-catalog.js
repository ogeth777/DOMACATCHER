import { searchPublicDomainCatalog } from '../domain-catalog.js';

const ALLOWED_CATEGORIES = new Set(['all', 'common', 'rare', 'legendary', 'danger']);
const ALLOWED_SORTS = new Set(['points_desc', 'points_asc', 'name_asc']);

export default function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Accept, Content-Type');
  res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method Not Allowed' }));
    return;
  }

  try {
    const url = new URL(req.url || '/api/domain-catalog', 'https://www.crytoedge.xyz');
    const query = String(url.searchParams.get('q') || url.searchParams.get('query') || '').trim().slice(0, 80);
    const rawCategory = String(url.searchParams.get('category') || 'all').toLowerCase();
    const rawSort = String(url.searchParams.get('sort') || 'points_desc').toLowerCase();
    const parsedLimit = Number.parseInt(url.searchParams.get('limit') || '37', 10);

    const result = searchPublicDomainCatalog({
      query,
      category: ALLOWED_CATEGORIES.has(rawCategory) ? rawCategory : 'all',
      sort: ALLOWED_SORTS.has(rawSort) ? rawSort : 'points_desc',
      limit: Number.isFinite(parsedLimit) ? Math.max(1, Math.min(37, parsedLimit)) : 37
    });

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.statusCode = 200;
    res.end(JSON.stringify({
      ...result,
      api: 'https://www.crytoedge.xyz/api/domain-catalog',
      documentation: 'https://www.crytoedge.xyz/llms.txt#game-catalog'
    }));
  } catch {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.statusCode = 500;
    res.end(JSON.stringify({ error: 'The game domain catalog is temporarily unavailable.' }));
  }
}
