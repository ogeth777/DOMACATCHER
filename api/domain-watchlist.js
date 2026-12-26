import { monitorDomainChanges } from '../domain-watchlist.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Accept, Content-Type');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    res.status(405).json({ ok: false, error: 'Method Not Allowed', allowed: ['POST', 'OPTIONS'] });
    return;
  }

  const contentLength = Number(req.headers?.['content-length'] || 0);
  if (contentLength > 50000) {
    res.status(413).json({ ok: false, error: 'Request body is too large. Send at most three domains and their compact baseline.' });
    return;
  }

  try {
    let body = req.body;
    if (typeof body === 'string') body = JSON.parse(body);
    if (!body && typeof req.on === 'function') {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 50000) throw new RangeError('Request body is too large.');
        chunks.push(chunk);
      }
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    }
    const result = await monitorDomainChanges(body);
    res.status(200).json({ ok: true, ...result });
  } catch (error) {
    const tooLarge = error instanceof RangeError;
    res.status(tooLarge ? 413 : 400).json({
      ok: false,
      error: String(error?.message || 'Invalid domain watchlist request.')
    });
  }
}
