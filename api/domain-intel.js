import { getDomainSnapshot, isDomainInputError } from '../domain-intelligence.js';

const first = (value) => Array.isArray(value) ? value[0] : value;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Accept, Content-Type');
  res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
    res.status(405).json({ ok: false, error: 'Method Not Allowed', allowed: ['GET', 'OPTIONS'] });
    return;
  }

  try {
    const domain = first(req.query?.domain) || '';
    const rawTypes = Array.isArray(req.query?.type) ? req.query.type : req.query?.type ? [req.query.type] : undefined;
    const recordTypes = rawTypes?.flatMap((value) => String(value).split(',')).filter(Boolean);
    const snapshot = await getDomainSnapshot(domain, recordTypes);
    res.status(200).json({ ok: true, ...snapshot });
  } catch (error) {
    const badInput = isDomainInputError(error);
    res.status(badInput ? 400 : 502).json({
      ok: false,
      error: badInput ? error.message : 'Domain intelligence lookup failed. Retry later.'
    });
  }
}
