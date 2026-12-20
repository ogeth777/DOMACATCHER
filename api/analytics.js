import { randomUUID } from 'node:crypto';

const ALLOWED_ORIGINS = new Set(['https://www.crytoedge.xyz', 'https://crytoedge.xyz']);
const ALLOWED_EVENTS = new Set([
    '$pageview',
    '$pageleave',
    'agent_hub_viewed',
    'agent_mission_opened',
    'agent_quickstart_opened',
    'agent_mcp_console_used',
    'game_round_started',
    'game_round_completed',
    'game_menu_opened',
    'leaderboard_opened',
    'browser_api_used'
]);

function safeProperties(input = {}, source = 'web') {
    const properties = {
        $lib: 'doma-catcher',
        $lib_version: '1.0.0',
        source
    };
    if (typeof input.page === 'string') properties.page = input.page.slice(0, 120).replace(/[^a-zA-Z0-9/_-]/g, '');
    if (typeof input.current_url === 'string') {
        try {
            const url = new URL(input.current_url);
            if (ALLOWED_ORIGINS.has(url.origin)) properties.$current_url = url.origin + url.pathname;
        } catch {}
    }
    if (typeof input.referrer === 'string') {
        try {
            properties.$referrer = new URL(input.referrer).origin;
        } catch {}
    }
    if (typeof input.session_id === 'string' && input.session_id.length <= 100) {
        properties.$session_id = input.session_id;
    }
    if (typeof input.method === 'string') properties.method = input.method.slice(0, 32);
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign']) {
        if (typeof input[key] === 'string') properties[key] = input[key].slice(0, 100);
    }
    if (typeof input.duration_ms === 'number' && Number.isFinite(input.duration_ms)) {
        properties.duration_ms = Math.max(0, Math.min(86400000, Math.round(input.duration_ms)));
    }
    return properties;
}

export default async function handler(req, res) {
    const origin = req.headers.origin || '';
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
        res.status(403).json({ error: 'Origin not allowed' });
        return;
    }
    if (req.method === 'GET') {
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json({
            service: 'doma-catcher-analytics',
            ready: Boolean(process.env.POSTHOG_PROJECT_TOKEN && process.env.DOMA_ANALYTICS_URL && process.env.DOMA_ANALYTICS_SECRET),
            posthogConfigured: Boolean(process.env.POSTHOG_PROJECT_TOKEN),
            activityRelayConfigured: Boolean(process.env.DOMA_ANALYTICS_URL && process.env.DOMA_ANALYTICS_SECRET)
        });
        return;
    }
    if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Origin', origin || 'https://www.crytoedge.xyz');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.status(204).end();
        return;
    }
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST, OPTIONS');
        res.status(405).json({ error: 'Method not allowed' });
        return;
    }
    let body = req.body;
    if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { body = null; }
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ error: 'Invalid payload' });
        return;
    }
    const event = typeof body.event === 'string' ? body.event : '';
    const source = typeof body.source === 'string' ? body.source : 'web';
    if (!['web', 'browser_api'].includes(source)) {
        res.status(400).json({ error: 'Source not allowed' });
        return;
    }
    if (event === 'browser_api_used' && source !== 'browser_api') {
        res.status(400).json({ error: 'Invalid source for browser API event' });
        return;
    }
    if (!ALLOWED_EVENTS.has(event)) {
        res.status(400).json({ error: 'Event not allowed' });
        return;
    }
    const token = process.env.POSTHOG_PROJECT_TOKEN;
    if (!token) {
        res.status(503).json({ error: 'Analytics is not configured' });
        return;
    }
    const distinctId = typeof body.distinct_id === 'string' && body.distinct_id.length >= 8 && body.distinct_id.length <= 160
        ? body.distinct_id
        : randomUUID();
    if (source === 'browser_api' && process.env.DOMA_ANALYTICS_URL) {
        try {
            const activityResponse = await fetch(process.env.DOMA_ANALYTICS_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Origin': 'https://www.crytoedge.xyz' },
                body: JSON.stringify({ event, source, distinct_id: distinctId, method: body.properties?.method, properties: safeProperties(body.properties, source) }),
                signal: AbortSignal.timeout(900)
            });
            if (activityResponse.ok) {
                res.status(202).json({ ok: true, activityStored: true });
                return;
            }
        } catch { /* Continue with PostHog even if the optional D1 activity write fails. */ }
    }
    try {
        const response = await fetch('https://eu.i.posthog.com/capture/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                api_key: token,
                event,
                distinct_id: distinctId,
                properties: safeProperties(body.properties, source),
                timestamp: new Date().toISOString()
            }),
            signal: AbortSignal.timeout(1800)
        });
        if (!response.ok) {
            res.status(502).json({ error: 'Analytics provider rejected the event' });
            return;
        }
        res.status(202).json({ ok: true });
    } catch {
        res.status(503).json({ error: 'Analytics is temporarily unavailable' });
    }
}
