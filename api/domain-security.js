import { auditDomainDnsSecurity, DomainInputError } from '../domain-intelligence.js';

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
        const result = await auditDomainDnsSecurity(domain);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ ok: true, ...result }));
    } catch (error) {
        res.statusCode = error instanceof DomainInputError ? 400 : 502;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({
            ok: false,
            error: error instanceof TypeError ? error.message : 'Domain security audit failed. Retry later.'
        }));
    }
}
