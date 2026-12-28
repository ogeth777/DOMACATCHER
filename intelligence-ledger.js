(function () {
  const LEDGER_BASE = '/api/domain-ledger';

  function el(id) {
    return document.getElementById(id);
  }

  function renderJson(targetId, payload, state = 'ok') {
    const node = el(targetId);
    if (!node) return;
    node.dataset.state = state;
    node.textContent = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
  }

  function setStatus(targetId, message, state = 'info') {
    const node = el(targetId);
    if (!node) return;
    node.dataset.state = state;
    node.textContent = message;
  }

  async function requestJson(url, options = {}) {
    const res = await fetch(url, {
      ...options,
      headers: {
        accept: 'application/json',
        ...(options.headers || {})
      }
    });
    const text = await res.text();
    let body;
    try { body = JSON.parse(text); }
    catch { body = { status: 'error', error: { message: 'Non-JSON response (HTTP ' + res.status + ')' } }; }
    return { ok: res.ok, status: res.status, body };
  }

  function bindResearch() {
    const form = el('ledgerResearchForm');
    if (!form) return;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const domain = (el('researchDomain')?.value || '').trim();
      const store = Boolean(el('researchStore')?.checked);
      if (!domain) return;
      setStatus('researchStatus', 'Querying public domain intelligence...', 'loading');
      renderJson('researchOutput', '', 'loading');
      try {
        const res = await requestJson(LEDGER_BASE + '/research', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ domain, store, track: false })
        });
        if (!res.ok || res.body?.status === 'unavailable' || res.body?.status === 'error') {
          setStatus('researchStatus', res.body?.error?.message || ('Unavailable (HTTP ' + res.status + ')'), 'error');
          renderJson('researchOutput', res.body, 'error');
          return;
        }
        setStatus('researchStatus', 'Status: ' + res.body.status, 'ok');
        renderJson('researchOutput', res.body, 'ok');
      } catch (err) {
        setStatus('researchStatus', String(err?.message || err), 'error');
      }
    });
  }

  function bindHistory() {
    const form = el('ledgerHistoryForm');
    if (!form) return;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const domain = (el('historyDomain')?.value || '').trim();
      const limit = Number.parseInt(el('historyLimit')?.value || '20', 10) || 20;
      if (!domain) return;
      setStatus('historyStatus', 'Loading historical snapshots...', 'loading');
      try {
        const params = new URLSearchParams({ domain, limit: String(limit) });
        const res = await requestJson(LEDGER_BASE + '/history?' + params.toString());
        if (!res.ok || res.body?.status === 'unavailable' || res.body?.status === 'error') {
          setStatus('historyStatus', res.body?.error?.message || ('Unavailable (HTTP ' + res.status + ')'), 'error');
          renderJson('historyOutput', res.body, 'error');
          return;
        }
        const count = Array.isArray(res.body.snapshots) ? res.body.snapshots.length : 0;
        setStatus('historyStatus', res.body.status === 'no_baseline' ? 'No stored baseline for this domain yet.' : ('Loaded ' + count + ' snapshot(s).'), count ? 'ok' : 'empty');
        renderJson('historyOutput', res.body, count ? 'ok' : 'empty');
      } catch (err) {
        setStatus('historyStatus', String(err?.message || err), 'error');
      }
    });
  }

  function bindChanges() {
    const form = el('ledgerChangesForm');
    if (!form) return;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const domain = (el('changesDomain')?.value || '').trim();
      const since = (el('changesSince')?.value || '').trim();
      if (!domain || !since) return;
      setStatus('changesStatus', 'Loading change events...', 'loading');
      try {
        const params = new URLSearchParams({ domain, since, limit: '20' });
        const res = await requestJson(LEDGER_BASE + '/changes?' + params.toString());
        if (!res.ok || res.body?.status === 'unavailable' || res.body?.status === 'error') {
          setStatus('changesStatus', res.body?.error?.message || ('Unavailable (HTTP ' + res.status + ')'), 'error');
          renderJson('changesOutput', res.body, 'error');
          return;
        }
        const count = Array.isArray(res.body.events) ? res.body.events.length : 0;
        setStatus('changesStatus', res.body.status === 'no_baseline' ? 'No stored baseline for this domain yet.' : ('Loaded ' + count + ' change event(s).'), count ? 'ok' : 'empty');
        renderJson('changesOutput', res.body, count ? 'ok' : 'empty');
      } catch (err) {
        setStatus('changesStatus', String(err?.message || err), 'error');
      }
    });
  }

  function bindEvidence() {
    const form = el('ledgerEvidenceForm');
    if (!form) return;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const id = (el('evidenceId')?.value || '').trim();
      if (!/^obs_[a-f0-9]{40}$/.test(id)) {
        setStatus('evidenceStatus', 'Enter a valid Evidence ID matching obs_<40 lowercase hex chars>.', 'error');
        return;
      }
      setStatus('evidenceStatus', 'Loading observation receipt...', 'loading');
      try {
        const res = await requestJson(LEDGER_BASE + '/evidence?id=' + encodeURIComponent(id));
        if (!res.ok || res.body?.status === 'unavailable' || res.body?.status === 'error') {
          setStatus('evidenceStatus', res.body?.error?.message || ('Unavailable (HTTP ' + res.status + ')'), 'error');
          renderJson('evidenceOutput', res.body, 'error');
          return;
        }
        setStatus('evidenceStatus', 'Evidence receipt loaded.', 'ok');
        renderJson('evidenceOutput', res.body, 'ok');
      } catch (err) {
        setStatus('evidenceStatus', String(err?.message || err), 'error');
      }
    });
  }

  async function loadCoverage() {
    const btn = el('refreshCoverage');
    const run = async () => {
      setStatus('coverageStatus', 'Checking Intelligence Ledger coverage...', 'loading');
      try {
        const res = await requestJson(LEDGER_BASE + '/coverage');
        if (!res.ok || res.body?.status === 'unavailable' || res.body?.status === 'error') {
          setStatus('coverageStatus', res.body?.error?.message || ('Ledger unavailable (HTTP ' + res.status + ')'), 'error');
          renderJson('coverageOutput', res.body, 'error');
          return;
        }
        setStatus('coverageStatus', 'Coverage loaded from Intelligence Ledger.', 'ok');
        renderJson('coverageOutput', res.body, 'ok');
      } catch (err) {
        setStatus('coverageStatus', String(err?.message || err), 'error');
      }
    };
    if (btn) btn.addEventListener('click', run);
    await run();
  }

  function renderSparklines(observations) {
    const container = el('marketChart');
    if (!container) return;
    if (!Array.isArray(observations) || observations.length === 0) {
      container.textContent = 'No historical observations available for this network.';
      return;
    }
    const groups = {};
    for (const obs of observations) {
      if (typeof obs.value !== 'number' || !Number.isFinite(obs.value)) continue;
      const key = obs.metric || obs.facet || 'metric';
      if (!groups[key]) groups[key] = [];
      groups[key].push(obs);
    }
    const parts = [];
    for (const [metric, items] of Object.entries(groups)) {
      const sorted = items.slice().sort((a, b) => String(a.observed_at).localeCompare(String(b.observed_at)));
      const values = sorted.map((i) => i.value);
      const min = Math.min(...values);
      const max = Math.max(...values);
      const span = max - min || 1;
      const width = 280;
      const height = 44;
      const pts = sorted.map((item, idx) => {
        const x = sorted.length === 1 ? width / 2 : (idx / (sorted.length - 1)) * (width - 8) + 4;
        const y = height - 4 - ((item.value - min) / span) * (height - 8);
        return x.toFixed(1) + ',' + y.toFixed(1);
      }).join(' ');
      parts.push(
        '<div style="margin-bottom:0.65rem;">'
        + '<div style="display:flex;justify-content:space-between;color:#e2e8f0;"><span>' + metric + '</span><span>min ' + min + ' / max ' + max + '</span></div>'
        + '<svg viewBox="0 0 ' + width + ' ' + height + '" width="100%" height="' + height + '" role="img" aria-label="' + metric + ' trend">'
        + '<polyline fill="none" stroke="#38bdf8" stroke-width="2" points="' + pts + '" />'
        + '</svg></div>'
      );
    }
    container.innerHTML = parts.length ? parts.join('') : 'No numeric observations available.';
  }

  function renderChangesFeed(events) {
    const feed = el('marketChangesFeed');
    if (!feed) return;
    if (!Array.isArray(events) || events.length === 0) {
      feed.textContent = 'No market change events recorded for this network.';
      return;
    }
    feed.innerHTML = '';
    for (const evt of events) {
      const row = document.createElement('div');
      row.style.cssText = 'padding:0.45rem 0;border-bottom:1px solid rgba(148,163,184,0.18);';
      const label = document.createElement('span');
      label.textContent = (evt.detected_at || '') + ' — ' + (evt.facet || '') + ' ';
      row.appendChild(label);
      if (evt.current_evidence_id) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = evt.current_evidence_id;
        btn.style.cssText = 'background:none;border:0;color:#7dd3fc;cursor:pointer;text-decoration:underline;font-family:monospace;padding:0;';
        btn.addEventListener('click', () => {
          const input = el('evidenceId');
          const form = el('ledgerEvidenceForm');
          if (input && form) {
            input.value = evt.current_evidence_id;
            form.dispatchEvent(new Event('submit', { cancelable: true }));
            input.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        });
        row.appendChild(btn);
      }
      feed.appendChild(row);
    }
  }

  function bindMarket() {
    const netSelect = el('marketNetwork');
    const refreshBtn = el('refreshMarket');
    const prevBtn = el('marketPrevPage');
    const nextBtn = el('marketNextPage');
    if (!netSelect || !refreshBtn || !prevBtn || !nextBtn) return;
    let cursorStack = [];
    let currentCursor = null;
    let nextCursor = null;

    const loadAll = async (cursor = null) => {
      const network = netSelect.value === 'testnet' ? 'testnet' : 'mainnet';
      setStatus('marketStatus', 'Loading ' + network + ' market intelligence...', 'loading');
      try {
        const curRes = await requestJson(LEDGER_BASE + '/market?network=' + encodeURIComponent(network));
        const histParams = new URLSearchParams({ network, limit: '20' });
        if (cursor) histParams.set('cursor', cursor);
        const histRes = await requestJson(LEDGER_BASE + '/market/history?' + histParams.toString());
        const chgRes = await requestJson(LEDGER_BASE + '/market/changes?network=' + encodeURIComponent(network) + '&limit=20');

        if (!curRes.ok || curRes.body?.status === 'unavailable' || curRes.body?.status === 'error') {
          setStatus('marketStatus', curRes.body?.error?.message || ('Market API unavailable (HTTP ' + curRes.status + ')'), 'error');
          el('metricDomainsTotal').textContent = '—';
          el('metricTokensTotal').textContent = '—';
          el('metricListingsTotal').textContent = '—';
          renderSparklines([]);
          renderJson('marketHistoryOutput', histRes.body, 'error');
          renderChangesFeed([]);
          nextCursor = null;
          nextBtn.disabled = true;
          prevBtn.disabled = cursorStack.length === 0;
          return;
        }

        const metrics = curRes.body?.metrics || {};
        el('metricDomainsTotal').textContent = metrics.domains_total?.value ?? '—';
        el('metricTokensTotal').textContent = metrics.fractional_tokens_total?.value ?? '—';
        el('metricListingsTotal').textContent = metrics.active_listings_total?.value ?? '—';
        const observations = histRes.body?.observations || [];
        renderSparklines(observations);
        renderJson('marketHistoryOutput', histRes.body, observations.length ? 'ok' : 'empty');
        renderChangesFeed(chgRes.body?.events || []);
        currentCursor = cursor;
        nextCursor = histRes.body?.next_cursor || null;
        nextBtn.disabled = !nextCursor;
        prevBtn.disabled = cursorStack.length === 0;
        setStatus('marketStatus', curRes.body.status === 'no_baseline' ? ('No stored ' + network + ' market baseline yet.') : ('Loaded ' + network + ' market intelligence.'), curRes.body.status === 'ok' ? 'ok' : 'empty');
      } catch (err) {
        setStatus('marketStatus', String(err?.message || err), 'error');
      }
    };

    netSelect.addEventListener('change', () => { cursorStack = []; loadAll(null); });
    refreshBtn.addEventListener('click', () => { cursorStack = []; loadAll(null); });
    nextBtn.addEventListener('click', () => {
      if (!nextCursor) return;
      cursorStack.push(currentCursor);
      loadAll(nextCursor);
    });
    prevBtn.addEventListener('click', () => {
      if (cursorStack.length === 0) return;
      loadAll(cursorStack.pop() || null);
    });
    loadAll(null);
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindResearch();
    bindHistory();
    bindChanges();
    bindEvidence();
    bindMarket();
    loadCoverage();
  });
})();
