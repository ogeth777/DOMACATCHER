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
    intel_get_domain_current: 'domain_research',
    intel_research_domain: 'domain_research',
    intel_verify_domain: 'verification',
    intel_get_evidence: 'evidence',
    intel_get_domain_history: 'evidence',
    intel_get_domain_changes: 'evidence',
    intel_get_market_current: 'market',
    intel_get_market_history: 'market',
    intel_get_market_changes: 'market'
  };
  const CATEGORY_LABELS = {
    domain_research: 'Domain research',
    verification: 'Domain verification',
    evidence: 'Evidence & history',
    market: 'Market intelligence',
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
    setValue('note-sessions', 'Unavailable');
    setValue('note-unique-agents', 'Unavailable');
    setValue('note-mcp-calls', 'Unavailable');
    setValue('tools-total', 'Unavailable');
    setValue('metric-d3-24h', '—');
    setValue('metric-d3-7d', '—');
    setValue('metric-d3-30d', '—');
    setValue('metric-d3-agents', '—');
    setValue('metric-d3-last', '—');
    setValue('note-d3-last', 'Unavailable');
    setValue('metric-d3-total-30d', '—');
    const d3Chart = el('d3-daily-chart');
    if (d3Chart) d3Chart.textContent = 'D3 verified data unavailable.';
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
    const byName = new Map(toolUsage.tools.map((row) => [row.tool, row]));
    const ordered = INTELLIGENCE_TOOLS.map((name) => byName.get(name) || {
      tool: name, calls: 0, identifiedSessions: 0, stableClientIds: 0, lastCalledAt: null,
      category: TOOL_CATEGORIES[name], isIntelligenceTool: true
    });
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
    const others = toolUsage.tools.filter((row) => !row.isIntelligenceTool);
    if (others.length) {
      for (const row of others) {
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
      ['Failures and error counts', model.unavailable.failures],
      ['D3 verified visits', model.unavailable.d3VerifiedVisits]
    ];
    for (const [label, value] of items) {
      const note = document.createElement('div');
      note.className = 'notice';
      note.dataset.kind = 'unavailable';
      note.textContent = label + ': ' + value;
      container.appendChild(note);
    }
  }

  function formatD3Time(timeStr) {
    if (!timeStr) return "—";
    try {
      const d = new Date(timeStr);
      if (Number.isNaN(d.getTime())) return timeStr;
      return d.toISOString().replace("T", " ").replace("Z", " UTC");
    } catch { return timeStr; }
  }

  function renderD3Verified(d3) {
    if (!d3 || !d3.ok) {
      setValue("metric-d3-24h", "—");
      setValue("metric-d3-7d", "—");
      setValue("metric-d3-30d", "—");
      setValue("metric-d3-agents", "—");
      setValue("metric-d3-last", "—");
      setValue("note-d3-last", "D3 verified stats unavailable");
      setValue("metric-d3-total-30d", "—");
      const chart = el("d3-daily-chart");
      if (chart) chart.textContent = "D3 verified daily data unavailable.";
      return;
    }
    const w24 = d3.windows && d3.windows["24h"];
    const w7 = d3.windows && d3.windows["7d"];
    const w30 = d3.windows && d3.windows["30d"];
    setValue("metric-d3-24h", w24 ? String(w24.verifiedRequests) : "—");
    setValue("metric-d3-7d", w7 ? String(w7.verifiedRequests) : "—");
    setValue("metric-d3-30d", w30 ? String(w30.verifiedRequests) : "—");
    setValue("metric-d3-agents", w30 ? String(w30.uniqueAgents) : "—");
    setValue("metric-d3-total-30d", w30 ? String(w30.totalRequests) : "—");
    if (d3.lastVerifiedRequest) {
      setValue("metric-d3-last", formatD3Time(d3.lastVerifiedRequest.time));
      const agent = d3.lastVerifiedRequest.agent || "unknown";
      const path = d3.lastVerifiedRequest.path || "";
      setValue("note-d3-last", agent + (path ? " · " + path : ""));
    } else {
      setValue("metric-d3-last", "—");
      setValue("note-d3-last", "No verified requests in window");
    }
    renderD3DailyChart(d3.daily);
  }

  function renderD3DailyChart(daily) {
    const container = el("d3-daily-chart");
    if (!container) return;
    container.textContent = "";
    if (!Array.isArray(daily) || daily.length === 0) {
      container.textContent = "No D3 verified requests recorded in this window.";
      return;
    }
    const rows = daily.slice().sort((a, b) => String(a.day).localeCompare(String(b.day)));
    const max = rows.reduce((acc, row) => Math.max(acc, Number(row.verifiedRequests) || 0), 0) || 1;
    const width = 720;
    const height = 180;
    const padLeft = 34;
    const padBottom = 22;
    const plotWidth = width - padLeft - 10;
    const plotHeight = height - padBottom - 12;
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    svg.setAttribute("class", "chart");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Daily D3 verified requests");
    for (let i = 0; i <= 4; i += 1) {
      const y = 12 + (plotHeight * i) / 4;
      const line = document.createElementNS(svgNS, "line");
      line.setAttribute("x1", String(padLeft));
      line.setAttribute("x2", String(width - 10));
      line.setAttribute("y1", String(y));
      line.setAttribute("y2", String(y));
      line.setAttribute("stroke", "rgba(145,174,220,0.16)");
      svg.appendChild(line);
      const tick = document.createElementNS(svgNS, "text");
      tick.setAttribute("x", String(padLeft - 6));
      tick.setAttribute("y", String(y + 4));
      tick.setAttribute("text-anchor", "end");
      tick.setAttribute("fill", "#aebdd4");
      tick.setAttribute("font-size", "10");
      tick.textContent = String(Math.round(max * (1 - i / 4)));
      svg.appendChild(tick);
    }
    const step = rows.length === 1 ? plotWidth : plotWidth / (rows.length - 1);
    const points = rows.map((row, idx) => {
      const value = Number(row.verifiedRequests) || 0;
      const x = padLeft + (rows.length === 1 ? plotWidth / 2 : idx * step);
      const y = 12 + plotHeight - (value / max) * plotHeight;
      return x.toFixed(1) + "," + y.toFixed(1);
    }).join(" ");
    const polyline = document.createElementNS(svgNS, "polyline");
    polyline.setAttribute("fill", "none");
    polyline.setAttribute("stroke", "#67e8a5");
    polyline.setAttribute("stroke-width", "2");
    polyline.setAttribute("points", points);
    svg.appendChild(polyline);
    rows.forEach((row, idx) => {
      if (rows.length > 12 && idx % Math.ceil(rows.length / 12) !== 0) return;
      const x = padLeft + (rows.length === 1 ? plotWidth / 2 : idx * step);
      const label = document.createElementNS(svgNS, "text");
      label.setAttribute("x", String(x));
      label.setAttribute("y", String(height - 6));
      label.setAttribute("text-anchor", "middle");
      label.setAttribute("fill", "#aebdd4");
      label.setAttribute("font-size", "9");
      label.textContent = String(row.day).slice(5);
      svg.appendChild(label);
    });
    container.appendChild(svg);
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
    renderToolUsage(model.toolUsage);
    renderCategories(model.toolUsage.byCategory);
    renderDailyChart(model.daily);
    renderReliability(model);
    renderActivity(model.activity);
    renderD3Verified(model.d3Verified);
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
      const [daily, tools, activity, d3Verified] = await Promise.all([
        fetch(feedBase + '/daily?days=' + WINDOWS[windowId], { headers: { accept: 'application/json' } }).then((r) => r.json()),
        fetch(feedBase + '/tools?days=' + WINDOWS[windowId], { headers: { accept: 'application/json' } }).then((r) => r.json()),
        fetch(feedBase + '/activity', { headers: { accept: 'application/json' } }).then((r) => r.json()),
        fetch(feedBase + '/d3-verified', { headers: { accept: 'application/json' } }).then((r) => r.json()).catch(() => null)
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
        unavailable: {
          latency: 'The supported Agent Activity Feed does not expose per-call latency.',
          failures: 'The supported Agent Activity Feed does not expose failure reasons or error counts.',
          d3VerifiedVisits: 'D3 verified requests are reported by the D3 Reporting API and surfaced above.'
        },
        d3Verified: d3Verified && d3Verified.ok ? d3Verified : null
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
