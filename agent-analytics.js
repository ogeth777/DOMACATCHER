(function () {
  'use strict';

  // Real, existing read-only analytics feed. No alternate endpoint is invented.
  const DEFAULT_FEED_BASE = 'https://domacatcher-agent-feed.aleksandrovich-nft.workers.dev';
  const WINDOWS = { '24h': 1, '7d': 7, '30d': 30 };
  const INTELLIGENCE_TOOLS = [
    'intel_get_domain_current',
    'intel_get_domain_history',
    'intel_get_domain_changes',
    'intel_verify_domain',
    'intel_get_evidence',
    'intel_research_domain',
    'intel_get_market_current',
    'intel_get_market_history',
    'intel_get_market_changes'
  ];
  const TOOL_CATEGORIES = {
    // Intelligence (staged) tools
    intel_get_domain_current: 'domain_research',
    intel_research_domain: 'domain_research',
    intel_verify_domain: 'verification',
    intel_get_evidence: 'evidence',
    intel_get_domain_history: 'evidence',
    intel_get_domain_changes: 'evidence',
    intel_get_market_current: 'market',
    intel_get_market_history: 'market',
    intel_get_market_changes: 'market',
    // Production DOMA CATCHER tools — game & catalog
    get_game_overview: 'game',
    get_game_rules: 'game',
    get_agent_playbook: 'game',
    get_agent_resources: 'game',
    get_agent_challenge: 'game',
    get_agent_quickstart: 'game',
    get_agent_missions: 'game',
    get_domain_catalog: 'catalog',
    search_domain_catalog: 'catalog',
    get_domain_catalog_stats: 'catalog',
    // Production DOMA CATCHER tools — DNS/RDAP research
    lookup_domain_dns: 'dns_research',
    lookup_domain_rdap: 'dns_research',
    get_domain_snapshot: 'dns_research',
    audit_domain_dns_security: 'dns_research',
    monitor_domain_changes: 'monitoring',
    // Production DOMA CATCHER tools — knowledge
    list_knowledge_categories: 'knowledge',
    search_knowledge: 'knowledge',
    get_knowledge_article: 'knowledge'
  };
  const CATEGORY_LABELS = {
    domain_research: 'Domain research',
    verification: 'Domain verification',
    evidence: 'Evidence & history',
    market: 'Market intelligence',
    game: 'Game & missions',
    catalog: 'Domain catalog',
    dns_research: 'DNS/RDAP research',
    monitoring: 'Change monitoring',
    knowledge: 'Knowledge Vault',
    other: 'Other tools'
  };

  const el = (id) => document.getElementById(id);
  let feedBase = DEFAULT_FEED_BASE;
  let activeWindow = '30d';
  let lastModel = null;

  function resolveFeedBase() {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get('feed');
    if (!requested) return DEFAULT_FEED_BASE;
    try {
      const url = new URL(requested);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return DEFAULT_FEED_BASE;
      return url.origin;
    } catch {
      return DEFAULT_FEED_BASE;
    }
  }

  function setStatus(text, state) {
    const dot = el('status-dot');
    const label = el('status-text');
    if (dot) dot.dataset.state = state;
    if (label) label.textContent = text;
  }

  function setValue(id, value) {
    const node = el(id);
    if (node) node.textContent = value;
  }

  function textRow(cellCount, message) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = cellCount;
    cell.className = 'loading';
    cell.textContent = message;
    row.appendChild(cell);
    return row;
  }

  function renderUnavailable(model) {
    setValue('metric-sessions', '—');
    setValue('metric-unique-agents', '—');
    setValue('metric-mcp-calls', '—');
    setValue('metric-mcp-unattributed', '—');
    setValue('metric-browser', '—');
    setValue('metric-pageviews', '—');
    setValue('metric-d3-verified', '—');
    renderD3Agents(null);
    setValue('note-d3-verified', 'D3 reporting feed unavailable');
    setValue('note-sessions', 'Unavailable');
    setValue('note-unique-agents', 'Unavailable');
    setValue('note-mcp-calls', 'Unavailable');
    setValue('tools-total', 'Unavailable');
    const bars = el('tool-bars');
    if (bars) bars.textContent = 'Tool usage is unavailable because the analytics feed did not respond.';
    const categories = el('category-bars');
    if (categories) categories.textContent = 'Capability usage is unavailable.';
    const chart = el('daily-chart');
    if (chart) chart.textContent = 'Daily activity is unavailable.';
    const reliability = el('reliability');
    if (reliability) {
      reliability.textContent = '';
      const note = document.createElement('div');
      note.className = 'notice';
      note.dataset.kind = 'unavailable';
      note.textContent = model.unavailableReason || 'Analytics feed unavailable.';
      reliability.appendChild(note);
    }
    const toolRows = el('tool-rows');
    if (toolRows) {
      toolRows.textContent = '';
      toolRows.appendChild(textRow(6, 'Tool usage unavailable.'));
    }
    const activityRows = el('activity-rows');
    if (activityRows) {
      activityRows.textContent = '';
      activityRows.appendChild(textRow(4, 'Recent events unavailable.'));
    }
  }

  function renderBarRow(container, label, value, max) {
    const row = document.createElement('div');
    row.className = 'bar-row';
    const name = document.createElement('span');
    name.textContent = label;
    const track = document.createElement('span');
    track.className = 'bar-track';
    const fill = document.createElement('span');
    fill.className = 'bar-fill';
    const width = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
    fill.style.width = width + '%';
    track.appendChild(fill);
    const metric = document.createElement('span');
    metric.className = 'bar-value';
    metric.textContent = String(value);
    row.appendChild(name);
    row.appendChild(track);
    row.appendChild(metric);
    container.appendChild(row);
  }

  function renderToolUsage(toolUsage) {
    const bars = el('tool-bars');
    const rows = el('tool-rows');
    if (!bars || !rows) return;
    bars.textContent = '';
    rows.textContent = '';
    // Build a complete ordered list: all production + Intelligence tools
    // that have usage, plus any unknown tool, sorted by calls descending.
    const byName = new Map(toolUsage.tools.map((row) => [row.tool, row]));
    const knownNames = [
      ...INTELLIGENCE_TOOLS,
      'get_game_overview', 'get_game_rules', 'get_agent_playbook',
      'get_agent_resources', 'get_agent_challenge', 'get_agent_quickstart',
      'get_agent_missions', 'get_domain_catalog', 'search_domain_catalog',
      'get_domain_catalog_stats', 'lookup_domain_dns', 'lookup_domain_rdap',
      'get_domain_snapshot', 'audit_domain_dns_security',
      'monitor_domain_changes', 'list_knowledge_categories',
      'search_knowledge', 'get_knowledge_article'
    ];
    const ordered = knownNames
      .map((name) => byName.get(name) || {
        tool: name, calls: 0, identifiedSessions: 0, stableClientIds: 0,
        lastCalledAt: null, category: TOOL_CATEGORIES[name], isIntelligenceTool: INTELLIGENCE_TOOLS.includes(name)
      })
      .filter((row) => row.calls > 0 || row.identifiedSessions > 0 || row.stableClientIds > 0)
      .sort((a, b) => b.calls - a.calls);
    // Include any tool the feed returned that we did not enumerate above.
    for (const row of toolUsage.tools) {
      if (!ordered.find((r) => r.tool === row.tool)) {
        ordered.push({ ...row, category: TOOL_CATEGORIES[row.tool] || 'other' });
      }
    }
    const max = ordered.reduce((acc, row) => Math.max(acc, row.calls), 0);
    for (const row of ordered) renderBarRow(bars, row.tool, row.calls, max);

    for (const row of ordered) {
      const tr = document.createElement('tr');
      const cells = [
        row.tool,
        CATEGORY_LABELS[row.category] || row.category,
        String(row.calls),
        String(row.identifiedSessions),
        String(row.stableClientIds),
        row.lastCalledAt || '—'
      ];
      for (const value of cells) {
        const td = document.createElement('td');
        td.textContent = value;
        tr.appendChild(td);
      }
      rows.appendChild(tr);
    }
    const remaining = toolUsage.tools.filter((row) => !ordered.find((r) => r.tool === row.tool));
    if (remaining.length) {
      for (const row of remaining) {
        const tr = document.createElement('tr');
        const cells = [row.tool, CATEGORY_LABELS.other, String(row.calls), String(row.identifiedSessions), String(row.stableClientIds), row.lastCalledAt || '—'];
        for (const value of cells) {
          const td = document.createElement('td');
          td.textContent = value;
          tr.appendChild(td);
        }
        rows.appendChild(tr);
      }
    }
    setValue('tools-total', 'Intelligence tool calls: ' + toolUsage.intelligenceToolCalls + ' · all tool calls: ' + toolUsage.total);
  }

  function renderCategories(byCategory) {
    const container = el('category-bars');
    if (!container) return;
    container.textContent = '';
    const entries = Object.keys(CATEGORY_LABELS).map((key) => [CATEGORY_LABELS[key], byCategory[key] || 0]);
    const max = entries.reduce((acc, [, value]) => Math.max(acc, value), 0);
    for (const [label, value] of entries) renderBarRow(container, label, value, max);
  }

  function renderDailyChart(daily) {
    const container = el('daily-chart');
    if (!container) return;
    container.textContent = '';
    if (!Array.isArray(daily) || daily.length === 0) {
      container.textContent = 'No daily activity recorded in this window.';
      setValue('daily-coverage', 'No data in window');
      return;
    }
    const rows = daily.slice().sort((a, b) => String(a.day).localeCompare(String(b.day)));
    const max = rows.reduce((acc, row) => Math.max(acc, Number(row.mcpToolCalls) || 0, Number(row.browserApiActions) || 0), 0) || 1;
    const width = 720;
    const height = 180;
    const padLeft = 34;
    const padBottom = 22;
    const plotWidth = width - padLeft - 10;
    const plotHeight = height - padBottom - 12;
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    svg.setAttribute('class', 'chart');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Daily MCP and browser API activity');
    for (let i = 0; i <= 4; i += 1) {
      const y = 12 + (plotHeight * i) / 4;
      const line = document.createElementNS(svgNS, 'line');
      line.setAttribute('x1', String(padLeft));
      line.setAttribute('x2', String(width - 10));
      line.setAttribute('y1', String(y));
      line.setAttribute('y2', String(y));
      line.setAttribute('stroke', 'rgba(145,174,220,0.16)');
      svg.appendChild(line);
      const tick = document.createElementNS(svgNS, 'text');
      tick.setAttribute('x', String(padLeft - 6));
      tick.setAttribute('y', String(y + 4));
      tick.setAttribute('text-anchor', 'end');
      tick.setAttribute('fill', '#aebdd4');
      tick.setAttribute('font-size', '10');
      tick.textContent = String(Math.round(max * (1 - i / 4)));
      svg.appendChild(tick);
    }
    const step = rows.length === 1 ? plotWidth : plotWidth / (rows.length - 1);
    const points = (key) => rows.map((row, idx) => {
      const value = Number(row[key]) || 0;
      const x = padLeft + (rows.length === 1 ? plotWidth / 2 : idx * step);
      const y = 12 + plotHeight - (value / max) * plotHeight;
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    const mcpLine = document.createElementNS(svgNS, 'polyline');
    mcpLine.setAttribute('fill', 'none');
    mcpLine.setAttribute('stroke', '#22D3EE');
    mcpLine.setAttribute('stroke-width', '2');
    mcpLine.setAttribute('points', points('mcpToolCalls'));
    svg.appendChild(mcpLine);
    const browserLine = document.createElementNS(svgNS, 'polyline');
    browserLine.setAttribute('fill', 'none');
    browserLine.setAttribute('stroke', '#8B5CF6');
    browserLine.setAttribute('stroke-width', '2');
    browserLine.setAttribute('points', points('browserApiActions'));
    svg.appendChild(browserLine);
    rows.forEach((row, idx) => {
      if (rows.length > 12 && idx % Math.ceil(rows.length / 12) !== 0) return;
      const x = padLeft + (rows.length === 1 ? plotWidth / 2 : idx * step);
      const label = document.createElementNS(svgNS, 'text');
      label.setAttribute('x', String(x));
      label.setAttribute('y', String(height - 6));
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('fill', '#aebdd4');
      label.setAttribute('font-size', '9');
      label.textContent = String(row.day).slice(5);
      svg.appendChild(label);
    });
    container.appendChild(svg);
    setValue('daily-coverage', rows.length + ' day(s) with recorded activity');
  }

  function renderReliability(model) {
    const container = el('reliability');
    if (!container) return;
    container.textContent = '';
    const items = [
      ['Per-call latency', model.unavailable.latency],
      ['Failures and error counts', model.unavailable.failures]
    ];
    for (const [label, value] of items) {
      const note = document.createElement('div');
      note.className = 'notice';
      note.dataset.kind = 'unavailable';
      note.textContent = label + ': ' + value;
      container.appendChild(note);
    }
  }

  function renderActivity(activity) {
    const rows = el('activity-rows');
    if (!rows) return;
    rows.textContent = '';
    if (!Array.isArray(activity) || activity.length === 0) {
      rows.appendChild(textRow(4, 'No activity events recorded.'));
      return;
    }
    for (const evt of activity.slice(0, 20)) {
      const tr = document.createElement('tr');
      const cells = [evt.created_at || '—', evt.source || '—', evt.event_name || evt.event || '—', evt.tool_name || '—'];
      for (const value of cells) {
        const td = document.createElement('td');
        td.textContent = value;
        tr.appendChild(td);
      }
      rows.appendChild(tr);
    }
  }

  function renderD3Agents(report) {
    const rows = el('d3-agent-rows');
    const total = el('d3-agent-total');
    const note = el('d3-agent-note');
    if (!rows || !total || !note) return;
    rows.textContent = '';

    if (!report || report.available !== true) {
      total.textContent = 'Unavailable';
      note.textContent = report?.reason || 'D3 per-agent aggregate is unavailable.';
      rows.appendChild(textRow(3, 'D3 per-agent aggregate unavailable.'));
      return;
    }

    const agents = Array.isArray(report.agents) ? report.agents : [];
    total.textContent = (Number(report.totalAgentsSeen) || agents.length).toLocaleString() +
      ' labels · ' + (Number(report.requestsScanned) || 0).toLocaleString() + ' requests';
    note.textContent = report.note ||
      'D3 returns aggregate request counts by observed label only. Per-agent trust classification is not included.';

    if (agents.length === 0) {
      rows.appendChild(textRow(3, 'No agent labels were returned for this window.'));
      return;
    }

    for (const agent of agents.slice(0, 100)) {
      const row = document.createElement('tr');
      const values = [
        String(agent.label || agent.slug || 'unknown'),
        (Number(agent.requests) || 0).toLocaleString(),
        (Number(agent.impersonatorRequests) || 0).toLocaleString()
      ];
      for (const value of values) {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.appendChild(cell);
      }
      rows.appendChild(row);
    }
  }

  function render(model) {
    lastModel = model;
    if (!model.ok) {
      setStatus('Agent analytics unavailable: ' + (model.unavailableReason || 'unknown'), 'error');
      renderUnavailable(model);
      return;
    }
    setValue('metric-sessions', String(model.agentSessions.value));
    setValue('note-sessions', model.agentSessions.note);
    setValue('metric-unique-agents', String(model.uniqueAgents.value));
    setValue('note-unique-agents', model.uniqueAgents.note);
    setValue('metric-mcp-calls', String(model.observed.mcpToolCalls));
    setValue('note-mcp-calls', model.agentSessions.callsWithoutSessionId + ' call(s) without a session hash');
    setValue('metric-mcp-unattributed', String(model.observed.mcpCallsWithoutSessionId));
    setValue('metric-browser', String(model.observed.browserApiActions));
    setValue('metric-pageviews', String(model.observed.aggregatePageViews));
    const d3 = model.d3VerifiedVisits || { available: false, reason: 'D3 reporting feed unavailable.' };
    setValue('metric-d3-verified', d3.available ? String(d3.value) : '—');
    setValue('note-d3-verified', d3.available
      ? 'Verified requests · D3 source · last: ' + (d3.lastVerifiedAt || 'not yet recorded') + (d3.truncated ? ' · result capped at 1,000' : '')
      : (d3.reason || 'Requires a separate D3 Reporting key with Usage read access.'));
    renderD3Agents(model.d3AgentUsage);
    renderToolUsage(model.toolUsage);
    renderCategories(model.toolUsage.byCategory);
    renderDailyChart(model.daily);
    renderReliability(model);
    renderActivity(model.activity);
    setStatus('Loaded ' + (model.windowDays || '?') + '-day agent analytics window.', 'ok');
  }

  async function load(windowId) {
    activeWindow = windowId;
    for (const btn of document.querySelectorAll('.window-btn')) {
      btn.setAttribute('aria-pressed', btn.dataset.window === windowId ? 'true' : 'false');
    }
    setStatus('Loading ' + windowId + ' agent analytics…', 'loading');
    try {
      const res = await fetch(feedBase + '/overview?days=' + WINDOWS[windowId], { headers: { accept: 'application/json' } });
      const overview = await res.json();
      const [daily, tools, activity, d3, d3Agents] = await Promise.all([
        fetch(feedBase + '/daily?days=' + WINDOWS[windowId], { headers: { accept: 'application/json' } }).then((r) => r.json()),
        fetch(feedBase + '/tools?days=' + WINDOWS[windowId], { headers: { accept: 'application/json' } }).then((r) => r.json()),
        fetch(feedBase + '/activity', { headers: { accept: 'application/json' } }).then((r) => r.json()),
        fetch(feedBase + '/d3-verified?days=' + WINDOWS[windowId], { headers: { accept: 'application/json' } }).then((r) => r.json()).catch(() => ({ ok: false, available: false, reason: 'D3 reporting feed could not be reached.' })),
        fetch(feedBase + '/d3-agents?days=' + WINDOWS[windowId], { headers: { accept: 'application/json' } }).then((r) => r.json()).catch(() => ({ ok: false, available: false, reason: 'D3 per-agent aggregate could not be reached.' }))
      ]);
      if (!res.ok || overview?.ok !== true) {
        render({ ok: false, unavailableReason: 'The analytics feed returned HTTP ' + res.status + '.' });
        return;
      }
      render({
        ok: true,
        unavailableReason: null,
        windowDays: overview.windowDays,
        observed: {
          mcpToolCalls: Number(overview.observed?.mcpToolCalls) || 0,
          identifiedMcpSessions: Number(overview.observed?.identifiedMcpSessions) || 0,
          mcpCallsWithoutSessionId: Number(overview.observed?.mcpCallsWithoutSessionId) || 0,
          browserApiActions: Number(overview.observed?.browserApiActions) || 0,
          aggregatePageViews: Number(overview.observed?.aggregatePageViews) || 0
        },
        agentSessions: {
          value: Number(overview.returnSignals?.mcpSessionsObserved) || Number(overview.observed?.identifiedMcpSessions) || 0,
          callsWithoutSessionId: Number(overview.observed?.mcpCallsWithoutSessionId) || 0,
          note: 'Distinct non-null MCP session hashes; a session is not a verified autonomous agent.'
        },
        uniqueAgents: {
          value: Number(overview.returnSignals?.stableClientIdsObserved) || 0,
          note: 'Distinct keyed hashes from caller-provided random X-Doma-Agent-Id values; unattributed callers are not counted.'
        },
        toolUsage: {
          total: Number(tools?.tools?.reduce((sum, row) => sum + (Number(row.calls) || 0), 0)) || 0,
          intelligenceToolCalls: Number(tools?.tools?.filter((row) => INTELLIGENCE_TOOLS.includes(row.tool_name)).reduce((sum, row) => sum + (Number(row.calls) || 0), 0)) || 0,
          byCategory: buildCategories(tools?.tools || []),
          tools: (tools?.tools || []).map((row) => ({
            tool: row.tool_name,
            calls: Number(row.calls) || 0,
            identifiedSessions: Number(row.identified_sessions) || 0,
            stableClientIds: Number(row.stable_client_ids) || 0,
            lastCalledAt: row.last_called_at || null,
            category: TOOL_CATEGORIES[row.tool_name] || 'other',
            isIntelligenceTool: INTELLIGENCE_TOOLS.includes(row.tool_name)
          }))
        },
        daily: daily?.daily || [],
        activity: activity?.activity || [],
        d3VerifiedVisits: {
          available: d3?.ok === true && d3?.available === true,
          value: Number(d3?.verifiedRequests) || 0,
          lastVerifiedAt: d3?.lastVerifiedAt || null,
          truncated: d3?.truncated === true,
          reason: d3?.reason || (d3?.ok === false ? 'D3 reporting API returned an error.' : 'Requires a separate D3 Reporting key with Usage read access.')
        },
        d3AgentUsage: {
          available: d3Agents?.ok === true && d3Agents?.available === true,
          totalAgentsSeen: Number(d3Agents?.totalAgentsSeen) || 0,
          requestsScanned: Number(d3Agents?.requestsScanned) || 0,
          agents: Array.isArray(d3Agents?.agents) ? d3Agents.agents : [],
          reason: d3Agents?.reason || null,
          note: d3Agents?.note || null
        },
        unavailable: {
          latency: 'The supported Agent Activity Feed does not expose per-call latency.',
          failures: 'The supported Agent Activity Feed does not expose failure reasons or error counts.'
        }
      });
    } catch (err) {
      render({ ok: false, unavailableReason: String(err?.message || err).slice(0, 160) });
    }
  }

  function buildCategories(toolRows) {
    const byCategory = { domain_research: 0, verification: 0, evidence: 0, market: 0, other: 0 };
    for (const row of toolRows) {
      const category = TOOL_CATEGORIES[row.tool_name] || 'other';
      byCategory[category] = (byCategory[category] || 0) + (Number(row.calls) || 0);
    }
    return byCategory;
  }

  document.addEventListener('DOMContentLoaded', () => {
    feedBase = resolveFeedBase();
    for (const btn of document.querySelectorAll('.window-btn')) {
      btn.addEventListener('click', () => load(btn.dataset.window));
    }
    load(activeWindow);
  });
})();
