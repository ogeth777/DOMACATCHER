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

  function bindMarket() {
    const netSelect = el('marketNetwork');
    const refreshBtn = el('refreshMarket');
    const nextBtn = el('marketNextPage');
    if (!netSelect || !refreshBtn || !nextBtn) return;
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
          renderJson('marketHistoryOutput', histRes.body, 'error');
          renderJson('marketChangesOutput', chgRes.body, 'error');
          nextCursor = null;
          nextBtn.disabled = true;
          return;
        }

        const metrics = curRes.body?.metrics || {};
        el('metricDomainsTotal').textContent = metrics.domains_total?.value ?? '—';
        el('metricTokensTotal').textContent = metrics.fractional_tokens_total?.value ?? '—';
        el('metricListingsTotal').textContent = metrics.active_listings_total?.value ?? '—';
        renderJson('marketHistoryOutput', histRes.body, histRes.body?.observations?.length ? 'ok' : 'empty');
        renderJson('marketChangesOutput', chgRes.body, chgRes.body?.events?.length ? 'ok' : 'empty');
        nextCursor = histRes.body?.next_cursor || null;
        nextBtn.disabled = !nextCursor;
        setStatus('marketStatus', curRes.body.status === 'no_baseline' ? ('No stored ' + network + ' market baseline yet.') : ('Loaded ' + network + ' market intelligence.'), curRes.body.status === 'ok' ? 'ok' : 'empty');
      } catch (err) {
        setStatus('marketStatus', String(err?.message || err), 'error');
      }
    };

    netSelect.addEventListener('change', () => loadAll(null));
    refreshBtn.addEventListener('click', () => loadAll(null));
    nextBtn.addEventListener('click', () => { if (nextCursor) loadAll(nextCursor); });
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
