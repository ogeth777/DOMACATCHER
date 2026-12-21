import { getDomainSnapshot, DNS_RECORD_TYPES, DomainInputError } from '../domain-intelligence.js';

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Accept, Content-Type');
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');

    if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
    }
    if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET, OPTIONS');
        res.statusCode = 405;
        res.end('Method Not Allowed');
        return;
    }

    try {
        const domain = Array.isArray(req.query?.domain) ? req.query.domain[0] : req.query?.domain;
        const rawTypes = Array.isArray(req.query?.type) ? req.query.type : (req.query?.type ? String(req.query.type).split(',') : undefined);
        if (rawTypes && rawTypes.length > 5) throw new DomainInputError('Choose no more than five DNS record types.');
        if (rawTypes?.some(type => !DNS_RECORD_TYPES.includes(String(type).toUpperCase()))) {
            throw new DomainInputError('Unsupported DNS record type. Supported: ' + DNS_RECORD_TYPES.join(', '));
        }
        const snapshot = await getDomainSnapshot(domain, rawTypes?.map(type => String(type).toUpperCase()));
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ ok: true, ...snapshot }));
    } catch (error) {
        res.statusCode = error instanceof DomainInputError ? 400 : 502;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ ok: false, error: error instanceof TypeError ? error.message : 'Domain intelligence lookup failed. Retry later.' }));
    }
}
